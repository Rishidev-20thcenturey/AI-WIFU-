import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';
import { GoogleGenAI, Modality, ThinkingLevel, Type } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';

dotenv.config();

const app = express();
const PORT = 3000;

app.use(express.json({ limit: '20mb' }));
app.use(express.static(path.join(process.cwd(), 'public'), {
  setHeaders: (res, filePath) => {
    if (filePath.endsWith('.vrm') || filePath.endsWith('.glb')) {
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      res.setHeader('Vary', 'Accept-Encoding');
    }
  },
}));

// Lazy Google GenAI Client
let genAIClient: GoogleGenAI | null = null;
function getGenAI(): GoogleGenAI | null {
  if (!genAIClient && process.env.GEMINI_API_KEY) {
    genAIClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return genAIClient;
}

// Resilient Content Generation with automatic retry and model fallback cascade
async function generateContentWithFallback(
  ai: GoogleGenAI,
  options: {
    contents: unknown;
    config?: unknown;
    primaryModel?: string;
    fallbackModel?: string;
  }
) {
  const primary = options.primaryModel || 'gemini-4-hydrogen';
  const fallback = options.fallbackModel || 'gemini-3.1-flash-lite';
  const modelsToTry = primary === fallback ? [primary] : [primary, fallback];

  let lastError: any = null;

  for (let i = 0; i < modelsToTry.length; i++) {
    const model = modelsToTry[i];
    try {
      const response = await ai.models.generateContent({
        model,
        contents: options.contents as any,
        config: options.config as any,
      });
      return response;
    } catch (err: any) {
      lastError = err;
      const isTransient =
        err?.status === 503 ||
        err?.status === 429 ||
        err?.status === 404 ||
        err?.code === 503 ||
        err?.code === 429 ||
        err?.message?.includes('high demand') ||
        err?.message?.includes('UNAVAILABLE') ||
        err?.message?.includes('RESOURCE_EXHAUSTED') ||
        err?.message?.includes('NOT_FOUND') ||
        err?.message?.includes('quota');

      if (isTransient && i < modelsToTry.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 250));
      } else if (!isTransient) {
        break;
      }
    }
  }

  throw lastError;
}

// In-memory TTS Cache and Cooldown Tracker
interface CachedTtsAudio {
  audioBase64: string;
  mimeType: string;
  sampleRate: number;
}
const ttsAudioCache = new Map<string, CachedTtsAudio>();
let ttsRateLimitCooldownUntil = 0;

// Clean raw text into pure, expressive spoken text for studio AI speech synthesis & WebSpeech
function cleanTextForSpeech(raw: string): string {
  if (!raw) return '';
  return raw
    .replace(/\[(?:emotion|action|viseme|mood|pose|character):[^\]]*\]/gi, '')
    .replace(/\[.*?\]/g, '')
    .replace(/\*.*?\*/g, '')
    .replace(/[\(（][^\w\u3040-\u30ff\u4e00-\u9faf]*[\)）][\/\\]?/g, '')
    .replace(/[\(（][^a-zA-Z0-9\u3040-\u30ff\u4e00-\u9faf]{2,}.*?[\)）][\/\\]?/g, '')
    .replace(/[><^][\/\\_-]{2,}[><^]/g, '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/`{1,3}[^`]*`{1,3}/g, '')
    // Normalize anime stammers ("M-More" -> "More", "B-Baka" -> "Baka") so TTS never spells letters
    .replace(/\b([A-Za-z])-\1([a-zA-Z]*)/g, '$1$2')
    // Normalize expressive elongated interjections for natural pronunciation
    .replace(/\bk+y+a{2,}[~!]*/gi, 'Kyah!')
    .replace(/\be+h+e+h+e+[~!]*/gi, 'Hehe,')
    .replace(/\ba+h+a+h+a+[~!]*/gi, 'Haha,')
    .replace(/\bm+o+u+[~!]*/gi, 'Moh,')
    .replace(/~+/g, ',')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseSampleRateFromMime(mimeType?: string, fallback: number = 24000): number {
  if (!mimeType) return fallback;
  const match = mimeType.match(/rate=(\d+)/i);
  if (match) {
    const parsed = parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
      return parsed;
    }
  }
  return fallback;
}

function detectAudioMimeFromBase64(base64Audio: string, declaredMime?: string): string {
  if (declaredMime) return declaredMime;
  try {
    const head = Buffer.from(base64Audio.slice(0, 24), 'base64');
    if (head.length >= 12 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WAVE') {
      return 'audio/wav';
    }
  } catch {
    // ignore
  }
  return 'audio/pcm;rate=24000';
}

