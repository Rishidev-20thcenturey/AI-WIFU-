import { EmotionType } from '../types';

export type FacialActionType =
  | 'pat'
  | 'poke_left'
  | 'poke_right'
  | 'knock'
  | 'shy'
  | 'embarrassed'
  | 'wave'
  | 'angry'
  | 'love'
  | 'wink'
  | 'surprised'
  | 'excited'
  | 'crying';

export interface LiveReactionEvent {
  id: string;
  source: 'user' | 'companion';
  text: string;
  detectedEmotion: EmotionType;
  physicalAction?: FacialActionType;
  blushBoost: number; // 0..1 intensity hint for red cheeks
  badgeLabel: string;
  badgeEmoji: string;
  kaomoji: string;
  color: string;
  timestamp: number;
}

export type LiveReactionListener = (event: LiveReactionEvent) => void;

class LiveReactionEngine {
  private listeners: Set<LiveReactionListener> = new Set();
  private lastTriggerTime: number = 0;
  private lastTriggerWord: string = '';
  private lastEmotion: EmotionType | null = null;

  public subscribe(listener: LiveReactionListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // Analyze live spoken words (from User voice/Live Call transcript or Companion response)
  public analyzeSpokenWords(
    text: string,
    source: 'user' | 'companion',
    forcedEmotion?: EmotionType
  ): LiveReactionEvent | null {
    if (!text || typeof text !== 'string') return null;

    const lower = text.toLowerCase().trim();
    if (lower.length < 2) return null;

    // Cooldown check: allow faster reaction switches across different emotions, prevent rapid duplicate spam
    const now = Date.now();
    if (now - this.lastTriggerTime < 900 && this.lastTriggerWord === lower) {
      return null;
    }

    let detectedEmotion: EmotionType = forcedEmotion || 'happy';
    let physicalAction: FacialActionType | undefined = undefined;
    let blushBoost = 0;
    let badgeLabel = 'Listening';
    let badgeEmoji = '✨';
    let kaomoji = '(✿◡‿◡)';
    let color = '#38bdf8';
    let matched = false;

    // 1. Explicit bracketed emotion tags or strong embarrassed markers
    if (
      lower.includes('[emotion:embarrassed]') ||
      lower.includes('[emotion:blush]') ||
      lower.includes('[emotion:shy]')
    ) {
      detectedEmotion = lower.includes('[emotion:shy]') ? 'shy' : 'embarrassed';
      physicalAction = detectedEmotion === 'shy' ? 'shy' : 'embarrassed';
      blushBoost = 1.0;
      badgeLabel = 'Deep Red Blush!';
      badgeEmoji = '😳';
      kaomoji = '(⁄ ⁄>⁄ ▽ ⁄<⁄ ⁄)';
      color = '#f43f5e';
      matched = true;
    } else if (lower.includes('[emotion:pout]') || lower.includes('[emotion:angry]')) {
      detectedEmotion = 'pout';
      physicalAction = 'angry';
      blushBoost = 0.45;
      badgeLabel = 'Tsundere Pout';
      badgeEmoji = '💢';
      kaomoji = '(・`ω´・)';
      color = '#f59e0b';
      matched = true;
    }

    // 2. Comprehensive Voice-Sensitive Keyword & Semantic Facial Reaction Matching
    if (!matched) {
      // Deep Embarrassment, Flustered, Flirty, Spicy, Awkward or Confessing Voice Triggers
      if (
        this.containsAny(lower, [
          'embarrassing',
          'embarrassed',
          'embarrass',
          'flustered',
          'blush',
          'blushing',
          'cheeks red',
          'red cheeks',
          'red face',
          'face is red',
          'turning red',
          'so red',
          'kyaa',
          'kyaaa',
          'w-what',
          'c-close',
          'y-you',
          'm-more',
          'kiss',
          'mwah',
          'muah',
          'smooch',
          'close your eyes',
          'make out',
          'marry',
          'be my girlfriend',
          'be mine',
          'date me',
          'go out with me',
          'crush on you',
          'in love with you',
          'i love you',
          'love you so much',
          'sexy',
          'hot',
          'babe',
          'underwear',
          'panties',
          'naked',
          'undress',
          'skirt',
          'thighs',
          'bed with me',
          'sleep with me',
          'naughty',
          'lewd',
          'ecchi',
          'hentai',
          'pervert',
          'staring at you',
          'staring at me',
          'hold hands',
          'holding hands',
          'whisper',
          'heartbeat',
          'heart racing',
          'tickle',
          'awkward',
          'cringe',
          'confess',
          'secret',
          'shameless',
          'deserve a reward',
          'little reward',
          'too smooth',
        ])
      ) {
        detectedEmotion = 'embarrassed';
        physicalAction = 'embarrassed';
        blushBoost = 1.0;
        badgeLabel = 'Flustered & Red Cheeks';
        badgeEmoji = '😳';
        kaomoji = '(⁄ ⁄•⁄ω⁄•⁄ ⁄)';
        color = '#f43f5e';
        matched = true;
      }
      // Sweet Shy, Romantic & Bashful Compliments
      else if (
        this.containsAny(lower, [
          'shy',
          'bashful',
          'cute',
          'so pretty',
          'very pretty',
          'beautiful',
          'gorgeous',
          'adorable',
          'kawaii',
          'daisuki',
          'aishiteru',
          'sweetheart',
          'darling',
          'honey',
          'waifu',
          'hug',
          'hugs',
          'cuddle',
          'snuggle',
          'like you',
          'miss you',
          'missed you',
          'look nice',
          'look good',
          'look cute',
          'your eyes',
          'your smile',
          'your voice',
          'angel',
          'goddess',
          'sweet things',
          'sweet',
          'happy now',
        ])
      ) {
        detectedEmotion = 'shy';
        physicalAction = 'shy';
        blushBoost = 0.85;
        badgeLabel = 'Shy Rosy Cheeks';
        badgeEmoji = '🌸';
        kaomoji = '(//ω//)';
        color = '#fb7185';
        matched = true;
      }
      // Praise, Headpats, Starry-Eyed Adoration
      else if (
        this.containsAny(lower, [
          'good girl',
          'pat pat',
          'headpat',
          'head pat',
          'patting',
          'proud of you',
          'best girl',
          'best waifu',
          'you are the best',
          'amazing',
          'wonderful',
          'perfection',
          'brilliant',
          'thank you',
          'thanks',
          'arigato',
          'appreciate',
          'treasure',
          'cherish',
        ])
      ) {
        detectedEmotion = 'love';
        physicalAction = 'love';
        blushBoost = 0.72;
        badgeLabel = 'Starry-Eyed Love';
        badgeEmoji = '🤩';
        kaomoji = '(｡♥‿♥｡)';
        color = '#ec4899';
        matched = true;
      }
      // Tsundere Pout / Teasing / Feisty Anger
      else if (
        this.containsAny(lower, [
          'baka',
          'hmph',
          'pout',
          'idiot',
          'dummy',
          'stupid',
          'annoying',
          'shut up',
          'shutup',
          'mean',
          'meanie',
          'mou',
          'angry',
          'mad at',
          'nonsense',
          'who said',
          "it's not like",
          'stop it',
          'jerk',
          'ugly',
          'weirdo',
          'hate',
          'roast',
        ])
      ) {
        detectedEmotion = 'pout';
        physicalAction = 'angry';
        blushBoost = 0.50;
        badgeLabel = 'Tsundere Pout';
        badgeEmoji = '💢';
        kaomoji = '(・`ω´・)';
        color = '#f59e0b';
        matched = true;
      }
      // Explicit Wink / Smug / Cheeky Flirt (keep laughs out of wink so eyes stay open during normal giggles!)
      else if (
        this.containsAny(lower, [
          'wink',
          'winking',
          'winked',
          'smug',
          'gotcha',
          'rizz',
          'flirt',
        ])
      ) {
        detectedEmotion = 'wink';
        physicalAction = 'wink';
        blushBoost = 0.42;
        badgeLabel = 'Playful Wink';
        badgeEmoji = '😉';
        kaomoji = '(≧◡≦) ♡';
        color = '#a855f7';
        matched = true;
      }
      // Warm Giggles / Teasing / Happy Laughs (keep both eyes wide, bright & cheerful)
      else if (
        this.containsAny(lower, [
          'tease',
          'teasing',
          'haha',
          'hahaha',
          'hehe',
          'ehehe',
          'lol',
          'lmao',
          'funny',
          'joke',
          'giggle',
          'silly',
          'playful',
        ])
      ) {
        detectedEmotion = 'happy';
        blushBoost = 0.34;
        badgeLabel = 'Cheerful Giggle';
        badgeEmoji = '✨';
        kaomoji = '(✿◠‿◠)';
        color = '#ec4899';
        matched = true;
      }
      // Shocked / Surprised
      else if (
        this.containsAny(lower, [
          'wow',
          'omg',
          'oh my god',
          'no way',
          'what?!',
          'wait what',
          'really?!',
          'nani',
          'ehhh',
          'seriously',
          'unbelievable',
          'shock',
          'shocked',
          'surprised',
          'surprise',
          'whoa',
          'holy',
          'for real',
          'insane',
          'crazy',
          'guess what',
        ])
      ) {
        detectedEmotion = 'surprised';
        physicalAction = 'surprised';
        blushBoost = 0.25;
        badgeLabel = 'Wide-Eyed Surprise';
        badgeEmoji = '😲';
        kaomoji = '(⊙_⊙)';
        color = '#06b6d4';
        matched = true;
      }
      // Excited / Thrilled / Hyped
      else if (
        this.containsAny(lower, [
          'yay',
          'woohoo',
          'awesome',
          'excited',
          'exciting',
          'let’s go',
          "let's go",
          'waku waku',
          'sugoi',
          'celebrate',
          'party',
          'hype',
        ])
      ) {
        detectedEmotion = 'excited';
        physicalAction = 'excited';
        blushBoost = 0.35;
        badgeLabel = 'Sparkling Excitement';
        badgeEmoji = '✨';
        kaomoji = '(★^O^★)';
        color = '#eab308';
        matched = true;
      }
      // Greetings & Welcoming
      else if (
        this.containsAny(lower, [
          'hello',
          'hi ',
          'hey ',
          'konnichiwa',
          'yaho',
          'good morning',
          'ohayou',
          'good evening',
          'konbanwa',
          'welcome',
          'okaeri',
          'hiya',
        ])
      ) {
        detectedEmotion = 'happy';
        physicalAction = 'wave';
        blushBoost = 0.22;
        badgeLabel = 'Warm Wave';
        badgeEmoji = '👋';
        kaomoji = '(＾▽＾)/';
        color = '#eab308';
        matched = true;
      }
      // Sleepiness & Cozy Warmth
      else if (
        this.containsAny(lower, [
          'sleep',
          'sleepy',
          'tired',
          'bedtime',
          'goodnight',
          'good night',
          'nap',
          'yawn',
          'oyasumi',
          'nemui',
          'cozy',
          'exhausted',
        ])
      ) {
        detectedEmotion = 'sleepy';
        blushBoost = 0.28;
        badgeLabel = 'Cozy & Sleepy';
        badgeEmoji = '🌙';
        kaomoji = '( ु⁎ᴗ_ᴗ⁎)ु.zZ';
        color = '#818cf8';
        matched = true;
      }
      // Sadness / Empathy / Teary Eyes
      else if (
        this.containsAny(lower, [
          'sad',
          'cry',
          'crying',
          'lonely',
          'depressed',
          'heartbroken',
          'bad day',
          'rough day',
          'worried',
          'scared',
          'anxious',
          'gomen',
        ])
      ) {
        detectedEmotion = 'crying';
        physicalAction = 'crying';
        blushBoost = 0.25;
        badgeLabel = 'Teary Empathy';
        badgeEmoji = '💧';
        kaomoji = '(っ´ω`)ﾉ';
        color = '#60a5fa';
        matched = true;
      }
    }

    // Default fallback if caller passed forcedEmotion
    if (!matched && forcedEmotion) {
      detectedEmotion = forcedEmotion;
      blushBoost =
        forcedEmotion === 'embarrassed'
          ? 1.0
          : forcedEmotion === 'blush' || forcedEmotion === 'shy' || forcedEmotion === 'love'
          ? 0.8
          : forcedEmotion === 'pout' || forcedEmotion === 'wink' || forcedEmotion === 'smug'
          ? 0.45
          : 0.18;
      if (forcedEmotion === 'embarrassed') physicalAction = 'embarrassed';
      else if (forcedEmotion === 'blush' || forcedEmotion === 'shy') physicalAction = 'shy';
      else if (forcedEmotion === 'love') physicalAction = 'love';
      else if (forcedEmotion === 'wink' || forcedEmotion === 'smug') physicalAction = 'wink';
      else if (forcedEmotion === 'angry' || forcedEmotion === 'pout') physicalAction = 'angry';
      else if (forcedEmotion === 'surprised') physicalAction = 'surprised';
      else if (forcedEmotion === 'excited') physicalAction = 'excited';
      else if (forcedEmotion === 'crying') physicalAction = 'crying';

      badgeLabel = `${forcedEmotion.toUpperCase()} Mood`;
      badgeEmoji =
        forcedEmotion === 'embarrassed'
          ? '😳'
          : forcedEmotion === 'shy' || forcedEmotion === 'blush'
          ? '🌸'
          : forcedEmotion === 'love'
          ? '💖'
          : forcedEmotion === 'wink' || forcedEmotion === 'smug'
          ? '😉'
          : '✨';
      kaomoji = '(✿◠‿◠)';
      color = '#38bdf8';
      matched = true;
    }

    if (!matched) {
      return null;
    }

    // Throttle only rapid duplicate triggers of the exact same emotion within 850ms
    if (now - this.lastTriggerTime < 850 && this.lastEmotion === detectedEmotion && !forcedEmotion) {
      return null;
    }

    const event: LiveReactionEvent = {
      id: `rx-${Date.now()}-${Math.random()}`,
      source,
      text,
      detectedEmotion,
      physicalAction,
      blushBoost,
      badgeLabel,
      badgeEmoji,
      kaomoji,
      color,
      timestamp: Date.now(),
    };

    this.lastTriggerTime = now;
    this.lastTriggerWord = lower;
    this.lastEmotion = detectedEmotion;

    this.listeners.forEach((listener) => {
      try {
        listener(event);
      } catch (err) {
        console.warn('[LiveReactionEngine] Listener error:', err);
      }
    });

    return event;
  }

  private containsAny(str: string, keywords: string[]): boolean {
    const normalizedStr = str.toLowerCase();
    return keywords.some((kw) => {
      const normalizedKw = kw.toLowerCase();
      if (normalizedKw.length <= 3) {
        // Word-boundary check for short words like 'hot', 'mad', 'shy', 'lol', 'wow', 'hi '
        const escaped = normalizedKw.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        return new RegExp(`\\b${escaped}\\b`, 'i').test(normalizedStr);
      }
      return normalizedStr.includes(normalizedKw);
    });
  }
}

export const liveReactionEngine = new LiveReactionEngine();
