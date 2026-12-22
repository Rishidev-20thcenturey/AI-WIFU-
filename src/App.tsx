import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  CharacterPreset,
  CustomizationSettings,
  EmotionType,
  VisemeType,
  ChatMessage,
  BackgroundScene,
  VoiceSettings,
  UserMemoryProfile,
  OSStageMode,
  OSStagePose,
  OSComicCaption,
} from './types';
import { CHARACTER_PRESETS } from './data/characters';
import { BACKGROUND_SCENES } from './data/sceneries';
import { audioEngine } from './services/audioEngine';
import { musicEngine, PRESET_TRACKS, MusicTrack } from './services/musicEngine';
import { memoryEngine } from './services/memoryEngine';
import { liveReactionEngine, FacialActionType } from './services/liveReactionEngine';
import {
  DEFAULT_VRM_URL,
  ANDROID_LOCAL_CUSTOM_VRM_PATH,
  saveCustomVrmFile,
  loadCustomVrmRecord,
  clearCustomVrmFile,
  saveVrmSelection,
  loadVrmSelection,
} from './services/customVrmStorage';
import {
  sendChatWithVoice,
  requestGeminiTTS,
  analyzeCameraSnapshot,
  transcribeAudioRecording,
  extractMemoryFact,
  consolidateCallMemory,
} from './services/geminiService';
import { GeminiLiveAudioClient } from './services/geminiLiveClient';
import { AnimeCharacterCanvas } from './components/AnimeCharacterCanvas';
import { VRMCharacterCanvas } from './components/VRMCharacterCanvas';
import { MusicPlayerModal } from './components/MusicPlayerModal';
import { VoiceSettingsModal } from './components/VoiceSettingsModal';
import { ChatHUD } from './components/ChatHUD';
import { CompanionHeader } from './components/CompanionHeader';
import { CompanionChatBar } from './components/CompanionChatBar';
import { CompanionMenuDrawer } from './components/CompanionMenuDrawer';
import { WardrobeModal } from './components/WardrobeModal';
import { CameraVisionModal } from './components/CameraVisionModal';
import { LiveVisionPiP } from './components/LiveVisionPiP';
import { AffectionModal } from './components/AffectionModal';
import { MemoryCoreModal } from './components/MemoryCoreModal';
import { SnapshotModal } from './components/SnapshotModal';
import { LivingOSStage } from './components/LivingOSStage';
import { Sparkles, Music, Box, Waves, Phone, PhoneCall, PhoneOff, Eye, EyeOff, Maximize2, Minimize2, Brain, X } from 'lucide-react';

interface SpeechRecognitionEvent {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [index: number]: {
        transcript: string;
      };
    };
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
}

declare global {
  interface Window {
    SpeechRecognition?: new () => SpeechRecognitionInstance;
    webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    onAndroidScreenCapture?: (base64Jpeg: string) => void;
    onAndroidSpeechTranscript?: (text: string) => void;
    onAndroidTtsDone?: () => void;
    kiraOverlayCommand?: (action: string, value?: string) => void;
    KiraAndroid?: {
      requestSeeScreen?: () => void;
      hideOverlay?: () => void;
      playAudioBase64?: (base64Audio: string, mimeType: string) => void;
      stopSpeaking?: () => void;
      setFocusEnabled?: (enabled: boolean) => void;
      setListening?: (enabled: boolean) => void;
    };
  }
}

const defaultCharacter = CHARACTER_PRESETS.find((c) => c.id === 'kira') || CHARACTER_PRESETS[0];