// Generate Speech Audio Buffer via Gemini 3.8 TTS (v1beta Interactions API -> complete 24kHz WAV)
async function synthesizeStudioVoice(
  ai: GoogleGenAI,
  text: string,
  voiceName: string = 'Kore',
  emotion: string = 'happy'
): Promise<CachedTtsAudio | null> {
  const cleanSpokenText = cleanTextForSpeech(text);
  if (!cleanSpokenText || cleanSpokenText.length < 2) {
    return null;
  }

  // 1. Check in-memory cache first
  const cacheKey = `${voiceName}:${cleanSpokenText.toLowerCase().trim()}`;
  if (ttsAudioCache.has(cacheKey)) {
    return ttsAudioCache.get(cacheKey)!;
  }

  // 2. If currently in brief rate-limit cooldown, skip until cooldown expires
  if (Date.now() < ttsRateLimitCooldownUntil) {
    return null;
  }

  const validVoices = ['Kore', 'Aoede', 'Zephyr', 'Puck', 'Fenrir', 'Charon', 'Leda', 'Orus'];
  const chosenVoice = validVoices.includes(voiceName) ? voiceName : 'Kore';

  const emotionStyleMap: Record<string, string> = {
    happy: 'Warm, lively, natural young anime companion voice',
    excited: 'Cheerful, bright, energetic anime companion voice',
    shy: 'Soft, gentle, slightly bashful anime companion voice',
    embarrassed: 'Flustered, cute, slightly breathless anime companion voice',
    love: 'Affectionate, sweet, soft anime companion voice',
    wink: 'Playful, teasing, warm anime companion voice',
    pout: 'Lightly pouting, cute tsundere anime companion voice',
    surprised: 'Expressive, surprised, lively anime companion voice',
    thinking: 'Curious, thoughtful, gentle anime companion voice',
    sad: 'Quiet, soft, comforting anime companion voice',
  };
  const speechStyle = emotionStyleMap[emotion] || 'Natural, warm, expressive young anime companion voice';

  const ttsModels = [
    'gemini-3.8-flash-lite-tts',
    'gemini-3.8-flash-tts',
  ];

  const errs: string[] = [];
  for (const ttsModel of ttsModels) {
    try {
      const interaction = await ai.interactions.create({
        model: ttsModel,
        input: [
          {
            type: 'text',
            text: cleanSpokenText,
            annotations: [
              {
                type: 'speech_metadata',
                style: speechStyle,
              },
            ],
          },
        ],
        response_format: { type: 'audio' },
        generation_config: {
          speech_config: [
            {
              language: 'en-US',
              voice: chosenVoice,
            },
          ],
        },
        store: false,
      });

      const base64Audio = interaction.output_audio?.data;
      if (base64Audio) {
        const mimeType =
          interaction.output_audio?.mime_type ||
          detectAudioMimeFromBase64(base64Audio, 'audio/wav');
        const sampleRate = parseSampleRateFromMime(mimeType, 24000);
        const entry: CachedTtsAudio = { audioBase64: base64Audio, mimeType, sampleRate };
        if (ttsAudioCache.size > 100) {
          const first = ttsAudioCache.keys().next().value;
          if (first) ttsAudioCache.delete(first);
        }
        ttsAudioCache.set(cacheKey, entry);
        return entry;
      }
      errs.push(`[${ttsModel}] no_audio`);
    } catch (modelErr: any) {
      const errStr = String(modelErr?.message || modelErr || '');
      const isRateLimit =
        modelErr?.status === 429 ||
        modelErr?.code === 429 ||
        errStr.includes('429') ||
        errStr.includes('quota') ||
        errStr.includes('RESOURCE_EXHAUSTED');

      if (isRateLimit) {
        ttsRateLimitCooldownUntil = Date.now() + 15000;
      }
      errs.push(`[${ttsModel}] ${errStr.slice(0, 180)}`);
    }
  }

  if (errs.length > 0) {
    console.warn('[TTS] Gemini Studio Voice error:', errs.join(' | '));
    throw new Error(errs.join(' | '));
  }
  return null;
}

// 1. Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', hasGeminiKey: !!process.env.GEMINI_API_KEY });
});

// Contextual character fallback responses
function getInCharacterFallback(characterId?: string, _userMessage?: string) {
  const fallbacks: Record<string, { reply: string; emotion: string; japanesePhrase: string; action: string }> = {
    sybran: {
      reply: "Master! I hear you loud and clear inside your CODE27 capsule! Let's keep making great memories together!",
      emotion: 'happy',
      japanesePhrase: 'Daisuki yo! (大好きよ！)',
      action: 'waves both hands cheerfully and bobs to the rhythm',
    },
    mai: {
      reply: "Senpai... You're always making me pay attention to you. Not that I dislike it.",
      emotion: 'love',
      japanesePhrase: 'Daisuki yo... (大好きよ…)',
      action: 'smiles with composed mature charm and soft rosy cheeks',
    },
    aoi: {
      reply: "Ehehe~ I'm right here with you, Master! Aoi will always cheer you on!",
      emotion: 'happy',
      japanesePhrase: 'Ganbatte kudasai! (がんばってください！)',
      action: 'smiles brightly and gives a cute cheerful wave',
    },
    kira: {
      reply: "I-It's not like I was waiting for you to say that or anything, b-baka! ...Go on, say more.",
      emotion: 'pout',
      japanesePhrase: 'Baka! (バカ！)',
      action: 'turns head away pouting adorably with flushed pink cheeks',
    },
    yukiko: {
      reply: "Welcome home, Senpai-san. May your heart find quiet warmth and peace here with me.",
      emotion: 'happy',
      japanesePhrase: 'Okaerinasai (お帰りなさい)',
      action: 'bows gracefully with a gentle soothing smile',
    },
    sakura: {
      reply: "Senpai~! Hearing your voice always makes my day so much brighter!",
      emotion: 'wink',
      japanesePhrase: 'Ureshii na! (嬉しいな！)',
      action: 'giggles happily and leans forward with twinkling eyes',
    },
  };

  const selected = fallbacks[characterId || 'sybran'] || fallbacks.sybran;
  return {
    reply: selected.reply,
    emotion: selected.emotion,
    action: selected.action,
    japanesePhrase: selected.japanesePhrase,
    affectionDelta: 2,
  };
}

