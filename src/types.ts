export type CapsuleChassisTheme = 'obsidian' | 'mecha_pink' | 'arctic_white';
export type SubDisplayMode = 'idol' | 'live' | 'music_eq' | 'bpm' | 'clock';

export interface CapsuleHardwareConfig {
  chassisTheme: CapsuleChassisTheme;
  subDisplayMode: SubDisplayMode;
  ledColor: string;
  isGlassReflective: boolean;
  isFloorEmitterActive: boolean;
  ambientMode: boolean;
  viewMode: 'capsule' | 'fullscreen';
}

export type EmotionType =
  | 'neutral'
  | 'happy'
  | 'blush'
  | 'shy'
  | 'pout'
  | 'angry'
  | 'embarrassed'
  | 'surprised'
  | 'wink'
  | 'smug'
  | 'love'
  | 'excited'
  | 'thinking'
  | 'sleepy'
  | 'crying';

export type VisemeType = 'rest' | 'aa' | 'ih' | 'ou' | 'ee' | 'oh' | 'pout' | 'smile';

export interface CharacterPreset {
  id: string;
  name: string;
  title: string;
  tagline: string;
  personality: string;
  systemPrompt: string;
  voice: {
    geminiVoice: string; // 'Aoede', 'Zephyr', 'Kore', 'Puck', 'Fenrir'
    webSpeechPitch: number;
    webSpeechRate: number;
    voiceGender: 'female';
    acousticTone?: 'angelic_shrine' | 'tsundere_cat' | 'hologram_idol' | 'mature_actress' | 'cyber_maid' | 'sweet_kouhai';
  };
  appearance: {
    hairStyle: 'twintails' | 'long' | 'bob' | 'ponytail';
    hairColor: string;
    hairHighlight: string;
    eyeColor: string;
    skinTone: string;
    outfit: 'maid' | 'school' | 'cyber' | 'shrine' | 'casual' | 'blazer';
    outfitPrimaryColor: string;
    outfitSecondaryColor: string;
    accessories: ('catEars' | 'ribbon' | 'hairpin' | 'cyberClips' | 'glasses' | 'choker' | 'whiteBarrettes')[];
  };
  defaultEmotion: EmotionType;
  signatureCatchphrase: string;
  starterMessages: string[];
  avatarImage?: string;
}

export interface ChatMessage {
  id: string;
  sender: 'user' | 'waifu';
  text: string;
  image?: string;
  japanesePhrase?: string;
  emotion?: EmotionType;
  action?: string;
  timestamp: number;
  audioUrl?: string;
}

export interface WaifuState {
  characterId: string;
  currentEmotion: EmotionType;
  customEmotionOverride: EmotionType | null;
  emotionIntensity: number; // 0 to 1
  viseme: VisemeType;
  visemeOpenness: number; // 0 to 1
  isTalking: boolean;
  isListening: boolean;
  isThinking: boolean;
  headRotation: { x: number; y: number; z: number }; // Target angles
  eyeGaze: { x: number; y: number }; // -1 to 1
  isBlinking: boolean;
  isBeingPetted: boolean;
  affectionScore: number;
  affectionLevel: number; // 1 to 5
  backgroundId: string;
  ambientEffect: 'sakura' | 'sparkles' | 'rain' | 'hearts' | 'none';
}

export interface CustomizationSettings {
  hairColor: string;
  hairStyle: 'twintails' | 'long' | 'bob' | 'ponytail';
  eyeColor: string;
  outfit: 'maid' | 'school' | 'cyber' | 'shrine' | 'casual' | 'blazer';
  outfitColor: string;
  accessories: {
    catEars: boolean;
    ribbon: boolean;
    hairpin: boolean;
    cyberClips: boolean;
    glasses: boolean;
    choker: boolean;
    whiteBarrettes: boolean;
  };
}

export interface VoiceSettings {
  geminiVoice: string; // 'Kore' | 'Aoede' | 'Zephyr' | 'Puck' | 'Fenrir'
  speed: number; // 0.8 to 1.4
  pitch: number; // 0.8 to 1.5
  autoSpeechResume: boolean;
  voiceMode: 'studio_ai' | 'neural_web';
}

export interface BackgroundScene {
  id: string;
  name: string;
  timeOfDay: 'day' | 'sunset' | 'night' | 'cyber';
  bgGradient: string;
  ambientParticles: 'sakura' | 'sparkles' | 'rain' | 'hearts' | 'dust' | 'none';
  description: string;
  imageUrl?: string;
  isLight?: boolean;
  pattern?: 'dot-matrix' | 'none';
}

export type MemoryCategory = 'identity' | 'interest' | 'preference' | 'experience' | 'custom';

export interface MemoryItem {
  id: string;
  category: MemoryCategory;
  fact: string;
  timestamp: number;
}

export interface UserMemoryProfile {
  userName: string;
  userNickname: string;
  memories: MemoryItem[];
  customNotes: string;
  infiniteMemoryEnabled: boolean;
  totalConversations: number;
  lastInteraction: number;
}

export type OSStageMode = 'os' | 'studio';

export type OSBehaviorMode = 'perched' | 'blocking' | 'roaming' | 'peeking' | 'watching';

export interface OSStagePose {
  mode: OSBehaviorMode;
  /** Normalized horizontal viewport anchor (0 = left edge, 1 = right edge) */
  anchorX: number;
  /** Normalized vertical viewport anchor (0 = top edge, 1 = bottom edge) */
  anchorY: number;
  /** Optional target point (e.g., popup button or anime video center) in normalized viewport coords */
  targetX?: number;
  targetY?: number;
  /** Which arm reaches outward in blocking or pointing pose */
  reachSide?: 'left' | 'right';
  /** Desired torso facing angle in radians */
  facingYaw?: number;
  /** Optional character scale multiplier for OS stage framing */
  scale?: number;
  /** Optional walk velocity direction (-1 left, 1 right) while roaming */
  walkDir?: number;
}

export interface OSComicCaption {
  id: number;
  text: string;
  tone: 'alert' | 'tease' | 'happy' | 'curious' | 'shy';
  /** Normalized anchor on viewport (0..1) */
  x: number;
  y: number;
}