export default function App() {
  // 1. Character & Customization State (Default: Kira)
  const [selectedCharacter, setSelectedCharacter] = useState<CharacterPreset>(defaultCharacter);
  const [customization, setCustomization] = useState<CustomizationSettings>({
    hairColor: defaultCharacter.appearance.hairColor,
    hairStyle: defaultCharacter.appearance.hairStyle,
    eyeColor: defaultCharacter.appearance.eyeColor,
    outfit: defaultCharacter.appearance.outfit,
    outfitColor: defaultCharacter.appearance.outfitPrimaryColor,
    accessories: {
      catEars: defaultCharacter.appearance.accessories.includes('catEars'),
      ribbon: defaultCharacter.appearance.accessories.includes('ribbon'),
      hairpin: defaultCharacter.appearance.accessories.includes('hairpin'),
      cyberClips: defaultCharacter.appearance.accessories.includes('cyberClips'),
      glasses: defaultCharacter.appearance.accessories.includes('glasses'),
      choker: defaultCharacter.appearance.accessories.includes('choker'),
      whiteBarrettes: defaultCharacter.appearance.accessories.includes('whiteBarrettes'),
    },
  });

  const [selectedBackground, setSelectedBackground] = useState<BackgroundScene>(BACKGROUND_SCENES[0]);

  // 2. Voice Matrix & Real-time Acoustics State
  const [voiceSettings, setVoiceSettings] = useState<VoiceSettings>({
    geminiVoice: defaultCharacter.voice.geminiVoice || 'Zephyr',
    speed: defaultCharacter.voice.webSpeechRate || 1.08,
    pitch: defaultCharacter.voice.webSpeechPitch || 1.34,
    autoSpeechResume: true,
    voiceMode: 'studio_ai',
  });
  const [isLiveVoiceCallActive, setIsLiveVoiceCallActive] = useState<boolean>(false);
  const [isVoiceSettingsOpen, setIsVoiceSettingsOpen] = useState<boolean>(false);

  // 3. 3D VRM & 2.5D Engine State
  const [renderEngine, setRenderEngine] = useState<'3d-vrm' | '2d-live2d'>('3d-vrm');
  const [customVrmUrl, setCustomVrmUrl] = useState<string | null>(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const vrmParam = params.get('vrm');
      if (vrmParam === 'custom') {
        const ver = params.get('v') || String(Date.now());
        return `${ANDROID_LOCAL_CUSTOM_VRM_PATH}?v=${encodeURIComponent(ver)}`;
      }
      if (vrmParam === 'preset_b') return '/avatar_b.vrm';
      if (vrmParam === 'preset_a') return '/avatar.vrm';
      if (vrmParam === 'default') return DEFAULT_VRM_URL;
      const saved = loadVrmSelection();
      if (saved.selection && saved.selection !== 'custom') {
        return saved.selection;
      }
    }
    return DEFAULT_VRM_URL;
  });
  const [customVrmName, setCustomVrmName] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const saved = loadVrmSelection();
    return saved.selection === 'custom' ? saved.customName : null;
  });
  const activeBlobVrmUrlRef = useRef<string | null>(null);
  const isCustomVrmActive =
    !!customVrmUrl &&
    (customVrmUrl.startsWith('blob:') || customVrmUrl.startsWith(ANDROID_LOCAL_CUSTOM_VRM_PATH));

  const applyBlobVrmUrl = useCallback((blobUrl: string, fileName: string | null) => {
    if (activeBlobVrmUrlRef.current && activeBlobVrmUrlRef.current !== blobUrl) {
      URL.revokeObjectURL(activeBlobVrmUrlRef.current);
    }
    activeBlobVrmUrlRef.current = blobUrl;
    setCustomVrmName(fileName);
    setCustomVrmUrl(blobUrl);
  }, []);

  const handleUploadCustomVrm = useCallback(
    (file: File) => {
      const blobUrl = URL.createObjectURL(file);
      applyBlobVrmUrl(blobUrl, file.name || 'custom.vrm');
      void saveCustomVrmFile(file);
    },
    [applyBlobVrmUrl]
  );

  const handleSelectVrmPreset = useCallback((url: string) => {
    if (activeBlobVrmUrlRef.current) {
      URL.revokeObjectURL(activeBlobVrmUrlRef.current);
      activeBlobVrmUrlRef.current = null;
    }
    setCustomVrmName(null);
    saveVrmSelection(url, null);
    setCustomVrmUrl(url);
  }, []);

  const handleResetCustomVrm = useCallback(() => {
    if (activeBlobVrmUrlRef.current) {
      URL.revokeObjectURL(activeBlobVrmUrlRef.current);
      activeBlobVrmUrlRef.current = null;
    }
    setCustomVrmName(null);
    void clearCustomVrmFile();
    setCustomVrmUrl(DEFAULT_VRM_URL);
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('overlay') === 'true' && params.get('vrm')) {
      return;
    }
    const saved = loadVrmSelection();
    if (saved.selection !== 'custom') return;
    let cancelled = false;
    void loadCustomVrmRecord().then((rec) => {
      if (cancelled || !rec) return;
      const blob = new Blob([rec.buffer], { type: 'model/gltf-binary' });
      const blobUrl = URL.createObjectURL(blob);
      applyBlobVrmUrl(blobUrl, rec.name);
    });
    return () => {
      cancelled = true;
    };
  }, [applyBlobVrmUrl]);

  useEffect(() => {
    return () => {
      if (activeBlobVrmUrlRef.current) {
        URL.revokeObjectURL(activeBlobVrmUrlRef.current);
        activeBlobVrmUrlRef.current = null;
      }
    };
  }, []);

  // 4. Music Player & Rhythm State
  const [isPlayingMusic, setIsPlayingMusic] = useState<boolean>(false);
  const [currentTrack, setCurrentTrack] = useState<MusicTrack>(PRESET_TRACKS[0]);
  const [isMusicPlayerOpen, setIsMusicPlayerOpen] = useState<boolean>(false);
  const [isDancing, setIsDancing] = useState<boolean>(false);

  // 5. Animation & Expression State
  const [currentEmotion, setCurrentEmotion] = useState<EmotionType>(defaultCharacter.defaultEmotion || 'pout');
  const [viseme, setViseme] = useState<VisemeType>('rest');
  const [visemeOpenness, setVisemeOpenness] = useState<number>(0);
  const [isTalking, setIsTalking] = useState<boolean>(false);
  const [isListening, setIsListening] = useState<boolean>(false);
  const [isThinking, setIsThinking] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);

  // 6. Conversation & Affection State (Persistent across calls, sessions, and reloads)
  const [chatHistory, setChatHistory] = useState<ChatMessage[]>(() => {
    try {
      const raw = localStorage.getItem('KIRA_CHAT_HISTORY_V2');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) return parsed;
      }
    } catch {}
    return [];
  });

  const [affectionScore, setAffectionScore] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('KIRA_AFFECTION_SCORE');
      if (raw) return Math.min(100, Math.max(0, parseInt(raw, 10)));
    } catch {}
    return 25;
  });
  const [affectionLevel, setAffectionLevel] = useState<number>(1);
  const [headPatCount, setHeadPatCount] = useState<number>(() => {
    try {
      const raw = localStorage.getItem('KIRA_HEADPAT_COUNT');
      if (raw) return parseInt(raw, 10) || 0;
    } catch {}
    return 0;
  });

  // Auto-save conversation history & affection levels to long-term storage
  useEffect(() => {
    try {
      if (chatHistory.length > 0) {
        localStorage.setItem('KIRA_CHAT_HISTORY_V2', JSON.stringify(chatHistory.slice(-50)));
      }
    } catch {}
  }, [chatHistory]);

  useEffect(() => {
    try {
      localStorage.setItem('KIRA_AFFECTION_SCORE', String(affectionScore));
    } catch {}
  }, [affectionScore]);

  useEffect(() => {
    try {
      localStorage.setItem('KIRA_HEADPAT_COUNT', String(headPatCount));
    } catch {}
  }, [headPatCount]);

  // 7. Voice Recognition & Gemini Live Client State
  const [isContinuousListen, setIsContinuousListen] = useState<boolean>(false);
  const [interimTranscript, setInterimTranscript] = useState<string>('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const liveClientRef = useRef<GeminiLiveAudioClient | null>(null);
  const playbackIdRef = useRef<number>(0);
  const isCompanionSpeakingRef = useRef<boolean>(false);
  const lastCompanionSpeechEndTimeRef = useRef<number>(0);
  const recentSpokenWaifuTextsRef = useRef<string[]>([]);
  const activePushModeRef = useRef<'none' | 'recognition' | 'media_recorder'>('none');
  const lastProcessedSpeechRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const isProcessingMessageRef = useRef<boolean>(false);
  const isContinuousListenRef = useRef<boolean>(false);
  const isLiveVoiceCallActiveRef = useRef<boolean>(false);
  const isTalkingRef = useRef<boolean>(false);
  const isThinkingRef = useRef<boolean>(false);

  useEffect(() => {
    isContinuousListenRef.current = isContinuousListen;
  }, [isContinuousListen]);

  useEffect(() => {
    isLiveVoiceCallActiveRef.current = isLiveVoiceCallActive;
  }, [isLiveVoiceCallActive]);

  useEffect(() => {
    isTalkingRef.current = isTalking;
  }, [isTalking]);

  useEffect(() => {
    isThinkingRef.current = isThinking;
  }, [isThinking]);

  // Media recorder for gemini-3.5-transcribe Audio Transcription
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const lastPatTimeRef = useRef<number>(0);
  const lastPokeTimeRef = useRef<number>(0);
  const selectedCharacterRef = useRef(selectedCharacter);
  const voiceSettingsRef = useRef(voiceSettings);
  const chatHistoryRef = useRef(chatHistory);
  const affectionScoreRef = useRef(affectionScore);
  const headPatCountRef = useRef(headPatCount);
  selectedCharacterRef.current = selectedCharacter;
  voiceSettingsRef.current = voiceSettings;
  chatHistoryRef.current = chatHistory;
  affectionScoreRef.current = affectionScore;
  headPatCountRef.current = headPatCount;

  // 8. Modals & View Mode State
  const [isMenuDrawerOpen, setIsMenuDrawerOpen] = useState(false);
  const [activeStance, setActiveStance] = useState<'idol' | 'shy' | 'playful' | 'curious'>('idol');
  const [isWardrobeOpen, setIsWardrobeOpen] = useState(false);
  const [isVisionOpen, setIsVisionOpen] = useState(false);
  const [isLiveVisionActive, setIsLiveVisionActive] = useState(false);
  const latestVisionFrameRef = useRef<string | null>(null);
  const [isAffectionOpen, setIsAffectionOpen] = useState(false);
  const [isMemoryCoreOpen, setIsMemoryCoreOpen] = useState(false);
  const [memoryProfile, setMemoryProfile] = useState<UserMemoryProfile>(() => memoryEngine.getProfile());
  const [memoryToast, setMemoryToast] = useState<string | null>(null);
  const [liveCallNotice, setLiveCallNotice] = useState<string | null>(null);
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const [sessionSnapshots, setSessionSnapshots] = useState<string[]>([]);
  const [isPlainMode, setIsPlainMode] = useState<boolean>(false);
  const [isNativeOverlay] = useState<boolean>(() => {
    try {
      return new URLSearchParams(window.location.search).get('overlay') === 'true';
    } catch {
      return false;
    }
  });
  const [overlayWalkDir, setOverlayWalkDir] = useState<-1 | 0 | 1>(0);
  const [overlayPose, setOverlayPose] = useState<'none' | 'sit' | 'stretch' | 'bounce' | 'sleepy' | 'shy_hand' | 'hair_touch' | 'curious_lean' | 'curtsy'>('none');
  const [isOverlayChatOpen, setIsOverlayChatOpen] = useState<boolean>(false);
  const [overlayChatText, setOverlayChatText] = useState<string>('');
  const [overlaySubtitle, setOverlaySubtitle] = useState<string | null>(null);
  const overlaySubtitleTimerRef = useRef<number | null>(null);
  const androidTtsVisemeTimerRef = useRef<number | null>(null);
  const androidTtsDoneCallbackRef = useRef<(() => void) | null>(null);
  const autoVoiceExprTimersRef = useRef<number[]>([]);
  const [stageMode, setStageMode] = useState<OSStageMode>(() => {
    try {
      const saved = localStorage.getItem('KIRA_STAGE_MODE');
      if (saved === 'studio' || saved === 'os') return saved;
    } catch {}
    return 'os';
  });
  const [isOsChatOpen, setIsOsChatOpen] = useState<boolean>(false);
  const [osStagePose, setOsStagePose] = useState<OSStagePose>({
    mode: 'perched',
    anchorX: 0.42,
    anchorY: 0.59,
    targetX: 0.5,
    targetY: 0.4,
    facingYaw: 0.16,
    scale: 0.98,
  });
  const [osExternalCaption, setOsExternalCaption] = useState<OSComicCaption | null>(null);
  const osCaptionTimerRef = useRef<number | null>(null);
  const [liveCallDuration, setLiveCallDuration] = useState<number>(0);
  const [externalVrmAction, setExternalVrmAction] = useState<{
    type: FacialActionType;
    id: number;
    silent?: boolean;
  } | null>(null);
  const rollingSpeechBufferRef = useRef<{ userText: string; userTime: number; companionText: string; companionTime: number }>({
    userText: '',
    userTime: 0,
    companionText: '',
    companionTime: 0,
  });
  const lastVoiceReactionRef = useRef<{ action: string; time: number }>({ action: '', time: 0 });

  const triggerVoiceFacialReaction = useCallback(
    (
      chunk: string,
      source: 'user' | 'companion',
      opts?: { silent?: boolean; forcedEmotion?: EmotionType }
    ): EmotionType | null => {
      const clean = chunk.trim();
      if (!clean) return null;
      const now = Date.now();
      const buf = rollingSpeechBufferRef.current;

      // Append to rolling ~4.5s speech buffer so fragmented voice streams catch multi-word phrases (e.g., "so embarrassing", "cheeks red")
      let combined = clean;
      if (source === 'user') {
        if (now - buf.userTime < 4500 && buf.userText) {
          combined = buf.userText.endsWith(clean) ? buf.userText : `${buf.userText} ${clean}`.slice(-180);
        }
        buf.userText = combined;
        buf.userTime = now;
      } else {
        if (now - buf.companionTime < 4500 && buf.companionText) {
          combined = buf.companionText.endsWith(clean) ? buf.companionText : `${buf.companionText} ${clean}`.slice(-180);
        }
        buf.companionText = combined;
        buf.companionTime = now;
      }

      // First try exact current chunk, then fall back to rolling multi-word window
      const rx =
        liveReactionEngine.analyzeSpokenWords(clean, source, opts?.forcedEmotion) ||
        (combined !== clean ? liveReactionEngine.analyzeSpokenWords(combined, source, opts?.forcedEmotion) : null);

      if (rx) {
        setCurrentEmotion(rx.detectedEmotion);
        if (rx.physicalAction) {
          const isSameAction = lastVoiceReactionRef.current.action === rx.physicalAction;
          if (!isSameAction || now - lastVoiceReactionRef.current.time > 900) {
            lastVoiceReactionRef.current = { action: rx.physicalAction, time: now };
            setExternalVrmAction({
              type: rx.physicalAction,
              id: now + Math.floor(Math.random() * 100),
              silent: opts?.silent,
            });
          }
        }
        return rx.detectedEmotion;
      }
      return null;
    },
    []
  );
  const [externalCameraResetId, setExternalCameraResetId] = useState<number>(0);
  const [cameraFraming, setCameraFraming] = useState<'full' | 'portrait'>('full');

  // Live Voice Call session duration tracker
  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isLiveVoiceCallActive) {
      setLiveCallDuration(0);
      const start = Date.now();
      timer = setInterval(() => {
        setLiveCallDuration(Math.floor((Date.now() - start) / 1000));
      }, 1000);
    } else {
      setLiveCallDuration(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isLiveVoiceCallActive]);

  // Trigger speech recognition resumption after waifu finishes talking
  const restartListeningIfLive = useCallback(() => {
    if (
      !isLiveVoiceCallActiveRef.current &&
      isContinuousListenRef.current &&
      recognitionRef.current &&
      !isTalkingRef.current &&
      !isThinkingRef.current &&
      !isCompanionSpeakingRef.current &&
      !isProcessingMessageRef.current
    ) {
      setTimeout(() => {
        if (
          !isLiveVoiceCallActiveRef.current &&
          isContinuousListenRef.current &&
          recognitionRef.current &&
          !isTalkingRef.current &&
          !isThinkingRef.current &&
          !isCompanionSpeakingRef.current &&
          !isProcessingMessageRef.current
        ) {
          try {
            recognitionRef.current.start();
          } catch {
            // ignore if already listening
          }
        }
      }, 1200);
    }
  }, []);

  // Speak Waifu reply using Studio AI TTS and real-time EQ visemes (Single Audio Arbiter)
  const speakWaifuReply = useCallback(
    async (
      text: string,
      char: CharacterPreset,
      emotion: EmotionType,
      preloadedAudioBase64?: string | null,
      sampleRate: number = 24000,
      preloadedMimeType?: string | null
    ) => {
      // If a Live Voice Call is currently active, it delivers real-time voice streaming; skip standalone TTS
      if (isLiveVoiceCallActiveRef.current) return;

      const currentPlaybackId = ++playbackIdRef.current;
      isCompanionSpeakingRef.current = true;

      // Track recent spoken sentences to eliminate acoustic speaker feedback
      if (text && text.trim()) {
        recentSpokenWaifuTextsRef.current = [
          ...recentSpokenWaifuTextsRef.current.slice(-6),
          text.trim().toLowerCase(),
        ];
      }

      // Abort any active speech recognition to prevent feedback loops
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }

      audioEngine.stopPlayback();
      if (autoVoiceExprTimersRef.current.length > 0) {
        autoVoiceExprTimersRef.current.forEach((id) => clearTimeout(id));
        autoVoiceExprTimersRef.current = [];
      }
      if (window.KiraAndroid?.stopSpeaking) {
        window.KiraAndroid.stopSpeaking();
      }
      if (androidTtsVisemeTimerRef.current !== null) {
        clearInterval(androidTtsVisemeTimerRef.current);
        androidTtsVisemeTimerRef.current = null;
      }

      if (isMuted) {
        isCompanionSpeakingRef.current = false;
        isProcessingMessageRef.current = false;
        lastCompanionSpeechEndTimeRef.current = Date.now();
        restartListeningIfLive();
        return;
      }
      setIsTalking(true);
      setCurrentEmotion(emotion);

      // Schedule auto voice expressions clause-by-clause specifically for KIRA speaking
      // (distinct from reactive listening expressions when the USER speaks)
      const clauses = text
        .split(/(?<=[.!?—,…])\s+|(?<=,)\s+/)
        .map((c) => c.trim())
        .filter((c) => c.length > 1);
      if (clauses.length > 0) {
        let elapsedMs = 0;
        clauses.forEach((clause, idx) => {
          const timerId = window.setTimeout(() => {
            if (playbackIdRef.current !== currentPlaybackId || !isCompanionSpeakingRef.current) return;
            const lower = clause.toLowerCase();
            // Expressive speaking beats distinct from user listening reactions
            const matched = triggerVoiceFacialReaction(clause, 'companion', { silent: true });
            if (!matched) {
              if (clause.includes('!')) {
                setCurrentEmotion(idx % 2 === 0 ? 'excited' : 'smug');
              } else if (clause.includes('?')) {
                setCurrentEmotion('thinking');
              } else if (/(haha|hehe|ehehe|tease|silly|dummy|baka)/.test(lower)) {
                setCurrentEmotion(idx % 2 === 0 ? 'wink' : 'smug');
              } else if (/(wait|stop|no|careful|scam|danger)/.test(lower)) {
                setCurrentEmotion('surprised');
              } else if (/(blush|shy|cute|sweet|love|heart|flustered)/.test(lower)) {
                setCurrentEmotion(idx % 2 === 0 ? 'shy' : 'embarrassed');
              } else {
                const speakCycle: EmotionType[] = [emotion, 'happy', 'wink', emotion];
                setCurrentEmotion(speakCycle[idx % speakCycle.length]);
              }
            }
          }, elapsedMs);
          autoVoiceExprTimersRef.current.push(timerId);
          elapsedMs += Math.max(1150, Math.min(2600, clause.length * 68));
        });
      }

      if (isNativeOverlay && text.trim()) {
        setOverlaySubtitle(text.trim());
        if (overlaySubtitleTimerRef.current) clearTimeout(overlaySubtitleTimerRef.current);
      }

      let isDone = false;
      let watchdogTimer: number | null = null;
      const onPlaybackDone = () => {
        if (isDone) return;
        isDone = true;
        if (watchdogTimer !== null) {
          clearTimeout(watchdogTimer);
          watchdogTimer = null;
        }
        if (playbackIdRef.current === currentPlaybackId) {
          if (autoVoiceExprTimersRef.current.length > 0) {
            autoVoiceExprTimersRef.current.forEach((id) => clearTimeout(id));
            autoVoiceExprTimersRef.current = [];
          }
          if (androidTtsVisemeTimerRef.current !== null) {
            clearInterval(androidTtsVisemeTimerRef.current);
            androidTtsVisemeTimerRef.current = null;
          }
          setIsTalking(false);
          setViseme('rest');
          setVisemeOpenness(0);
          isCompanionSpeakingRef.current = false;
          isProcessingMessageRef.current = false;
          lastCompanionSpeechEndTimeRef.current = Date.now();
          if (isNativeOverlay) {
            if (overlaySubtitleTimerRef.current) clearTimeout(overlaySubtitleTimerRef.current);
            overlaySubtitleTimerRef.current = window.setTimeout(() => {
              setOverlaySubtitle(null);
            }, 2600);
          }
          restartListeningIfLive();
        }
      };

      // Failsafe watchdog timer: ensure speech lock is released even if browser audio stalls
      const estimatedDurationMs = Math.max(3000, Math.min(15000, (text.length / 12) * 1000 + 2000));
      watchdogTimer = window.setTimeout(() => {
        watchdogTimer = null;
        if (playbackIdRef.current === currentPlaybackId && isCompanionSpeakingRef.current) {
          onPlaybackDone();
        }
      }, estimatedDurationMs);

      // 1. Obtain audio exclusively from the Gemini Studio Voice API
      let activeAudioBase64: string | null = preloadedAudioBase64 || null;
      let activeMimeType: string = preloadedMimeType || 'audio/wav';
      let activeSampleRate: number = sampleRate || 24000;

      if (!activeAudioBase64) {
        try {
          const ttsRes = await requestGeminiTTS(
            text,
            voiceSettings.geminiVoice || char.voice.geminiVoice,
            emotion
          );
          if (playbackIdRef.current !== currentPlaybackId) {
            isProcessingMessageRef.current = false;
            return;
          }
          if (ttsRes.audioBase64) {
            activeAudioBase64 = ttsRes.audioBase64;
            activeMimeType = ttsRes.mimeType || 'audio/wav';
            activeSampleRate = ttsRes.sampleRate || 24000;
          }
        } catch (err) {
          console.warn('[TTS] Studio voice request failed:', err);
        }
      }

      if (playbackIdRef.current !== currentPlaybackId) {
        isProcessingMessageRef.current = false;
        return;
      }

      if (!activeAudioBase64) {
        onPlaybackDone();
        return;
      }

      // 2. Native Android overlay playback via MediaPlayer
      if (window.KiraAndroid?.playAudioBase64) {
        const visemes: VisemeType[] = ['aa', 'ih', 'oh', 'ee', 'ou'];
        let vIdx = 0;
        androidTtsDoneCallbackRef.current = onPlaybackDone;
        androidTtsVisemeTimerRef.current = window.setInterval(() => {
          setViseme(visemes[vIdx % visemes.length]);
          setVisemeOpenness(0.32 + Math.random() * 0.52);
          vIdx++;
        }, 125);
        window.KiraAndroid.playAudioBase64(activeAudioBase64, activeMimeType);
        return;
      }

      // 3. Web browser playback with frequency-driven lip-sync
      try {
        const audioBuffer = await audioEngine.decodeBase64ToBuffer(
          activeAudioBase64,
          activeSampleRate,
          activeMimeType
        );
        if (playbackIdRef.current !== currentPlaybackId) {
          isProcessingMessageRef.current = false;
          return;
        }
        if (audioBuffer) {
          audioEngine.playAudioBuffer(
            audioBuffer,
            (v, openness) => {
              setViseme(v);
              setVisemeOpenness(openness);
            },
            onPlaybackDone
          );
          return;
        }
      } catch (err) {
        console.warn('[Audio] Playback decode failed:', err);
      }

      onPlaybackDone();
    },
    [isMuted, isLiveVoiceCallActive, isNativeOverlay, voiceSettings, restartListeningIfLive, triggerVoiceFacialReaction]
  );

  // Knock on Capsule Glass handler
  const handleKnockGlass = useCallback(() => {
    audioEngine.playSoundEffect('knock');
    setAffectionScore((prev) => Math.min(100, prev + 2));
    setCurrentEmotion('love');

    const knockReplies = [
      "Did you just tap on my glass? I am pressing my hand right against yours!",
      "Tok-tok! Ehehe, I hear you loud and clear! I'm right here with you inside CODE27!",
      "Mou~ You startled me for a second, Senpai! But I love seeing your face up close!",
    ];
    const reply = knockReplies[Math.floor(Math.random() * knockReplies.length)];

    const knockMsg: ChatMessage = {
      id: `knock-${Date.now()}`,
      sender: 'waifu',
      text: reply,
      japanesePhrase: 'Tonton~ (トントン)',
      emotion: 'love',
      action: 'presses palm gently against the front glass cylinder with a blush',
      timestamp: Date.now(),
    };

    setChatHistory((prev) => [...prev, knockMsg]);
    speakWaifuReply(reply, selectedCharacter, 'love');
  }, [selectedCharacter, speakWaifuReply]);

  // Toggle procedural music playback
  const handleTogglePlayMusic = useCallback((track?: MusicTrack) => {
    const playing = musicEngine.togglePlay(track);
    setIsPlayingMusic(playing);
    if (playing) {
      setIsDancing(true);
      setCurrentTrack(musicEngine.getCurrentTrack());
      setCurrentEmotion('happy');
    } else {
      setIsDancing(false);
    }
  }, []);

  const handleSelectMusicTrack = useCallback((track: MusicTrack) => {
    setCurrentTrack(track);
    musicEngine.playTrack(track);
    setIsPlayingMusic(true);
    setIsDancing(true);
  }, []);

  // Calculate affection level milestone
  useEffect(() => {
    let lvl = 1;
    if (affectionScore >= 100) lvl = 5;
    else if (affectionScore >= 75) lvl = 4;
    else if (affectionScore >= 50) lvl = 3;
    else if (affectionScore >= 25) lvl = 2;
    setAffectionLevel(lvl);
  }, [affectionScore]);

  // When switching character, load defaults cleanly without intrusive auto-greeting speech
  const handleSelectCharacter = (char: CharacterPreset) => {
    audioEngine.stopPlayback();
    audioEngine.setAcousticProfile(char.voice.acousticTone);
    setIsTalking(false);
    setViseme('rest');
    setSelectedCharacter(char);
    setVoiceSettings((prev) => ({
      ...prev,
      geminiVoice: char.voice.geminiVoice || 'Kore',
      pitch: char.voice.webSpeechPitch || 1.25,
      speed: char.voice.webSpeechRate || 1.05,
    }));
    setCustomization({
      hairColor: char.appearance.hairColor,
      hairStyle: char.appearance.hairStyle,
      eyeColor: char.appearance.eyeColor,
      outfit: char.appearance.outfit,
      outfitColor: char.appearance.outfitPrimaryColor,
      accessories: {
        catEars: char.appearance.accessories.includes('catEars'),
        ribbon: char.appearance.accessories.includes('ribbon'),
        hairpin: char.appearance.accessories.includes('hairpin'),
        cyberClips: char.appearance.accessories.includes('cyberClips'),
        glasses: char.appearance.accessories.includes('glasses'),
        choker: char.appearance.accessories.includes('choker'),
        whiteBarrettes: char.appearance.accessories.includes('whiteBarrettes'),
      },
    });
    setCurrentEmotion(char.defaultEmotion);
  };

  // Ultra-Fast Unified Chat + Voice Dispatcher
  const handleSendMessage = useCallback(
    async (text: string, attachedImage?: string) => {
      const cleanText = text.trim();
      if (!cleanText && !attachedImage) return;

      // If already generating a reply, skip rapid duplicate triggers
      if (isThinkingRef.current) {
        console.log('[Dispatcher] Already thinking/generating reply, skipping duplicate');
        return;
      }

      // If companion is currently speaking, stop previous speech and allow user to speak/interrupt
      if (isCompanionSpeakingRef.current) {
        audioEngine.stopPlayback();
        isCompanionSpeakingRef.current = false;
        setIsTalking(false);
        setViseme('rest');
        setVisemeOpenness(0);
      }

      isProcessingMessageRef.current = true;
      setIsThinking(true);
      isThinkingRef.current = true;

      // Watchdog timeout to prevent getting permanently stuck thinking
      const thinkingWatchdog = setTimeout(() => {
        if (isThinkingRef.current) {
          setIsThinking(false);
          isThinkingRef.current = false;
          isProcessingMessageRef.current = false;
        }
      }, 12000);

      // Immediately abort and silence any listening during generation and speech
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {
          // ignore
        }
      }
      setIsListening(false);

      const userMsg: ChatMessage = {
        id: `user-${Date.now()}`,
        sender: 'user',
        text: cleanText || 'Look at this photo!',
        image: attachedImage,
        timestamp: Date.now(),
      };

      // Trigger instant real-time auto-reaction to user's input words
      if (cleanText) {
        triggerVoiceFacialReaction(cleanText, 'user', { silent: true });
      }

      setChatHistory((prev) => [...prev, userMsg]);

      try {
        const memoryContext = memoryEngine.generateMemoryPromptContext();
        const nickname = memoryProfile.userNickname || memoryProfile.userName || 'Senpai';
        const currentVisionFrame = attachedImage || (isLiveVisionActive ? latestVisionFrameRef.current : null);

        const response = await sendChatWithVoice(
          cleanText || 'Look at this photo and tell me what you see!',
          selectedCharacter,
          chatHistory,
          affectionScore,
          undefined,
          voiceSettings.geminiVoice,
          memoryContext,
          nickname,
          currentVisionFrame
        );

        clearTimeout(thinkingWatchdog);

        // If a new memory fact was learned, persist and show toast
        if (response.newMemoryFact && response.newMemoryFact.trim().length > 3) {
          const added = memoryEngine.addMemory(response.newMemoryFact.trim(), 'interest');
          if (added) {
            setMemoryProfile(memoryEngine.getProfile());
            setMemoryToast(response.newMemoryFact.trim());
            setTimeout(() => setMemoryToast(null), 3500);
          }
        }
        memoryEngine.incrementConversation();
        setMemoryProfile(memoryEngine.getProfile());

        const waifuMsg: ChatMessage = {
          id: `waifu-${Date.now()}`,
          sender: 'waifu',
          text: response.reply,
          emotion: response.emotion,
          action: response.action,
          japanesePhrase: response.japanesePhrase,
          timestamp: Date.now(),
        };

        setChatHistory((prev) => [...prev, waifuMsg]);
        setCurrentEmotion(response.emotion);
        triggerVoiceFacialReaction(response.reply, 'companion', { silent: true, forcedEmotion: response.emotion });
        setAffectionScore((prev) => Math.min(100, prev + (response.affectionDelta || 2)));
        setIsThinking(false);
        isThinkingRef.current = false;

        // Speak aloud using preloaded audio if available (lock is kept until playback completes in onPlaybackDone)
        speakWaifuReply(
          response.reply,
          selectedCharacter,
          response.emotion,
          response.audioBase64,
          response.sampleRate,
          response.mimeType
        );
      } catch (err) {
        clearTimeout(thinkingWatchdog);
        console.error('Chat error:', err);
        setIsThinking(false);
        isThinkingRef.current = false;
        isProcessingMessageRef.current = false;
        const fallbackMsg: ChatMessage = {
          id: `waifu-${Date.now()}`,
          sender: 'waifu',
          text: "Ehehe~ I heard you loud and clear, Master! Let's keep talking!",
          emotion: 'happy',
          japanesePhrase: 'Daijoubu!',
          timestamp: Date.now(),
        };
        setChatHistory((prev) => [...prev, fallbackMsg]);
        speakWaifuReply(fallbackMsg.text, selectedCharacter, 'happy');
      }
    },
    [chatHistory, selectedCharacter, affectionScore, voiceSettings, speakWaifuReply, memoryProfile, isLiveVisionActive]
  );

  const handleSendMessageRef = useRef(handleSendMessage);
  useEffect(() => {
    handleSendMessageRef.current = handleSendMessage;
  }, [handleSendMessage]);

  // Gemini Live API Client (gemini-3.8-live) Connection Loop with Long-term Neural Memory
  useEffect(() => {
    if (isLiveVoiceCallActive) {
      setLiveCallNotice(null);
      if (recognitionRef.current) {
        try {
          recognitionRef.current.abort();
        } catch {}
      }
      audioEngine.stopPlayback();

      const activeChar = selectedCharacterRef.current;
      const activeVoice = voiceSettingsRef.current;

      // 1. Pre-Call Neural Memory Injection: compute compact recap, affection bond, and permanent facts
      const recentExchanges = chatHistoryRef.current
        .slice(-3)
        .map((m) => `${m.sender === 'user' ? 'User' : activeChar.name}: ${m.text}`)
        .join(' | ');

      const scoreNow = affectionScoreRef.current;
      const affectionBondName =
        scoreNow >= 100
          ? 'Eternal Bond (Lv 5)'
          : scoreNow >= 75
          ? 'Devoted Soulmate (Lv 4)'
          : scoreNow >= 50
          ? 'Sweetheart (Lv 3)'
          : scoreNow >= 25
          ? 'Close Friend (Lv 2)'
          : 'New Acquaintance (Lv 1)';

      const memoryContext = memoryEngine.generateMemoryPromptContext({
        affectionLevelName: affectionBondName,
        affectionScore: scoreNow,
        headPatCount: headPatCountRef.current,
        recentRecap: recentExchanges || undefined,
      });

      const currentProfile = memoryEngine.getProfile();
      const liveSystemInstruction = `You are ${activeChar.name}, a loving, expressive anime companion waifu with personality "${activeChar.personality}". Keep your spoken responses concise, conversational, lively, and warm (1 to 2 sentences max) so it sounds ultra-snappy. React naturally to romantic, embarrassing, teasing, or surprising moments (e.g., shyly stammering, blushing, pouting playfully, or gasping with excitement).
LANGUAGE RULE: Always listen to the user in English and ALWAYS speak strictly in clear, natural English (only occasional cute short anime words like "Senpai" or "Ehehe" inside English sentences are fine — never speak Spanish or other languages unless explicitly asked).
${memoryContext}
Address the user as "${currentProfile.userNickname || 'Senpai'}" and remember all their facts forever even across new calls!`.trim();

      // Track the full conversation dialogue during this live voice call for post-call memory consolidation
      const sessionCallTurns: Array<{ sender: 'user' | 'waifu'; text: string }> = [];
      let activeTurnSender: 'user' | 'waifu' | null = null;
      let activeTurnId: string | null = null;
      let activeTurnText = '';
      let currentTurnMatchedEmotion: EmotionType | null = null;
      let isEffectCancelled = false;

      const handleLiveFallbackOrError = (err: Error) => {
        if (isEffectCancelled) return;
        const msg = err?.message || 'Live call connection unavailable';
        const isMicDenied = /notallowed|permission|denied|notfound|requested device not found/i.test(msg);
        setIsLiveVoiceCallActive(false);
        setIsListening(false);
        setIsTalking(false);

        if (isMicDenied) {
          setIsContinuousListen(false);
          setLiveCallNotice('Microphone access unavailable — type a message or allow mic permissions.');
        } else {
          setIsContinuousListen(true);
          setLiveCallNotice('Live voice stream unavailable — switched to hands-free speech mode.');
        }
        window.setTimeout(() => {
          setLiveCallNotice((curr) => (curr ? null : curr));
        }, 4200);
      };

      const client = new GeminiLiveAudioClient({
        voiceName: activeVoice.geminiVoice || activeChar.voice.geminiVoice || 'Kore',
        systemInstruction: liveSystemInstruction,
        onViseme: (v, openness) => {
          setViseme(v);
          setVisemeOpenness(openness);
          setIsTalking(openness > 0.1);
        },
        onTranscription: async (t, isUser) => {
          const sender: 'user' | 'waifu' = isUser ? 'user' : 'waifu';
          if (activeTurnSender !== sender || !activeTurnId) {
            activeTurnSender = sender;
            activeTurnId = `${sender}-live-${Date.now()}`;
            activeTurnText = t;
            if (isUser) currentTurnMatchedEmotion = null;
          } else {
            const sep = activeTurnText.endsWith(' ') || t.startsWith(' ') || /^[,.\?!']/.test(t) ? '' : ' ';
            activeTurnText = `${activeTurnText}${sep}${t}`;
          }

          if (isUser) {
            setInterimTranscript(activeTurnText);
            const existingTurn = sessionCallTurns[sessionCallTurns.length - 1];
            if (existingTurn && existingTurn.sender === 'user') {
              existingTurn.text = activeTurnText;
            } else {
              sessionCallTurns.push({ sender: 'user', text: activeTurnText });
            }

            const turnMsgId = activeTurnId;
            const turnTextSnapshot = activeTurnText;
            setChatHistory((prev) => {
              const idx = prev.findIndex((m) => m.id === turnMsgId);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = { ...copy[idx], text: turnTextSnapshot };
                return copy;
              }
              return [...prev, { id: turnMsgId, sender: 'user', text: turnTextSnapshot, timestamp: Date.now() }];
            });

            const matchedUserEm = triggerVoiceFacialReaction(turnTextSnapshot, 'user', { silent: true });
            if (matchedUserEm) currentTurnMatchedEmotion = matchedUserEm;

            if (turnTextSnapshot.trim().length > 10) {
              extractMemoryFact(turnTextSnapshot).then((fact) => {
                if (fact) {
                  const added = memoryEngine.addMemory(fact, 'interest');
                  if (added) {
                    setMemoryProfile(memoryEngine.getProfile());
                    setMemoryToast(fact);
                    setTimeout(() => setMemoryToast(null), 3500);
                  }
                }
              });
            }
          } else {
            setInterimTranscript('');
            const existingTurn = sessionCallTurns[sessionCallTurns.length - 1];
            if (existingTurn && existingTurn.sender === 'waifu') {
              existingTurn.text = activeTurnText;
            } else {
              sessionCallTurns.push({ sender: 'waifu', text: activeTurnText });
              setAffectionScore((prev) => Math.min(100, prev + 1));
              memoryEngine.incrementConversation();
              setMemoryProfile(memoryEngine.getProfile());
            }

            const turnMsgId = activeTurnId;
            const turnTextSnapshot = activeTurnText;
            // Only switch emotion when companion words match a real expression cue (never overwrite user-triggered blush/embarrassed on opening filler words)
            const matchedCompanionEm = triggerVoiceFacialReaction(turnTextSnapshot, 'companion', { silent: true });
            if (matchedCompanionEm) currentTurnMatchedEmotion = matchedCompanionEm;
            const msgEmotion: EmotionType = currentTurnMatchedEmotion || 'happy';

            setChatHistory((prev) => {
              const idx = prev.findIndex((m) => m.id === turnMsgId);
              if (idx >= 0) {
                const copy = [...prev];
                copy[idx] = { ...copy[idx], text: turnTextSnapshot, emotion: msgEmotion };
                return copy;
              }
              return [
                ...prev,
                { id: turnMsgId, sender: 'waifu', text: turnTextSnapshot, timestamp: Date.now(), emotion: msgEmotion },
              ];
            });
          }
        },
        onTurnComplete: () => {
          activeTurnSender = null;
          activeTurnId = null;
          activeTurnText = '';
          currentTurnMatchedEmotion = null;
          setInterimTranscript('');
          setCurrentEmotion((prev) => (prev === 'wink' ? 'happy' : prev));
        },
        onInterrupted: () => {
          setIsTalking(false);
          setViseme('rest');
        },
        onConnected: () => {
          if (!isEffectCancelled) {
            setIsListening(true);
            setLiveCallNotice(null);
          }
        },
        onError: handleLiveFallbackOrError,
        onDisconnected: () => {
          setIsListening(false);
          setIsTalking(false);
        },
      });

      liveClientRef.current = client;
      client.connect().catch(handleLiveFallbackOrError);

      // 2. Post-Call Memory Consolidation (Executes when Live Voice Call concludes)
      return () => {
        isEffectCancelled = true;
        client.disconnect();
        liveClientRef.current = null;

        if (sessionCallTurns.length >= 2) {
          const profileSnapshot = memoryEngine.getProfile();
          const knownFacts = profileSnapshot.memories.map((m) => m.fact);
          consolidateCallMemory(sessionCallTurns, knownFacts, profileSnapshot.userNickname).then((result) => {
            let updated = false;
            if (result.newFacts && result.newFacts.length > 0) {
              const addedCount = memoryEngine.addMemoriesBatch(result.newFacts, 'interest');
              if (addedCount > 0) {
                updated = true;
                setMemoryToast(`Saved new memory: ${result.newFacts[0]}`);
                setTimeout(() => setMemoryToast(null), 4000);
              }
            }
            if (result.detectedNickname || result.detectedName) {
              memoryEngine.updateUserInfo(
                result.detectedName || profileSnapshot.userName,
                result.detectedNickname || profileSnapshot.userNickname,
                profileSnapshot.customNotes
              );
              updated = true;
            }
            if (updated) {
              setMemoryProfile(memoryEngine.getProfile());
            }
          });
        }
      };
    }
  }, [isLiveVoiceCallActive, selectedCharacter.id]);

  // Ultra-Fast Push-to-Talk Recording Handler (Mutual Exclusion between WebSpeech and MediaRecorder)
  const startPushToTalk = async () => {
    if (isLiveVoiceCallActive || isThinking || isCompanionSpeakingRef.current) return;

    audioEngine.playSoundEffect('ready');
    setIsListening(true);
    setInterimTranscript('');

    // 1. Primary: Use browser real-time SpeechRecognition for 0ms latency
    if (recognitionRef.current) {
      try {
        activePushModeRef.current = 'recognition';
        recognitionRef.current.start();
        return;
      } catch {
        // Recognition already active or unsupported, proceed to media recorder
      }
    }

    // 2. Fallback: MediaRecorder with gemini-3.5-transcribe transcription
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioChunksRef.current = [];
      const mediaRecorder = new MediaRecorder(stream);
      activePushModeRef.current = 'media_recorder';

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) {
          audioChunksRef.current.push(e.data);
        }
      };

      mediaRecorder.onstop = async () => {
        const audioBlob = new Blob(audioChunksRef.current, { type: 'audio/webm' });
        const reader = new FileReader();
        reader.onloadend = async () => {
          const base64Audio = reader.result as string;
          if (base64Audio) {
            setIsThinking(true);
            const transcript = await transcribeAudioRecording(base64Audio, 'audio/webm');
            if (transcript.trim()) {
              handleSendMessage(transcript.trim());
            }
            setIsThinking(false);
          }
        };
        reader.readAsDataURL(audioBlob);
        stream.getTracks().forEach((track) => track.stop());
      };

      mediaRecorderRef.current = mediaRecorder;
      mediaRecorder.start();
    } catch (e) {
      console.warn('Microphone access notice:', e);
      setIsListening(false);
      activePushModeRef.current = 'none';
    }
  };

  const stopPushToTalk = () => {
    setIsListening(false);
    if (activePushModeRef.current === 'recognition' && recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {}
    } else if (
      activePushModeRef.current === 'media_recorder' &&
      mediaRecorderRef.current &&
      mediaRecorderRef.current.state === 'recording'
    ) {
      try {
        mediaRecorderRef.current.stop();
        mediaRecorderRef.current = null;
      } catch {}
    }
    activePushModeRef.current = 'none';
  };

  // Initialize Web Speech Recognition as continuous fallback (strictly inactive during Live Voice Call & Companion speech)
  useEffect(() => {
    let isDestroyed = false;

    if (isLiveVoiceCallActive) {
      if (recognitionRef.current) {
        try {
          const old = recognitionRef.current;
          old.onstart = null;
          old.onresult = null;
          old.onerror = null;
          old.onend = null;
          old.abort();
        } catch {}
        recognitionRef.current = null;
      }
      return;
    }

    const SpeechRecognitionClass = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRecognitionClass) return;

    const recognition = new SpeechRecognitionClass();
    recognition.continuous = isContinuousListen;
    recognition.interimResults = true;
    recognition.lang = 'en-US';

    recognition.onstart = () => {
      if (isDestroyed) return;
      setIsListening(true);
    };

    recognition.onresult = (event: SpeechRecognitionEvent) => {
      if (isDestroyed) return;
      // Acoustic Echo & Dual-Voice Protection: ignore if companion is speaking, processing, or spoke within last 1400ms
      if (
        isLiveVoiceCallActiveRef.current ||
        isThinkingRef.current ||
        isTalkingRef.current ||
        isCompanionSpeakingRef.current ||
        isProcessingMessageRef.current ||
        Date.now() - lastCompanionSpeechEndTimeRef.current < 1400
      ) {
        return;
      }

      let finalTranscript = '';
      let interim = '';

      for (let i = event.resultIndex; i < event.results.length; ++i) {
        if (event.results[i].isFinal) {
          finalTranscript += event.results[i][0].transcript;
        } else {
          interim += event.results[i][0].transcript;
        }
      }

      const trimmedFinal = finalTranscript.trim();
      if (trimmedFinal) {
        const now = Date.now();
        const lowerFinal = trimmedFinal.toLowerCase();

        // 1. Prevent duplicate dispatch within 2.5 seconds for the same phrase
        if (
          lastProcessedSpeechRef.current.text.toLowerCase() === lowerFinal &&
          now - lastProcessedSpeechRef.current.time < 2500
        ) {
          return;
        }

        // 2. Acoustic Speaker Echo Suppression: discard if this transcript matches recent companion speech
        const cleanWords = lowerFinal.replace(/[^a-z0-9\s]/g, '').split(/\s+/).filter((w) => w.length > 2);
        if (cleanWords.length > 0) {
          const isEcho = recentSpokenWaifuTextsRef.current.some((spoken) => {
            const cleanSpoken = spoken.replace(/[^a-z0-9\s]/g, '');
            if (cleanSpoken.includes(lowerFinal) || lowerFinal.includes(cleanSpoken)) return true;
            const matchCount = cleanWords.filter((w) => cleanSpoken.includes(w)).length;
            return matchCount / cleanWords.length >= 0.55;
          });

          if (isEcho) {
            console.log('[Audio Guard] Dropped acoustic speaker echo:', trimmedFinal);
            return;
          }
        }

        lastProcessedSpeechRef.current = { text: trimmedFinal, time: now };

        // Instant auto-reaction trigger as soon as user finishes speaking
        triggerVoiceFacialReaction(trimmedFinal, 'user', { silent: true });

        // Abort recognition immediately so no microphone audio leaks while model is thinking/speaking
        try {
          recognition.abort();
        } catch {}
        setIsListening(false);

        handleSendMessageRef.current(trimmedFinal);
        setInterimTranscript('');
      } else {
        setInterimTranscript(interim);
        if (interim && interim.trim().length > 2) {
          triggerVoiceFacialReaction(interim.trim(), 'user', { silent: true });
        }
      }
    };

    recognition.onerror = (e) => {
      if (isDestroyed) return;
      console.warn('Speech recognition status:', e.error);
      setIsListening(false);
      setInterimTranscript('');
    };

    recognition.onend = () => {
      if (isDestroyed || recognitionRef.current !== recognition) return;
      if (
        isContinuousListenRef.current &&
        !isLiveVoiceCallActiveRef.current &&
        !isTalkingRef.current &&
        !isThinkingRef.current &&
        !isCompanionSpeakingRef.current &&
        !isProcessingMessageRef.current &&
        Date.now() - lastCompanionSpeechEndTimeRef.current >= 1400
      ) {
        try {
          recognition.start();
        } catch {
          // ignore
        }
      } else {
        setIsListening(false);
      }
    };

    recognitionRef.current = recognition;

    if (isContinuousListen && !isLiveVoiceCallActive && !isCompanionSpeakingRef.current && !isThinkingRef.current) {
      try {
        recognition.start();
      } catch {}
    }

    return () => {
      isDestroyed = true;
      try {
        recognition.onstart = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.abort();
      } catch {}
      if (recognitionRef.current === recognition) {
        recognitionRef.current = null;
      }
    };
  }, [isContinuousListen, isLiveVoiceCallActive]);

  const toggleContinuousListen = () => {
    setIsContinuousListen((prev) => {
      const next = !prev;
      audioEngine.stopPlayback();
      if (next) {
        setIsLiveVoiceCallActive(false);
        audioEngine.playSoundEffect('ready');
      } else {
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch {}
        }
      }
      return next;
    });
  };

  const toggleLiveVoiceCall = () => {
    setIsLiveVoiceCallActive((prev) => {
      const next = !prev;
      audioEngine.stopPlayback();
      if (next) {
        setIsContinuousListen(false);
        if (recognitionRef.current) {
          try {
            recognitionRef.current.abort();
          } catch {}
        }
        audioEngine.playSoundEffect('ready');
      }
      return next;
    });
  };

  // Touch Interactions (stable useCallback + short debounce prevents rapid SFX/TTS collisions)
  const handleHeadPat = useCallback(() => {
    const now = Date.now();
    if (now - lastPatTimeRef.current < 220) return;
    lastPatTimeRef.current = now;

    setHeadPatCount((prev) => prev + 1);
    setAffectionScore((prev) => Math.min(100, prev + 1));
    audioEngine.playSoundEffect('headpat');
    setCurrentEmotion('love');
    if (Math.random() < 0.3) {
      const cuteReplies = [
        'Your hand feels so warm!',
        'M-More head-pats please! Purr~',
        'Kyaa! You know exactly how to make me happy!',
      ];
      const reply = cuteReplies[Math.floor(Math.random() * cuteReplies.length)];
      setChatHistory((prev) => [
        ...prev,
        {
          id: `pat-${Date.now()}`,
          sender: 'waifu',
          text: reply,
          japanesePhrase: 'Ehehe~',
          emotion: 'love',
          action: 'leans into your hand happily',
          timestamp: Date.now(),
        },
      ]);
      speakWaifuReply(reply, selectedCharacterRef.current, 'love');
    }
  }, [speakWaifuReply]);

  const handleCheekPoke = useCallback(() => {
    const now = Date.now();
    if (now - lastPokeTimeRef.current < 220) return;
    lastPokeTimeRef.current = now;

    setAffectionScore((prev) => Math.min(100, prev + 1));
    audioEngine.playSoundEffect('poke');
    setCurrentEmotion('pout');
    if (Math.random() < 0.4) {
      const pouts = [
        "Mou~! Don't poke my cheek! It's not squishy!",
        'Hmph! Baka! You did that on purpose, didn\'t you? >///<',
      ];
      const reply = pouts[Math.floor(Math.random() * pouts.length)];
      setChatHistory((prev) => [
        ...prev,
        {
          id: `poke-${Date.now()}`,
          sender: 'waifu',
          text: reply,
          japanesePhrase: 'Baka!',
          emotion: 'pout',
          action: 'puffs out cheeks adorably',
          timestamp: Date.now(),
        },
      ]);
      speakWaifuReply(reply, selectedCharacterRef.current, 'pout');
    }
  }, [speakWaifuReply]);

  // Vision & Screen Analysis
  const handleAnalyzeVisionFrame = useCallback(
    async (
      base64Image: string,
      source: 'screen' | 'camera' = 'camera',
      userPrompt?: string,
      options?: { fastMode?: boolean; skipTts?: boolean }
    ) => {
      setIsThinking(true);
      try {
        const activeChar = selectedCharacterRef.current;
        const activeVoice = voiceSettingsRef.current;
        const visionResult = await analyzeCameraSnapshot(
          base64Image,
          activeChar,
          activeVoice.geminiVoice,
          source,
          userPrompt,
          options
        );
        const waifuMsg: ChatMessage = {
          id: `vision-${Date.now()}`,
          sender: 'waifu',
          text: visionResult.reply,
          emotion: visionResult.emotion,
          action: visionResult.action,
          japanesePhrase: visionResult.japanesePhrase,
          timestamp: Date.now(),
        };
        setChatHistory((prev) => [...prev, waifuMsg]);
        setCurrentEmotion(visionResult.emotion);
        setAffectionScore((prev) => Math.min(100, prev + visionResult.affectionDelta));
        setIsThinking(false);
        speakWaifuReply(
          visionResult.reply,
          activeChar,
          visionResult.emotion,
          visionResult.audioBase64,
          visionResult.sampleRate,
          visionResult.mimeType
        );
      } catch (err) {
        console.error('Vision analysis error:', err);
        setIsThinking(false);
      }
    },
    [speakWaifuReply]
  );

  const handleAskKiraAboutScreen = useCallback(
    async (userPrompt: string = 'Look at my screen! What do you think?', screenBase64?: string) => {
      const frame = screenBase64 || latestVisionFrameRef.current;
      if (frame) {
        await handleAnalyzeVisionFrame(frame, 'screen', userPrompt);
      } else {
        handleSendMessageRef.current(userPrompt);
      }
    },
    [handleAnalyzeVisionFrame]
  );

  const showOsCaption = useCallback(
    (text: string, tone: OSComicCaption['tone'] = 'happy', x = 0.5, y = 0.34, durationMs = 2800) => {
      if (osCaptionTimerRef.current) window.clearTimeout(osCaptionTimerRef.current);
      setOsExternalCaption({ id: Date.now(), text, tone, x, y });
      osCaptionTimerRef.current = window.setTimeout(() => {
        setOsExternalCaption(null);
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (osCaptionTimerRef.current) window.clearTimeout(osCaptionTimerRef.current);
    };
  }, []);

  const handleToggleStageMode = useCallback((mode: OSStageMode) => {
    setStageMode(mode);
    if (mode === 'os') {
      setIsOsChatOpen(false);
    }
    try {
      localStorage.setItem('KIRA_STAGE_MODE', mode);
    } catch {}
  }, []);

  const handleOsEmotionReaction = useCallback(
    (emotion: EmotionType, vrmAction?: string) => {
      setCurrentEmotion(emotion);
      if (vrmAction) {
        setExternalVrmAction({
          type: vrmAction as FacialActionType,
          id: Date.now(),
          silent: true,
        });
      }
    },
    []
  );

  const handleOsQuickSpeak = useCallback(
    (text: string, emotion: EmotionType) => {
      setCurrentEmotion(emotion);
      if (isTalkingRef.current || isThinkingRef.current) return;
      speakWaifuReply(text, selectedCharacterRef.current, emotion);
    },
    [speakWaifuReply]
  );

  const handleReactToAnimeFrame = useCallback(
    async (base64Jpeg: string, promptHint: string) => {
      showOsCaption('Whoa, look!', 'happy', 0.5, 0.36, 2200);
      await handleAnalyzeVisionFrame(base64Jpeg, 'screen', promptHint);
    },
    [handleAnalyzeVisionFrame, showOsCaption]
  );

  // Take Snapshot / Polaroid
  const handleTakeSnapshot = () => {
    const canvas =
      (document.getElementById('vrm-canvas') as HTMLCanvasElement) ||
      (document.getElementById('anime-live-canvas') as HTMLCanvasElement);
    if (!canvas) return;
    audioEngine.playSoundEffect('camera');
    const dataUrl = canvas.toDataURL('image/png');
    setSnapshotUrl(dataUrl);
    setSessionSnapshots((prev) => [dataUrl, ...prev].slice(0, 12));
  };

  useEffect(() => {
    if (!isNativeOverlay) return;
    document.documentElement.classList.add('android-overlay-transparent');

    const unlockOnce = () => {
      try {
        audioEngine.setAcousticProfile(selectedCharacterRef.current.voice.acousticTone);
      } catch {}
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });

    window.onAndroidScreenCapture = (base64Jpeg: string) => {
      if (!base64Jpeg) return;
      setCurrentEmotion('thinking');
      showOsCaption('Looking...', 'curious', 0.5, 0.72, 1600);
      handleAnalyzeVisionFrame(
        base64Jpeg,
        'screen',
        'React playfully in 1 short sentence to what is on my phone screen right now.',
        { fastMode: true, skipTts: false }
      );
    };

    window.onAndroidSpeechTranscript = (text: string) => {
      const cleaned = (text || '').trim();
      if (!cleaned) return;
      showOsCaption('Heard you', 'curious', 0.5, 0.72, 1300);
      handleSendMessageRef.current(cleaned);
    };

    window.onAndroidTtsDone = () => {
      if (androidTtsDoneCallbackRef.current) {
        const done = androidTtsDoneCallbackRef.current;
        androidTtsDoneCallbackRef.current = null;
        done();
      }
    };

    window.kiraOverlayCommand = (action: string, value?: string) => {
      unlockOnce();
      switch (action) {
        case 'testVoice': {
          const line = `Hey! I'm right here on your screen. Tap See so I can look at what you're doing!`;
          setCurrentEmotion('happy');
          showOsCaption('I hear you!', 'happy', 0.5, 0.72, 2400);
          speakWaifuReply(line, selectedCharacterRef.current, 'happy');
          break;
        }
        case 'toggleListen':
          toggleContinuousListen();
          break;
        case 'toggleChat':
          setIsOverlayChatOpen(value ? value === '1' : (prev) => !prev);
          break;
        case 'setVrmUrl': {
          const nextUrl = (value || '').trim();
          if (nextUrl) {
            if (activeBlobVrmUrlRef.current) {
              URL.revokeObjectURL(activeBlobVrmUrlRef.current);
              activeBlobVrmUrlRef.current = null;
            }
            setCustomVrmName(nextUrl.includes('custom.vrm') ? 'Custom .VRM' : null);
            setCustomVrmUrl(nextUrl);
          }
          break;
        }
        case 'setMuted': {
          const muted = value === '1';
          setIsMuted(muted);
          audioEngine.setMuted(muted);
          if (muted) window.KiraAndroid?.stopSpeaking?.();
          break;
        }
        case 'setWalkDir': {
          const parsed = Number(value);
          if (parsed > 0) {
            setOverlayPose('none');
            setOverlayWalkDir(1);
          } else if (parsed < 0) {
            setOverlayPose('none');
            setOverlayWalkDir(-1);
          } else {
            setOverlayWalkDir(0);
          }
          break;
        }
        case 'randomAction': {
          const act = value || 'happy';
          if (act === 'sit') {
            setOverlayPose('sit');
            setCurrentEmotion('happy');
            showOsCaption('Comfy~', 'happy', 0.5, 0.72, 1900);
          } else if (act === 'stretch') {
            setOverlayPose('stretch');
            setCurrentEmotion('happy');
            showOsCaption('Mmh~!', 'happy', 0.5, 0.72, 1800);
          } else if (act === 'bounce') {
            setOverlayPose('bounce');
            setCurrentEmotion('excited');
            showOsCaption('Yay~!', 'happy', 0.5, 0.72, 1800);
          } else if (act === 'sleepy') {
            setOverlayPose('sleepy');
            setCurrentEmotion('shy');
            showOsCaption('Sleepy...', 'curious', 0.5, 0.72, 2400);
          } else if (act === 'shy_hand') {
            setOverlayPose('shy_hand');
            setCurrentEmotion('shy');
            showOsCaption('Oh...', 'curious', 0.5, 0.72, 2000);
          } else if (act === 'hair_touch') {
            setOverlayPose('hair_touch');
            setCurrentEmotion('shy');
          } else if (act === 'curious_lean') {
            setOverlayPose('curious_lean');
            setCurrentEmotion('thinking');
          } else if (act === 'curtsy') {
            setOverlayPose('curtsy');
            setCurrentEmotion('shy');
          } else {
            setOverlayPose('none');
            if (act === 'wave') {
              setCurrentEmotion('happy');
              setExternalVrmAction({ type: 'wave', id: Date.now(), silent: true });
              showOsCaption('Hey~!', 'happy', 0.5, 0.72, 1800);
            } else if (act === 'shy') {
              setCurrentEmotion('shy');
              setExternalVrmAction({ type: 'shy', id: Date.now(), silent: true });
            } else if (act === 'wink') {
              setCurrentEmotion('wink');
              setExternalVrmAction({ type: 'wink', id: Date.now(), silent: true });
            } else if (act === 'pout') {
              setCurrentEmotion('pout');
              setExternalVrmAction({ type: 'angry', id: Date.now(), silent: true });
              showOsCaption('Hmmph!', 'tease', 0.5, 0.72, 1800);
            } else if (act === 'look') {
              setCurrentEmotion('thinking');
              showOsCaption('Ooh?', 'curious', 0.5, 0.72, 1600);
            } else if (act === 'peek') {
              setCurrentEmotion('surprised');
              setExternalVrmAction({ type: 'wave', id: Date.now(), silent: true });
              showOsCaption('Boo!', 'alert', 0.5, 0.72, 1700);
            } else if (act === 'love') {
              setCurrentEmotion('love');
              setExternalVrmAction({ type: 'love', id: Date.now(), silent: true });
            } else {
              setCurrentEmotion('happy');
            }
          }
          break;
        }
        default:
          break;
      }
    };

    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      document.documentElement.classList.remove('android-overlay-transparent');
      delete window.onAndroidScreenCapture;
      delete window.onAndroidSpeechTranscript;
      delete window.onAndroidTtsDone;
      delete window.kiraOverlayCommand;
    };
  }, [isNativeOverlay, handleAnalyzeVisionFrame, showOsCaption, speakWaifuReply, toggleContinuousListen]);

  const lastMessage = chatHistory[chatHistory.length - 1] || null;
  const isOsMode = !isNativeOverlay && stageMode === 'os';
  const isLightStudio = isNativeOverlay || isOsMode || !!selectedBackground.isLight;
  const isDotMatrix = !isNativeOverlay && !isOsMode && selectedBackground.pattern === 'dot-matrix';

  return (
    <div
      id="live-waifu-app"
      className={`relative w-full h-[100dvh] min-h-0 overflow-hidden select-none font-sans ${
        isNativeOverlay
          ? 'bg-transparent text-slate-800'
          : isDotMatrix
          ? 'studio-dot-grid text-slate-800'
          : `bg-gradient-to-br ${selectedBackground.bgGradient} ${isLightStudio ? 'text-slate-800' : 'text-[#e5e5e5]'}`
      }`}
    >
      {/* Studio Background Layers (hidden in Living OS mode so ice-blue wallpaper shines) */}
      {!isOsMode && selectedBackground.imageUrl ? (
        <div className="absolute inset-0 z-0 overflow-hidden pointer-events-none">
          <img
            src={selectedBackground.imageUrl}
            alt={selectedBackground.name}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover object-center scale-[1.03] transition-all duration-1000 ease-out filter brightness-[0.82] contrast-[1.06] saturate-[1.08]"
          />
          {/* Subtle Ambient Vignette & Room Depth Lighting */}
          <div className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/25 to-black/60" />
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,transparent_30%,rgba(0,0,0,0.65)_100%)]" />
        </div>
      ) : null}

      {/* Cyber Grid, Scanlines & Neon Glows (Dark/Cyber modes only — kept clean in Light Studio & OS modes) */}
      {!isLightStudio && !isOsMode && (
        <>
          <div className={`absolute inset-0 pointer-events-none cyber-grid-bg ${selectedBackground.imageUrl ? 'opacity-10' : 'opacity-30'} z-0`} />
          <div className={`absolute inset-0 pointer-events-none holo-scanlines ${selectedBackground.imageUrl ? 'opacity-10' : 'opacity-25'} z-10`} />
          <div className="absolute top-1/4 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-cyan-600/10 rounded-full blur-3xl pointer-events-none z-0" />
          <div className="absolute bottom-1/4 left-1/2 -translate-x-1/2 w-[500px] h-[300px] bg-pink-600/10 rounded-full blur-3xl pointer-events-none z-0" />
        </>
      )}

      {/* Dynamic Ambient Particle Overlay (Studio mode only) */}
      {!isOsMode && selectedBackground.ambientParticles !== 'none' && (
        <div className="absolute inset-0 pointer-events-none z-10 overflow-hidden">
          {selectedBackground.ambientParticles === 'sakura' && (
            <div className="w-full h-full opacity-25 bg-[radial-gradient(#ec4899_1.5px,transparent_1.5px)] [background-size:28px_28px] animate-pulse" />
          )}
          {selectedBackground.ambientParticles === 'sparkles' && (
            <div className="w-full h-full opacity-25 bg-[radial-gradient(#38bdf8_1px,transparent_1px)] [background-size:36px_36px]" />
          )}
          {selectedBackground.ambientParticles === 'hearts' && (
            <div className="w-full h-full opacity-20 bg-[radial-gradient(#f43f5e_1.5px,transparent_1.5px)] [background-size:32px_32px] animate-pulse" />
          )}
        </div>
      )}

      {/* Living Mobile OS Screen Stage (Default) */}
      {isOsMode && (
        <LivingOSStage
          characterName={selectedCharacter.name}
          onPoseChange={setOsStagePose}
          onEmotionReaction={handleOsEmotionReaction}
          onQuickSpeak={handleOsQuickSpeak}
          onOpenVision={() => setIsVisionOpen(true)}
          onOpenMusic={() => setIsMusicPlayerOpen(true)}
          onOpenMenu={() => setIsMenuDrawerOpen(true)}
          onSwitchToStudio={() => handleToggleStageMode('studio')}
          onToggleChat={() => setIsOsChatOpen((prev) => !prev)}
          isChatOpen={isOsChatOpen}
          onTakeSnapshot={handleTakeSnapshot}
          sessionSnapshots={sessionSnapshots}
          onReactToAnimeFrame={handleReactToAnimeFrame}
          isAnimeReacting={isThinking}
          externalCaption={osExternalCaption}
        />
      )}

      {/* Minimal Live Call badge in OS mode only when call is active */}
      {isOsMode && isLiveVoiceCallActive && (
        <button
          type="button"
          onClick={toggleLiveVoiceCall}
          className="fixed top-[max(56px,calc(env(safe-area-inset-top)+48px))] right-2.5 z-40 h-11 px-3 rounded-2xl bg-rose-600 text-white text-[12px] font-bold shadow-lg flex items-center gap-1.5"
        >
          <PhoneOff className="w-3.5 h-3.5" />
          <span>{`${Math.floor(liveCallDuration / 60)}:${String(liveCallDuration % 60).padStart(2, '0')}`}</span>
        </button>
      )}

      {/* Floating comic caption in native Android overlay mode */}
      {isNativeOverlay && osExternalCaption && !overlaySubtitle && (
        <div
          key={osExternalCaption.id}
          className="fixed z-40 pointer-events-none animate-os-caption comic-reaction-text comic-reaction-alert text-[clamp(1.15rem,7.5vw,1.65rem)] leading-none text-center whitespace-nowrap"
          style={{ left: '50%', top: '72%' }}
        >
          {osExternalCaption.text}
        </div>
      )}

      {/* Compact translucent speech bubble when Kira speaks in native Android overlay */}
      {isNativeOverlay && overlaySubtitle && (
        <div
          className="fixed z-40 inset-x-2 pointer-events-none rounded-2xl border border-slate-300/90 px-3 py-1.5 shadow-lg text-[11.5px] leading-snug font-semibold text-slate-900 text-center"
          style={{
            bottom: isOverlayChatOpen ? '52px' : '8px',
            backgroundColor: 'rgba(255, 255, 255, 0.94)',
          }}
        >
          {overlaySubtitle}
        </div>
      )}

      {/* Mini Chat Input Bar in native Android overlay (opened via folding 'Chat' tab) */}
      {isNativeOverlay && isOverlayChatOpen && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const trimmed = overlayChatText.trim();
            if (!trimmed || isThinking) return;
            setOverlayChatText('');
            handleSendMessage(trimmed);
          }}
          className="fixed z-50 bottom-1.5 inset-x-1.5 flex items-center gap-1 rounded-2xl border border-slate-300 px-1.5 py-1 shadow-xl"
          style={{ backgroundColor: 'rgba(255, 255, 255, 0.97)' }}
        >
          <input
            type="text"
            value={overlayChatText}
            onChange={(e) => setOverlayChatText(e.target.value)}
            placeholder={`Talk to ${selectedCharacter.name}...`}
            className="flex-1 min-w-0 h-8 px-2 text-[12px] text-slate-900 bg-transparent focus:outline-none"
          />
          <button
            type="submit"
            disabled={isThinking || !overlayChatText.trim()}
            className="h-8 px-2.5 rounded-xl bg-sky-600 text-white text-[11px] font-bold disabled:opacity-50 shrink-0"
          >
            Send
          </button>
        </form>
      )}

      {/* Header Bar (Studio mode only) */}
      {!isOsMode && !isNativeOverlay && (
        <CompanionHeader
          selectedCharacter={selectedCharacter}
          allCharacters={CHARACTER_PRESETS}
          onSelectCharacter={handleSelectCharacter}
          affectionLevel={affectionLevel}
          affectionScore={affectionScore}
          onOpenAffection={() => setIsAffectionOpen(true)}
          onOpenMemoryCore={() => setIsMemoryCoreOpen(true)}
          isLiveVoiceCallActive={isLiveVoiceCallActive}
          liveCallDuration={liveCallDuration}
          onToggleLiveVoiceCall={toggleLiveVoiceCall}
          isLiveVisionActive={isLiveVisionActive}
          onToggleLiveVision={() => setIsLiveVisionActive((prev) => !prev)}
          renderEngine={renderEngine}
          onToggleRenderEngine={setRenderEngine}
          isPlainMode={isPlainMode}
          onTogglePlainMode={() => setIsPlainMode((prev) => !prev)}
          onOpenMenu={() => setIsMenuDrawerOpen(true)}
          isMenuOpen={isMenuDrawerOpen}
          isTalking={isTalking}
          isListening={isListening}
          isThinking={isThinking}
          isPlayingMusic={isPlayingMusic}
          currentTrackTitle={currentTrack.title}
          isLightStudio={isLightStudio}
        />
      )}

      {/* Main Character Stage Viewport (In OS mode, floats transparently IN FRONT of windows with click-through except on her body) */}
      <main
        className={
          isNativeOverlay
            ? 'fixed inset-0 z-20 overflow-hidden bg-transparent'
            : isOsMode
            ? 'fixed inset-0 z-20 pointer-events-none overflow-hidden'
            : `relative w-full h-full flex items-center justify-center ${
                isPlainMode
                  ? 'p-0'
                  : isLightStudio
                  ? 'pt-[max(0.5rem,env(safe-area-inset-top))] pb-[calc(3.75rem+env(safe-area-inset-bottom))] sm:pt-6 sm:pb-16 px-1 sm:px-4 lg:px-8'
                  : 'pt-[calc(3.5rem+env(safe-area-inset-top))] pb-[calc(4.75rem+env(safe-area-inset-bottom))] sm:pt-16 sm:pb-24 px-1 sm:px-4 lg:px-8'
              } overflow-hidden`
        }
      >
        <div className="relative w-full h-full flex items-center justify-center">
          {renderEngine === '3d-vrm' ? (
            <VRMCharacterCanvas
              character={selectedCharacter}
              customization={customization}
              emotion={currentEmotion}
              viseme={viseme}
              visemeOpenness={visemeOpenness}
              isTalking={isTalking}
              isListening={isListening}
              isThinking={isThinking}
              isPlayingMusic={isPlayingMusic}
              isDancing={isDancing}
              showFloorProjector={!isLightStudio && !isOsMode && !isNativeOverlay}
              isLightStudio={isLightStudio}
              osStageMode={isOsMode}
              osStagePose={isOsMode ? osStagePose : null}
              overlayWalkDir={isNativeOverlay ? overlayWalkDir : 0}
              overlayPose={isNativeOverlay ? overlayPose : 'none'}
              externalAction={externalVrmAction}
              externalCameraResetId={externalCameraResetId}
              externalCameraFraming={cameraFraming}
              customVrmUrl={customVrmUrl}
              activeStance={activeStance}
              onSelectStance={setActiveStance}
              onHeadPat={handleHeadPat}
              onCheekPoke={handleCheekPoke}
              onUploadVrmFile={handleUploadCustomVrm}
            />
          ) : (
            <AnimeCharacterCanvas
              character={selectedCharacter}
              customization={customization}
              emotion={currentEmotion}
              viseme={viseme}
              visemeOpenness={visemeOpenness}
              isTalking={isTalking}
              isListening={isListening}
              isThinking={isThinking}
              isPlayingMusic={isPlayingMusic}
              isDancing={isDancing}
              showFloorProjector={!isLightStudio && !isOsMode}
              isLightStudio={isLightStudio}
              onHeadPat={handleHeadPat}
              onCheekPoke={handleCheekPoke}
            />
          )}
        </div>
      </main>

      {/* Live Conversation Subtitle & HUD (Hidden in native overlay mode) */}
      {!isNativeOverlay && !isPlainMode && (!isOsMode || isOsChatOpen || isLiveVoiceCallActive) && (
        <ChatHUD
          lastMessage={lastMessage}
          chatHistory={chatHistory}
          isTalking={isTalking}
          isListening={isListening}
          isThinking={isThinking}
          interimTranscript={interimTranscript}
          onTopicClick={handleSendMessage}
          starterMessages={selectedCharacter.starterMessages}
          isPlayingMusic={isPlayingMusic}
          currentTrackTitle={currentTrack.title}
          onOpenMusicPlayer={() => setIsMusicPlayerOpen(true)}
          isLiveVoiceCallActive={isLiveVoiceCallActive}
          liveCallDuration={liveCallDuration}
          onToggleLiveVoiceCall={toggleLiveVoiceCall}
          onOpenVoiceSettings={() => setIsVoiceSettingsOpen(true)}
          activeVoiceName={voiceSettings.geminiVoice}
          isLightStudio={isLightStudio}
        />
      )}

      {/* Close OS Chat button when expanded in OS mode */}
      {isOsMode && isOsChatOpen && (
        <button
          type="button"
          onClick={() => setIsOsChatOpen(false)}
          aria-label="Hide chat bar"
          className="fixed right-3 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-50 w-10 h-10 rounded-full bg-white border border-slate-300 text-slate-700 shadow-lg flex items-center justify-center hover:bg-slate-100"
        >
          <X className="w-4 h-4" />
        </button>
      )}

      {/* Bottom Chat & Status Bar (Hidden in native overlay mode) */}
      {!isNativeOverlay && !isPlainMode && (!isOsMode || isOsChatOpen) && (
        <CompanionChatBar
          selectedCharacter={selectedCharacter}
          isListening={isListening}
          isContinuousListen={isContinuousListen}
          onToggleContinuousListen={toggleContinuousListen}
          onStartPushToTalk={startPushToTalk}
          onStopPushToTalk={stopPushToTalk}
          onSendMessage={handleSendMessage}
          isThinking={isThinking}
          isTalking={isTalking}
          currentEmotion={currentEmotion}
          onOpenVision={() => setIsVisionOpen(true)}
          onOpenWardrobe={() => setIsWardrobeOpen(true)}
          onOpenMusic={() => setIsMusicPlayerOpen(true)}
          onOpenVoiceSettings={() => setIsVoiceSettingsOpen(true)}
          onOpenAffection={() => setIsAffectionOpen(true)}
          onTakeSnapshot={handleTakeSnapshot}
          isMuted={isMuted}
          onToggleMute={() => {
            setIsMuted((prev) => {
              const next = !prev;
              audioEngine.setMuted(next);
              return next;
            });
          }}
          isDancing={isDancing}
          onToggleDance={() => setIsDancing((prev) => !prev)}
          onTriggerEmotion={(emo) => setCurrentEmotion(emo)}
          isLightStudio={isLightStudio}
          onTriggerQuickAction={(type) => {
            const actionEmotionMap: Partial<Record<FacialActionType, EmotionType>> = {
              wave: 'happy',
              pat: 'love',
              shy: 'shy',
              embarrassed: 'embarrassed',
              love: 'love',
              wink: 'wink',
              angry: 'pout',
              surprised: 'surprised',
              excited: 'excited',
              crying: 'crying',
            };
            const mapped = actionEmotionMap[type];
            if (mapped) {
              setCurrentEmotion(mapped);
            }
            setExternalVrmAction({ type, id: Date.now() });
          }}
          onSelectVrmPreset={handleSelectVrmPreset}
          onResetCamera={() => {
            setCameraFraming('full');
            setExternalCameraResetId((prev) => prev + 1);
          }}
          cameraFraming={cameraFraming}
          onToggleCameraFraming={() =>
            setCameraFraming((prev) => (prev === 'full' ? 'portrait' : 'full'))
          }
          isLiveVoiceCallActive={isLiveVoiceCallActive}
          onToggleLiveVoiceCall={toggleLiveVoiceCall}
          renderEngine={renderEngine}
          onToggleRenderEngine={setRenderEngine}
        />
      )}

      {/* Side Settings & Feature Drawer */}
      <CompanionMenuDrawer
        isOpen={isMenuDrawerOpen}
        onClose={() => setIsMenuDrawerOpen(false)}
        selectedCharacter={selectedCharacter}
        allCharacters={CHARACTER_PRESETS}
        onSelectCharacter={handleSelectCharacter}
        renderEngine={renderEngine}
        onToggleRenderEngine={setRenderEngine}
        stageMode={stageMode}
        onToggleStageMode={handleToggleStageMode}
        activeStance={activeStance}
        onSelectStance={setActiveStance}
        onCustomVRMUpload={handleUploadCustomVrm}
        onResetCustomVRM={handleResetCustomVrm}
        onSelectVrmPreset={handleSelectVrmPreset}
        activeVrmUrl={customVrmUrl}
        customVrmName={customVrmName}
        isCustomVRM={isCustomVrmActive}
        onResetCamera={() => {
          setCameraFraming('full');
          setExternalCameraResetId((prev) => prev + 1);
        }}
        onOpenWardrobe={() => setIsWardrobeOpen(true)}
        onOpenVoiceSettings={() => setIsVoiceSettingsOpen(true)}
        onOpenAffection={() => setIsAffectionOpen(true)}
        onOpenMemoryCore={() => setIsMemoryCoreOpen(true)}
        onOpenVision={() => setIsVisionOpen(true)}
        onOpenMusic={() => setIsMusicPlayerOpen(true)}
        isPlainMode={isPlainMode}
        onTogglePlainMode={() => setIsPlainMode((prev) => !prev)}
        isLiveVoiceCallActive={isLiveVoiceCallActive}
        onToggleLiveVoiceCall={toggleLiveVoiceCall}
      />

      {/* Floating Synapse Memory Toast */}
      {memoryToast && (
        <div
          className={`fixed top-[calc(3.75rem+env(safe-area-inset-top))] sm:top-16 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-1.5rem)] sm:max-w-md px-3.5 py-2 rounded-2xl shadow-xl backdrop-blur-md flex items-center gap-2 text-xs animate-bounce border ${
            isLightStudio
              ? 'bg-white/95 border-slate-200 text-slate-700'
              : 'bg-cyan-950/90 border-cyan-400/50 font-mono text-cyan-200'
          }`}
        >
          <Brain className={`w-4 h-4 shrink-0 animate-pulse ${isLightStudio ? 'text-slate-700' : 'text-cyan-400'}`} />
          <span className="truncate">
            {selectedCharacter.name} remembered:{' '}
            <strong className={isLightStudio ? 'text-slate-900' : 'text-white'}>"{memoryToast}"</strong>
          </span>
        </div>
      )}

      {/* Live Voice Call Status / Fallback Notice */}
      {liveCallNotice && (
        <div
          className={`fixed top-[calc(3.75rem+env(safe-area-inset-top))] sm:top-16 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-1.5rem)] sm:max-w-md px-3.5 py-2 rounded-2xl shadow-xl backdrop-blur-md flex items-center gap-2 text-xs border ${
            isLightStudio
              ? 'bg-white/95 border-amber-200 text-slate-700'
              : 'bg-slate-950/90 border-amber-400/40 font-mono text-amber-200'
          }`}
        >
          <Phone className={`w-3.5 h-3.5 shrink-0 ${isLightStudio ? 'text-amber-600' : 'text-amber-400'}`} />
          <span>{liveCallNotice}</span>
        </div>
      )}

      {/* Modals */}
      <VoiceSettingsModal
        isOpen={isVoiceSettingsOpen}
        onClose={() => setIsVoiceSettingsOpen(false)}
        selectedCharacter={selectedCharacter}
        voiceSettings={voiceSettings}
        onChangeVoiceSettings={(newSettings) =>
          setVoiceSettings((prev) => ({ ...prev, ...newSettings }))
        }
        isLiveVoiceCallActive={isLiveVoiceCallActive}
        onToggleLiveVoiceCall={toggleLiveVoiceCall}
      />

      <MemoryCoreModal
        isOpen={isMemoryCoreOpen}
        onClose={() => setIsMemoryCoreOpen(false)}
        character={selectedCharacter}
        memoryProfile={memoryProfile}
        onUpdateMemoryProfile={setMemoryProfile}
      />

      <MusicPlayerModal
        isOpen={isMusicPlayerOpen}
        onClose={() => setIsMusicPlayerOpen(false)}
        isPlaying={isPlayingMusic}
        currentTrack={currentTrack}
        onTogglePlay={handleTogglePlayMusic}
        onSelectTrack={handleSelectMusicTrack}
      />

      <WardrobeModal
        isOpen={isWardrobeOpen}
        onClose={() => setIsWardrobeOpen(false)}
        customization={customization}
        onChangeCustomization={setCustomization}
        selectedBackground={selectedBackground}
        onSelectBackground={setSelectedBackground}
        activeCharacter={selectedCharacter}
      />

      <CameraVisionModal
        isOpen={isVisionOpen}
        onClose={() => setIsVisionOpen(false)}
        character={selectedCharacter}
        onAnalyzeFrame={handleAnalyzeVisionFrame}
        isThinking={isThinking}
      />

      {/* 1-Tap Live Vision PiP Camera Viewport */}
      <LiveVisionPiP
        isActive={isLiveVisionActive}
        onToggle={() => setIsLiveVisionActive((prev) => !prev)}
        onFrameCaptured={(frame) => {
          latestVisionFrameRef.current = frame;
          if (liveClientRef.current && isLiveVoiceCallActive) {
            liveClientRef.current.sendVideoFrame(frame);
          }
        }}
        onManualAnalyze={(frame, source, userQuestion) => {
          latestVisionFrameRef.current = frame;
          if (source === 'screen') {
            handleAskKiraAboutScreen(userQuestion, frame);
          } else {
            handleAnalyzeVisionFrame(frame);
          }
        }}
        isCompanionThinking={isThinking}
        companionName={selectedCharacter.name}
        isLiveVoiceCallActive={isLiveVoiceCallActive}
      />

      <AffectionModal
        isOpen={isAffectionOpen}
        onClose={() => setIsAffectionOpen(false)}
        character={selectedCharacter}
        affectionScore={affectionScore}
        affectionLevel={affectionLevel}
        chatHistory={chatHistory}
        headPatCount={headPatCount}
        onOpenMemoryCore={() => setIsMemoryCoreOpen(true)}
      />

      <SnapshotModal
        isOpen={!!snapshotUrl}
        onClose={() => setSnapshotUrl(null)}
        character={selectedCharacter}
        emotion={currentEmotion}
        imageDateUrl={snapshotUrl}
      />
    </div>
  );
}
