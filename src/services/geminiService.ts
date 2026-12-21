import { CharacterPreset, EmotionType } from '../types';

export interface ChatResponsePayload {
  reply: string;
  emotion: EmotionType;
  action?: string;
  japanesePhrase?: string;
  affectionDelta: number;
  newMemoryFact?: string | null;
  audioBase64?: string | null;
  mimeType?: string | null;
  sampleRate?: number;
  useFallback?: boolean;
}

// Single-trip fast execution endpoint: returns character response AND Studio AI Audio with Multimodal Vision
export async function sendChatWithVoice(
  message: string,
  character: CharacterPreset,
  chatHistory: { sender: 'user' | 'waifu'; text: string }[],
  affectionScore: number,
  userTone?: string,
  overrideVoice?: string,
  userMemoryContext?: string,
  userNickname?: string,
  image?: string | null
): Promise<ChatResponsePayload> {
  const res = await fetch('/api/chat-with-voice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message,
      characterId: character.id,
      systemPrompt: character.systemPrompt,
      chatHistory: chatHistory.slice(-8),
      affectionScore,
      userTone,
      voiceName: overrideVoice || character.voice.geminiVoice || 'Kore',
      userMemoryContext,
      userNickname,
      image: image || undefined,
    }),
  });

  if (!res.ok) {
    const errData = await res.json().catch(() => ({}));
    throw new Error(errData.error || `Server responded with status ${res.status}`);
  }

  return await res.json();
}

export async function sendChatMessage(
  message: string,
  character: CharacterPreset,
  chatHistory: { sender: 'user' | 'waifu'; text: string }[],
  affectionScore: number,
  userTone?: string
): Promise<ChatResponsePayload> {
  return sendChatWithVoice(message, character, chatHistory, affectionScore, userTone);
}

// Audio Transcription via gemini-3.5-transcribe
export async function transcribeAudioRecording(
  audioBase64: string,
  mimeType: string = 'audio/webm'
): Promise<string> {
  try {
    const res = await fetch('/api/transcribe-audio', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ audioBase64, mimeType }),
    });

    if (!res.ok) {
      throw new Error('Transcription error');
    }

    const data = await res.json();
    return data.text || '';
  } catch (err) {
    console.warn('Transcription error:', err);
    return '';
  }
}

// Music Generation via Lyria (lyria-3-clip-preview / lyria-3-pro-preview)
export async function generateLyriaMusic(
  prompt: string,
  mode: 'clip' | 'pro' = 'clip'
): Promise<{ success: boolean; audioBase64?: string | null; error?: string }> {
  try {
    const res = await fetch('/api/generate-music', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prompt, mode }),
    });

    return await res.json();
  } catch (err: any) {
    return { success: false, error: err?.message || 'Music generation failed' };
  }
}

export async function requestGeminiTTS(
  text: string,
  voiceName: string = 'Kore',
  emotion: EmotionType = 'happy'
): Promise<{ audioBase64: string | null; mimeType: string | null; sampleRate: number }> {
  try {
    const res = await fetch('/api/tts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        text,
        voiceName,
        emotion,
      }),
    });

    if (!res.ok) {
      return { audioBase64: null, mimeType: null, sampleRate: 24000 };
    }

    const data = await res.json();
    return {
      audioBase64: data.audioBase64 || null,
      mimeType: data.mimeType || null,
      sampleRate: data.sampleRate || 24000,
    };
  } catch {
    return { audioBase64: null, mimeType: null, sampleRate: 24000 };
  }
}

export async function analyzeCameraSnapshot(
  imageBase64: string,
  character: CharacterPreset,
  voiceName?: string,
  source: 'screen' | 'camera' = 'camera',
  userPrompt?: string,
  options?: { fastMode?: boolean; skipTts?: boolean }
): Promise<ChatResponsePayload> {
  try {
    const res = await fetch('/api/vision', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        image: imageBase64,
        characterId: character.id,
        systemPrompt: character.systemPrompt,
        voiceName: voiceName || character.voice.geminiVoice || 'Kore',
        source,
        userPrompt,
        fastMode: options?.fastMode,
        skipTts: options?.skipTts,
      }),
    });

    if (!res.ok) {
      throw new Error('Failed to analyze camera/screen vision');
    }

    return await res.json();
  } catch (err) {
    console.warn('Vision request fallback handled:', err);
    return {
      reply: source === 'screen'
        ? "Sugoi! I'm watching your screen with you, Senpai! Keep up the great work!"
        : "Kyaa! I saw your cute reaction, Master! You always brighten my day!",
      emotion: 'wink',
      action: source === 'screen' ? 'nods happily at your screen' : 'winks cheerfully at camera',
      japanesePhrase: 'Suteki da yo!',
      affectionDelta: 2,
    };
  }
}

export async function extractMemoryFact(
  userUtterance: string
): Promise<string | null> {
  if (!userUtterance || userUtterance.trim().length < 4) return null;
  try {
    const res = await fetch('/api/extract-memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ utterance: userUtterance }),
    });

    if (res.ok) {
      const data = await res.json();
      return data.newMemoryFact || null;
    }
  } catch {
    // Non-blocking background extraction
  }
  return null;
}

export async function consolidateCallMemory(
  sessionTurns: Array<{ sender: string; text: string }>,
  existingFacts: string[],
  currentNickname: string
): Promise<{ newFacts: string[]; detectedName: string | null; detectedNickname: string | null }> {
  if (!sessionTurns || sessionTurns.length < 2) {
    return { newFacts: [], detectedName: null, detectedNickname: null };
  }
  try {
    const res = await fetch('/api/consolidate-call-memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sessionTurns, existingFacts, currentNickname }),
    });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    console.warn('[ConsolidateCallMemory] Failed:', err);
  }
  return { newFacts: [], detectedName: null, detectedNickname: null };
}