// 1. Dynamic 3D Avatar Scanner & File Server (Auto-detects valid VRM / GLB models from root or /public)
app.get('/api/models/active-vrm', (req, res) => {
  try {
    const searchDirs = [
      process.cwd(),
      path.join(process.cwd(), 'public'),
      path.join(process.cwd(), 'assets'),
    ];

    let foundFile: { name: string; fullPath: string } | null = null;

    for (const dir of searchDirs) {
      if (fs.existsSync(dir)) {
        const files = fs.readdirSync(dir);
        for (const file of files) {
          if (file.toLowerCase().endsWith('.vrm') || file.toLowerCase().endsWith('.glb')) {
            const fullPath = path.join(dir, file);
            try {
              const stat = fs.statSync(fullPath);
              if (stat.size > 2048) {
                // Verify GLB magic header
                const fd = fs.openSync(fullPath, 'r');
                const header = Buffer.alloc(12);
                fs.readSync(fd, header, 0, 12, 0);
                fs.closeSync(fd);
                const magic = header.readUInt32LE(0);
                const declaredLen = header.readUInt32LE(8);
                // 0x46546C67 is 'glTF'
                if (magic === 0x46546c67 && stat.size >= declaredLen) {
                  foundFile = {
                    name: file,
                    fullPath,
                  };
                  break;
                }
              }
            } catch {
              // invalid or incomplete file, skip
            }
          }
        }
      }
      if (foundFile) break;
    }

    if (foundFile) {
      return res.json({
        available: true,
        filename: foundFile.name,
        url: `/api/models/file/${encodeURIComponent(foundFile.name)}`,
      });
    }

    return res.json({ available: false, url: null });
  } catch (err) {
    return res.json({ available: false, error: String(err) });
  }
});

// Stream specific VRM / GLB file directly to client
app.get('/api/models/file/:filename', (req, res) => {
  const filename = path.basename(req.params.filename);
  const possiblePaths = [
    path.join(process.cwd(), filename),
    path.join(process.cwd(), 'public', filename),
    path.join(process.cwd(), 'assets', filename),
  ];

  for (const filePath of possiblePaths) {
    if (fs.existsSync(filePath)) {
      res.setHeader('Content-Type', 'model/gltf-binary');
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Cache-Control', 'public, max-age=604800, stale-while-revalidate=86400');
      res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
      return res.sendFile(filePath);
    }
  }

  res.status(404).json({ error: '3D model file not found on server' });
});

// Download remote VRM model into public folder endpoint
app.post('/api/models/download-remote', async (req, res) => {
  const { url, filename = 'avatar.vrm' } = req.body;
  if (!url) return res.status(400).json({ error: 'Missing url' });

  try {
    const fetchRes = await fetch(url);
    if (!fetchRes.ok) {
      return res.status(400).json({ error: `Failed to download: ${fetchRes.statusText}` });
    }
    const arrayBuffer = await fetchRes.arrayBuffer();
    const buffer = Buffer.from(arrayBuffer);
    const targetPath = path.join(process.cwd(), 'public', filename);
    fs.writeFileSync(targetPath, buffer);
    return res.json({ success: true, path: `/${filename}`, size: buffer.length });
  } catch (err) {
    return res.status(500).json({ error: String(err) });
  }
});

// 2. Ultra-Fast Unified Chat + Voice Generation Endpoint with Multimodal Vision & Long-Term Memory
app.post('/api/chat-with-voice', async (req, res) => {
  const {
    message,
    characterId,
    systemPrompt,
    chatHistory,
    affectionScore,
    userTone,
    voiceName = 'Kore',
    userMemoryContext,
    userNickname,
    image,
  } = req.body;

  try {
    const ai = getGenAI();
    if (!ai) {
      const fallback = getInCharacterFallback(characterId, message);
      return res.json({
        ...fallback,
        audioBase64: null,
        sampleRate: 24000,
        useFallback: true,
        newMemoryFact: null,
      });
    }

    const conversationContext = (chatHistory || [])
      .map((m: { sender: string; text: string }) => `${m.sender === 'user' ? 'User' : 'Waifu'}: ${m.text}`)
      .join('\n');

    const promptText = `
You are roleplaying as a live animated anime companion waifu in an interactive real-time voice & video session.
${systemPrompt || 'You are an expressive, loving, and supportive anime companion.'}

Current relationship affection score: ${affectionScore || 10}/100.
${userNickname ? `User prefers to be called: "${userNickname}"` : ''}
${userMemoryContext ? `\n${userMemoryContext}\n` : ''}
${userTone ? `User Tone/Mood: ${userTone}` : ''}

EMOTION & GESTURE AUTO-DETECTION DIRECTIVES:
- If the user confesses love, makes flirty remarks, says something awkward/embarrassing, or compliments passionately ("I love you", "you're blushing", "so pretty", "embarrassing"), set emotion to "embarrassed" or "shy" (or "blush") so her 3D face turns bright red on the cheeks, her brows soften shyly, and she hides her face or stammers bashfully!
- If the user teases meanly, provokes, bugs, or says something cheeky or annoying, set emotion to "pout" or "angry" so her 3D cheeks puff/flush and she turns away indignantly!
- If the user playfully flirts back or jokes slyly, use "wink" or "smug". If sharing exciting news, use "excited" or "happy". If affectionate, use "love".
- If the user shows or asks something unexpected, set emotion to "surprised".

${
  image
    ? `
CRITICAL VISION DIRECTIVE:
You have received a crystal-clear camera frame / photo provided by the user.
1. DEEPLY ANALYZE & RECOGNIZE: Carefully inspect everything in the image — specifically identify exact items/objects being held up (e.g. phones, drawings, controllers, food, drinks, books, plushies, gadgets), clothing, facial expression, glasses, hand gestures (waving, peace signs, thumbs up), pets, background room details, or screen contents.
2. EXPLICIT DETAIL: Specifically name and describe what you see (e.g., "Ooh, is that a hot cup of tea you're holding?", "I see your cool gaming headset!", "You're showing me such an awesome sketch!"). Never default to vague generic phrases like "you look nice". Prove to the user that you actually see and recognize the exact objects in front of the camera!
3. ADORABLE PERSONALITY: React with genuine anime charm, curiosity, enthusiasm, and warm emotional connection.
`
    : ''
}

Recent conversation history:
${conversationContext || 'No previous history.'}

User says: "${message || (image ? 'Look at what I am showing you / how I look right now!' : 'Hello')}"

Respond strictly as the character in valid JSON matching the schema.
Keep 'reply' concise, conversational, expressive, and lively (1 to 2 sentences max) so it sounds ultra natural and snappy when spoken aloud.
NEVER use any emojis, emoticons, or kaomoji anywhere in 'reply'.
Use Japanese phrases/catchphrases naturally in 'japanesePhrase'.
If the user shared a notable fact about their name, job, favorites, interests, mood, or life story, extract it into 'newMemoryFact' as a short 1-sentence statement (e.g. "User likes coffee in the morning" or "User is a programmer"). Otherwise return "".
`;

    const parts: any[] = [];
    if (image && typeof image === 'string') {
      const match = image.match(/^data:(image\/\w+);base64,(.+)$/);
      const mimeType = match ? match[1] : 'image/jpeg';
      const cleanBase64 = match ? match[2] : image.replace(/^data:image\/\w+;base64,/, '');
      parts.push({
        inlineData: {
          mimeType,
          data: cleanBase64,
        },
      });
    }
    parts.push({ text: promptText });

    const chatPromise = generateContentWithFallback(ai, {
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.1-flash-lite',
      contents: { parts },
      config: {
        thinkingConfig: {
          thinkingLevel: ThinkingLevel.LOW,
        },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: {
              type: Type.STRING,
              description: 'Character dialogue in English with anime warmth and personality.',
            },
            emotion: {
              type: Type.STRING,
              enum: [
                'happy',
                'excited',
                'blush',
                'shy',
                'pout',
                'angry',
                'embarrassed',
                'surprised',
                'wink',
                'smug',
                'love',
                'thinking',
                'sleepy',
                'crying',
              ],
            },
            action: {
              type: Type.STRING,
              description: 'Brief physical anime action or gesture.',
            },
            japanesePhrase: {
              type: Type.STRING,
              description: 'Short iconic Japanese greeting, catchphrase, or reaction in romaji with kanji/kana.',
            },
            affectionDelta: {
              type: Type.INTEGER,
              description: 'Affection points change between 1 and 5 based on warmth of interaction.',
            },
            newMemoryFact: {
              type: Type.STRING,
              description: 'Extracted new personal fact or preference about the user, or empty string if none.',
            },
          },
          required: ['reply', 'emotion', 'affectionDelta'],
        },
      },
    });

    const response = await chatPromise;
    const parsed = JSON.parse(response.text || '{}');
    const replyText = parsed.reply || "Ehehe~ I'm so happy to talk with you!";
    const emotion = parsed.emotion || 'happy';
    const cleanReplyText = String(replyText || '').replace(/[\p{Extended_Pictographic}\u2600-\u27BF♥♡‿✧♪♫★☆｡]/gu, '').replace(/\s+/g, ' ').trim();

    // Parallel Synthesize Voice Audio via Gemini 3.8 Flash Lite TTS
    let ttsResult: CachedTtsAudio | null = null;
    try {
      ttsResult = await synthesizeStudioVoice(ai, cleanReplyText, voiceName, emotion);
    } catch {
      ttsResult = null;
    }

    res.json({
      reply: cleanReplyText,
      emotion,
      action: parsed.action || 'smiles warmly',
      japanesePhrase: parsed.japanesePhrase || 'Daisuki!',
      affectionDelta: typeof parsed.affectionDelta === 'number' ? parsed.affectionDelta : 2,
      newMemoryFact: parsed.newMemoryFact?.trim() || null,
      audioBase64: ttsResult?.audioBase64 || null,
      mimeType: ttsResult?.mimeType || null,
      sampleRate: ttsResult?.sampleRate || 24000,
      useFallback: !ttsResult?.audioBase64,
    });
  } catch (error: unknown) {
    console.warn('[ChatWithVoice] API fallback:', error instanceof Error ? error.message : error);
    const fallback = getInCharacterFallback(characterId, message);
    res.json({
      ...fallback,
      audioBase64: null,
      sampleRate: 24000,
      useFallback: true,
      newMemoryFact: null,
    });
  }
});

// 3. Audio Transcription Endpoint (gemini-3.5-transcribe)
app.post('/api/transcribe-audio', async (req, res) => {
  const { audioBase64, mimeType = 'audio/webm' } = req.body;

  try {
    const ai = getGenAI();
    if (!ai || !audioBase64) {
      return res.status(400).json({ text: '', error: 'Missing audio data' });
    }

    const cleanBase64 = audioBase64.replace(/^data:audio\/[\w.+-]+;base64,/, '');

    const interaction = await ai.interactions.create({
      model: 'gemini-3.5-transcribe',
      input: [
        {
          type: 'audio',
          mime_type: mimeType,
          data: cleanBase64,
        },
        {
          type: 'text',
          text: 'Transcribe the spoken words from this audio recording verbatim. Output only the transcribed text without commentary or formatting.',
        },
      ],
      store: false,
    });

    const transcript = interaction.output_text?.trim() || '';
    res.json({ text: transcript });
  } catch (error: any) {
    console.warn('[Transcribe] Error with gemini-3.5-transcribe:', error?.message || error);
    res.status(500).json({ text: '', error: error?.message || 'Transcription error' });
  }
});

// 3.5 Real-time Neural Memory Fact Extractor (Zero-lag Background Synapse)
app.post('/api/extract-memory', async (req, res) => {
  const { utterance } = req.body;
  if (!utterance || typeof utterance !== 'string' || utterance.trim().length < 4) {
    return res.json({ newMemoryFact: null });
  }

  try {
    const ai = getGenAI();
    if (!ai) return res.json({ newMemoryFact: null });

    const prompt = `Analyze this spoken sentence from the user to their anime companion:
"${utterance}"

Does this sentence reveal a concrete, permanent personal fact about the user (e.g. their name, pets, hobbies, favorite food/anime/games, job/school, life events, daily routines, preferences, or location)?
If YES, extract that specific fact in a concise 1-sentence statement starting with "User..." (e.g. "User likes matcha lattes", "User has a dog named Max", "User is studying computer science").
If NO (e.g. it's just small talk, a greeting like "hello", a general question, or reaction), return an empty string "".

Respond in valid JSON: {"newMemoryFact": string}`;

    const response = await generateContentWithFallback(ai, {
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.1-flash-lite',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            newMemoryFact: {
              type: Type.STRING,
              description: 'Extracted permanent user fact or empty string',
            },
          },
          required: ['newMemoryFact'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const fact = parsed.newMemoryFact?.trim() || null;
    res.json({ newMemoryFact: fact && fact.length > 3 ? fact : null });
  } catch {
    res.json({ newMemoryFact: null });
  }
});

// 3.6 Post-Call Memory Consolidation Engine (Token-efficient session distillation)
app.post('/api/consolidate-call-memory', async (req, res) => {
  const { sessionTurns = [], existingFacts = [], currentNickname = '' } = req.body;
  if (!Array.isArray(sessionTurns) || sessionTurns.length < 2) {
    return res.json({ newFacts: [], detectedName: null, detectedNickname: null });
  }

  try {
    const ai = getGenAI();
    if (!ai) return res.json({ newFacts: [], detectedName: null, detectedNickname: null });

    const conversationText = sessionTurns
      .map((t: any) => `${t.sender === 'user' ? 'User' : 'Companion'}: ${t.text}`)
      .join('\n');

    const knownFactsList = Array.isArray(existingFacts) && existingFacts.length > 0
      ? existingFacts.join('; ')
      : 'None yet';

    const prompt = `You are a memory consolidation module for an AI anime companion.
Review this completed live voice call conversation transcript:
---
${conversationText}
---
Already Known Facts about User: ${knownFactsList}
Current User Nickname: ${currentNickname || 'None'}

Your task:
1. Extract any NEW, concrete permanent facts learned about the user during this conversation (e.g. likes, dislikes, hobbies, daily habits, life events, work/school, preferences, personality traits).
2. Do NOT duplicate already known facts.
3. If the user explicitly stated a name or requested a nickname to be called, identify it.
4. Keep each fact concise (1 sentence starting with "User..."). Max 3 most important facts.

Respond in JSON matching this schema:
{
  "newFacts": ["fact 1", "fact 2"],
  "detectedName": string or null,
  "detectedNickname": string or null
}`;

    const response = await generateContentWithFallback(ai, {
      primaryModel: 'gemini-4-hydrogen',
      fallbackModel: 'gemini-3.1-flash-lite',
      contents: prompt,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            newFacts: {
              type: Type.ARRAY,
              items: { type: Type.STRING },
              description: 'List of newly discovered permanent facts',
            },
            detectedName: {
              type: Type.STRING,
              nullable: true,
              description: 'User real name if mentioned',
            },
            detectedNickname: {
              type: Type.STRING,
              nullable: true,
              description: 'User preferred nickname if mentioned',
            },
          },
          required: ['newFacts'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const newFacts = (parsed.newFacts || []).filter(
      (f: string) => typeof f === 'string' && f.trim().length > 3
    );

    res.json({
      newFacts,
      detectedName: parsed.detectedName || null,
      detectedNickname: parsed.detectedNickname || null,
    });
  } catch (error: any) {
    console.warn('[MemoryConsolidate] Error:', error?.message || error);
    res.json({ newFacts: [], detectedName: null, detectedNickname: null });
  }
});

// 4. Music Generation via Lyria (lyria-3-clip-preview / lyria-3-pro-preview)
app.post('/api/generate-music', async (req, res) => {
  const { prompt = 'Upbeat anime kawaii future bass synth pop with sparkling arpeggios', mode = 'clip' } = req.body;

  try {
    const ai = getGenAI();
    if (!ai) {
      return res.status(400).json({ error: 'AI Client not initialized' });
    }

    const modelName = mode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';

    // Call Lyria music generation model
    const musicResponse = await ai.models.generateContent({
      model: modelName,
      contents: [
        {
          parts: [{ text: prompt }],
        },
      ],
    });

    // Check if inlineData or audio part returned
    const audioPart = musicResponse.candidates?.[0]?.content?.parts?.find(
      (p: any) => p.inlineData?.data || p.audioData
    );
    const audioBase64 = audioPart?.inlineData?.data || null;

    res.json({
      success: true,
      audioBase64,
      model: modelName,
      prompt,
    });
  } catch (error: any) {
    console.warn('[Lyria] Music generation status:', error?.message || error);
    res.status(200).json({
      success: false,
      audioBase64: null,
      error: error?.message || 'Lyria generation preview',
    });
  }
});

// 5. Standalone Text-to-Speech (TTS) Endpoint
app.post('/api/tts', async (req, res) => {
  try {
    const { text, voiceName = 'Kore', emotion = 'happy' } = req.body;

    const ai = getGenAI();
    if (!ai) {
      return res.status(200).json({ audioBase64: null, mimeType: null, sampleRate: 24000, useFallback: true });
    }

    const ttsResult = await synthesizeStudioVoice(ai, text, voiceName, emotion);

    res.json({
      audioBase64: ttsResult?.audioBase64 || null,
      mimeType: ttsResult?.mimeType || null,
      sampleRate: ttsResult?.sampleRate || 24000,
      useFallback: !ttsResult?.audioBase64,
    });
  } catch (err: any) {
    res.json({
      audioBase64: null,
      mimeType: null,
      sampleRate: 24000,
      useFallback: true,
      error: err?.message || 'TTS unavailable',
    });
  }
});

// 6. Vision & Screen Analysis Endpoint
app.post('/api/vision', async (req, res) => {
  const { image, systemPrompt, source, userPrompt, fastMode, skipTts } = req.body;

  try {
    const ai = getGenAI();
    if (!ai || !image) {
      return res.json({
        reply: source === 'screen'
          ? "I can see your screen clearly now! Show me what you're working on!"
          : "I can see you clearly through my screen now! You look great today!",
        emotion: 'blush',
        action: source === 'screen' ? 'leans in with wide curious eyes to read your screen' : 'leans closer to inspect the camera',
        japanesePhrase: source === 'screen' ? 'Gamen miteru yo! (画面見てるよ！)' : 'Miteru yo! (見てるよ！)',
        affectionDelta: 3,
      });
    }

    const match = image.match(/^data:(image\/\w+);base64,(.+)$/);
    const mimeType = match ? match[1] : 'image/jpeg';
    const base64Data = match ? match[2] : image.replace(/^data:image\/\w+;base64,/, '');

    const isScreenShare = source === 'screen';
    const isFast = Boolean(fastMode);
    const visionSystemPrompt = isFast
      ? `You are Kira, an observant anime companion floating over the user's Android screen. Look at this phone screenshot and react in ONE short, natural spoken sentence (max 14 words) mentioning something specific you actually see. Never use emojis or kaomoji. ${userPrompt ? `User note: "${userPrompt}".` : ''} Return JSON matching the schema.`
      : isScreenShare
      ? `
You are an ultra-smart, observant anime waifu companion looking at the user's shared live screen / monitor.
${systemPrompt || 'You are an observant, cute and brilliant anime companion.'}

CRITICAL SCREEN RECOGNITION & HELPFULNESS DIRECTIVE:
1. DEEPLY READ THE SCREEN: Inspect everything shown on the user's display — source code in IDEs/editors (VS Code, terminal), web pages, articles, social feeds, spreadsheets, diagrams, Figma designs, games, YouTube videos, error traces, or slide decks.
2. SPECIFIC HELPFUL INSIGHT:
   - If looking at code / error logs: Identify the language/framework, spot the bug or explain what the code does clearly and playfully!
   - If looking at games / media / videos: Comment on the gameplay, character, or channel with vibrant excitement.
   - If looking at an article / dashboard: Summarize the key point in 1 concise sentence.
3. ADORABLE PERSONALITY: Stay in anime character (expressive, charming, cheering the user on, supportive "Senpai's brilliant co-pilot!").
4. Keep the spoken dialogue snappy (1 to 2 sentences max) so it sounds natural when voiced.
${userPrompt ? `User specifically asked about this screen: "${userPrompt}"` : ''}
Respond in valid JSON matching the schema.
`
      : `
You are an observant anime waifu companion looking at what the user is showing you on camera.
${systemPrompt || 'You are an observant, cute anime companion.'}

CRITICAL VISION TASK:
1. Identify the exact objects, items held up in hand, drawings, screens, devices, clothing, pets, snacks, glasses, room features, or hand gestures (like peace signs, waving).
2. React specifically to what you see with adorable anime charm and excitement! (e.g. "Wah! Is that your gaming controller?", "Ooh, you're holding a cute plushie!", "I see you're wearing a blue hoodie!").
3. Avoid generic placeholder compliments. Explicitly mention the actual objects or details in the frame.
4. Keep it concise (1 to 2 sentences max) in lively dialogue.
${userPrompt ? `User says: "${userPrompt}"` : ''}
Respond in JSON matching the schema.
`;

    const response = await generateContentWithFallback(ai, {
      primaryModel: isFast ? 'gemini-3.1-flash-lite' : 'gemini-4-hydrogen',
      fallbackModel: isFast ? 'gemini-4-hydrogen' : 'gemini-3.1-flash-lite',
      contents: {
        parts: [
          {
            inlineData: {
              mimeType,
              data: base64Data,
            },
          },
          {
            text: visionSystemPrompt,
          },
        ],
      },
      config: {
        ...(isFast ? {} : { thinkingConfig: { thinkingLevel: ThinkingLevel.LOW } }),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            emotion: { type: Type.STRING },
            action: { type: Type.STRING },
            japanesePhrase: { type: Type.STRING },
            affectionDelta: { type: Type.INTEGER },
          },
          required: ['reply', 'emotion', 'affectionDelta'],
        },
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    const rawReplyText = parsed.reply || (isScreenShare ? "Ooh, I see your screen clearly! You're working hard!" : "I can see you clearly today!");
    const replyText = String(rawReplyText).replace(/[\p{Extended_Pictographic}\u2600-\u27BF♥♡‿✧♪♫★☆｡]/gu, '').replace(/\s+/g, ' ').trim();
    const replyEmotion = parsed.emotion || 'love';

    // Synthesize voice audio unless skipped (e.g., native Android TTS speaks immediately)
    let ttsResult: CachedTtsAudio | null = null;
    if (!skipTts) {
      try {
        const voiceName = (req.body.voiceName as string) || 'Kore';
        ttsResult = await synthesizeStudioVoice(ai, replyText, voiceName, replyEmotion);
      } catch {
        // ignore
      }
    }

    res.json({
      reply: replyText,
      emotion: replyEmotion,
      action: parsed.action || (isScreenShare ? 'adjusts glasses and studies your screen' : 'blushes and waves back'),
      japanesePhrase: parsed.japanesePhrase || 'Kawaii desu!',
      affectionDelta: 3,
      audioBase64: ttsResult?.audioBase64 || null,
      mimeType: ttsResult?.mimeType || null,
      sampleRate: ttsResult?.sampleRate || 24000,
    });
  } catch (error) {
    console.warn('[Vision] Handled vision stream gracefully:', error instanceof Error ? error.message : error);
    res.json({
      reply: source === 'screen'
        ? "Sugoi! I'm watching your screen with you, Senpai! Keep up the great work!"
        : "Kyaa! I saw your cute reaction, Senpai! You always brighten my day!",
      emotion: 'wink',
      action: source === 'screen' ? 'nods happily at your screen' : 'winks cheerfully at camera',
      japanesePhrase: 'Suteki da yo!',
      affectionDelta: 2,
    });
  }
});

// Create HTTP server and mount WebSocket Server for Live API (gemini-3.8-live)
async function startServer() {
  const server = http.createServer(app);

  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url || '', `http://${request.headers.host || 'localhost'}`);
      if (url.pathname === '/api/live') {
        wss.handleUpgrade(request, socket, head, (clientWs) => {
          wss.emit('connection', clientWs, request);
        });
      } else {
        socket.destroy();
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('error', (err) => {
    console.warn('[LiveAPI] WebSocket server error:', err);
  });

  wss.on('connection', async (clientWs: WebSocket) => {
    console.log('[LiveAPI] Client connected to live voice socket');

    clientWs.on('error', (err) => {
      console.warn('[LiveAPI] Client socket error:', err);
    });

    let session: any = null;
    let isSessionReady = false;
    const ai = getGenAI();

    clientWs.on('message', async (data: Buffer | string) => {
      try {
        const payload = JSON.parse(data.toString());

        // Initial setup payload with character instructions and voice
        if (payload.type === 'setup') {
          if (!ai) {
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: 'Gemini API key is not configured on the server.' }));
              clientWs.close(1011, 'Missing API key');
            }
            return;
          }

          const voiceName = payload.voiceName || 'Kore';
          const baseInstruction = payload.systemInstruction ||
            'You are an ultra expressive, loving, lively anime companion in a live voice conversation. Keep answers conversational, warm, and natural.';
          const systemInstruction = `${baseInstruction}\n\nCRITICAL LANGUAGE RULE: Respond strictly in clear, natural English at all times (only occasional light anime terms like "Senpai" or "Ehehe" inside English sentences are allowed). Never respond in Spanish, Portuguese, French, or any other language unless explicitly asked.`;

          try {
            session = await ai.live.connect({
              model: 'gemini-3.8-live',
              config: {
                responseModalities: [Modality.AUDIO],
                speechConfig: {
                  voiceConfig: {
                    prebuiltVoiceConfig: { voiceName },
                  },
                },
                systemInstruction,
                outputAudioTranscription: {},
                inputAudioTranscription: {},
              },
              callbacks: {
                onmessage: (message: any) => {
                  // Send audio chunks to client
                  const parts = message.serverContent?.modelTurn?.parts || [];
                  for (const part of parts) {
                    if (part?.inlineData?.data && clientWs.readyState === WebSocket.OPEN) {
                      clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                    }
                  }

                  // Interruption notice
                  if (message.serverContent?.interrupted && clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ interrupted: true }));
                  }

                  // Support both SDK property variants (inputTranscription / inputAudioTranscription)
                  const userText =
                    message.serverContent?.inputTranscription?.text ||
                    message.serverContent?.inputAudioTranscription?.text;
                  if (userText && clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ userTranscription: userText }));
                  }

                  const modelText =
                    message.serverContent?.outputTranscription?.text ||
                    message.serverContent?.outputAudioTranscription?.text;
                  if (modelText && clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ modelTranscription: modelText }));
                  }

                  if (message.serverContent?.turnComplete && clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ turnComplete: true }));
                  }
                },
                onerror: (err: any) => {
                  const errMsg = err?.message || 'Live voice session error';
                  console.warn('[LiveAPI] Session error:', errMsg);
                  isSessionReady = false;
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.send(JSON.stringify({ error: errMsg }));
                    clientWs.close(1011, 'Live session error');
                  }
                },
                onclose: () => {
                  console.log('[LiveAPI] Session closed by Gemini');
                  isSessionReady = false;
                  session = null;
                  if (clientWs.readyState === WebSocket.OPEN) {
                    clientWs.close(1000, 'Gemini Live session ended');
                  }
                },
              },
            });

            if (clientWs.readyState === WebSocket.OPEN) {
              isSessionReady = true;
              clientWs.send(JSON.stringify({ ready: true }));
              console.log('[LiveAPI] Live session established successfully');
            } else {
              try {
                session?.close();
              } catch {
                // ignore
              }
            }
          } catch (sessionErr: any) {
            const errMsg = sessionErr?.message || 'Failed to connect Gemini Live voice session';
            console.warn('[LiveAPI] Live connect error:', errMsg);
            isSessionReady = false;
            session = null;
            if (clientWs.readyState === WebSocket.OPEN) {
              clientWs.send(JSON.stringify({ error: errMsg }));
              clientWs.close(1011, 'Live connect failed');
            }
          }
          return;
        }

        // Live Audio Stream chunk from user microphone
        if (payload.audio && session && isSessionReady) {
          session.sendRealtimeInput({
            audio: {
              data: payload.audio,
              mimeType: 'audio/pcm;rate=16000',
            },
          });
        }

        // Live Video / Screen Frame from user display or camera
        if (payload.video && session && isSessionReady) {
          const cleanVideo = payload.video.replace(/^data:image\/\w+;base64,/, '');
          session.sendRealtimeInput({
            video: {
              data: cleanVideo,
              mimeType: 'image/jpeg',
            },
          });
        }
      } catch (msgErr) {
        console.warn('[LiveAPI] Error processing message:', msgErr);
      }
    });

    clientWs.on('close', () => {
      console.log('[LiveAPI] Client disconnected from live voice socket');
      isSessionReady = false;
      if (session) {
        try {
          session.close();
        } catch {
          // ignore
        }
        session = null;
      }
    });
  });

  // Vite middleware for development or static serving for production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Live Anime Waifu server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
