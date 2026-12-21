import React, { useState, useRef, useEffect } from 'react';
import {
  Send,
  Mic,
  MicOff,
  Sparkles,
  Plus,
  Shirt,
  Music,
  Camera,
  Heart,
  Sliders,
  X,
  Volume2,
  VolumeX,
  ChevronUp,
  ChevronDown,
  Phone,
  PhoneOff,
  RotateCcw,
  Maximize2,
  Box,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CharacterPreset, EmotionType } from '../types';
import { FacialActionType } from '../services/liveReactionEngine';

interface CompanionChatBarProps {
  selectedCharacter: CharacterPreset;
  onSendMessage: (text: string, attachedImage?: string) => void;
  isListening: boolean;
  isContinuousListen: boolean;
  onToggleContinuousListen: () => void;
  onStartPushToTalk: () => void;
  onStopPushToTalk: () => void;
  isThinking: boolean;
  isTalking?: boolean;
  currentEmotion?: EmotionType;
  onOpenVision: () => void;
  onOpenWardrobe: () => void;
  onOpenMusic: () => void;
  onOpenVoiceSettings?: () => void;
  onOpenAffection: () => void;
  onTakeSnapshot?: () => void;
  isMuted?: boolean;
  onToggleMute?: () => void;
  isDancing: boolean;
  onToggleDance: () => void;
  onTriggerEmotion?: (emotion: EmotionType) => void;
  isLightStudio?: boolean;
  onTriggerQuickAction?: (action: FacialActionType) => void;
  onSelectVrmPreset?: (url: string) => void;
  onResetCamera?: () => void;
  cameraFraming?: 'full' | 'portrait';
  onToggleCameraFraming?: () => void;
  isLiveVoiceCallActive?: boolean;
  onToggleLiveVoiceCall?: () => void;
  renderEngine?: '3d-vrm' | '2d-live2d';
  onToggleRenderEngine?: (engine: '3d-vrm' | '2d-live2d') => void;
}

export const CompanionChatBar: React.FC<CompanionChatBarProps> = ({
  selectedCharacter,
  onSendMessage,
  isListening,
  isContinuousListen,
  onToggleContinuousListen,
  onStartPushToTalk,
  onStopPushToTalk,
  isThinking,
  isTalking = false,
  currentEmotion = 'neutral',
  onOpenVision,
  onOpenWardrobe,
  onOpenMusic,
  onOpenVoiceSettings,
  onOpenAffection,
  onTakeSnapshot,
  isMuted = false,
  onToggleMute,
  isDancing,
  onToggleDance,
  onTriggerEmotion,
  isLightStudio = false,
  onTriggerQuickAction,
  onSelectVrmPreset,
  onResetCamera,
  cameraFraming = 'full',
  onToggleCameraFraming,
  isLiveVoiceCallActive = false,
  onToggleLiveVoiceCall,
  renderEngine = '3d-vrm',
  onToggleRenderEngine,
}) => {
  const [inputText, setInputText] = useState('');
  const [attachedImage, setAttachedImage] = useState<string | null>(null);
  const [showPlusMenu, setShowPlusMenu] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const photoInputRef = useRef<HTMLInputElement | null>(null);

  const charName = selectedCharacter?.name ? selectedCharacter.name.split(' ')[0] : 'Companion';

  // Support pasting screenshots directly into the chat input
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (let i = 0; i < items.length; i++) {
        if (items[i].type.startsWith('image/')) {
          const blob = items[i].getAsFile();
          if (blob) {
            const reader = new FileReader();
            reader.onload = (evt) => {
              const res = evt.target?.result as string;
              if (res) setAttachedImage(res);
            };
            reader.readAsDataURL(blob);
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, []);

  const handleSend = () => {
    const trimmed = inputText.trim();
    if ((!trimmed && !attachedImage) || isThinking) return;
    onSendMessage(trimmed || 'Look at what I am showing you!', attachedImage || undefined);
    setInputText('');
    setAttachedImage(null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePhotoSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = (evt) => {
      const res = evt.target?.result as string;
      if (res) {
        setAttachedImage(res);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const getMoodStatusLabel = () => {
    if (isThinking) return 'Thinking...';
    if (isListening) return 'Listening...';
    if (isTalking) return 'Speaking...';
    if (isDancing) return 'Dancing to the beat...';
    switch (currentEmotion) {
      case 'happy':
        return 'Feeling cheerful...';
      case 'excited':
        return 'Feeling hyped...';
      case 'love':
        return 'Feeling affectionate...';
      case 'shy':
        return 'Feeling shy...';
      case 'blush':
      case 'embarrassed':
        return 'Cheeks burning red...';
      case 'pout':
      case 'angry':
        return 'Feeling pouty...';
      case 'surprised':
        return 'Feeling surprised...';
      case 'sleepy':
        return 'Feeling sleepy...';
      case 'crying':
        return 'Feeling emotional...';
      case 'wink':
      case 'smug':
        return 'Feeling playful...';
      case 'thinking':
      case 'neutral':
      default:
        return 'Feeling reflective...';
    }
  };

  if (isLightStudio) {
    return (
      <div
        id="companion-chat-dock"
        className="absolute inset-x-0 bottom-0 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 lg:pb-6 flex flex-col items-center gap-2 z-30 pointer-events-none"
      >
        <input
          ref={photoInputRef}
          type="file"
          accept="image/*"
          capture="user"
          onChange={handlePhotoSelect}
          className="hidden"
        />

        {/* Expandable Quick Studio Actions Drawer (Opened via Mood Chip Chevron) */}
        <AnimatePresence>
          {showPlusMenu && (
            <motion.div
              initial={{ opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 10, scale: 0.96 }}
              className="w-full max-w-[calc(100vw-1.5rem)] sm:max-w-lg lg:max-w-xl max-h-[58dvh] overflow-y-auto bg-white/95 backdrop-blur-2xl border border-slate-200/90 rounded-2xl p-3 sm:p-4 shadow-[0_12px_36px_rgba(15,23,42,0.12)] flex flex-col gap-3 pointer-events-auto z-40 text-slate-700"
            >
              <div className="flex items-center justify-between border-b border-slate-100 pb-2">
                <span className="text-xs font-semibold text-slate-800">Companion Actions & Stage</span>
                <button
                  onClick={() => setShowPlusMenu(false)}
                  className="text-slate-400 hover:text-slate-700 p-1 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Gestures & Quick Facial Reactions */}
              {onTriggerQuickAction && (
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'wave', label: 'Wave', emoji: '👋' },
                      { id: 'pat', label: 'Headpat', emoji: '💖' },
                      { id: 'shy', label: 'Shy Blush', emoji: '🌸' },
                      { id: 'embarrassed', label: 'Flustered', emoji: '😳' },
                      { id: 'love', label: 'Love', emoji: '🤩' },
                      { id: 'wink', label: 'Wink', emoji: '😉' },
                      { id: 'angry', label: 'Pout', emoji: '💢' },
                      { id: 'surprised', label: 'Shock', emoji: '😲' },
                    ] as Array<{ id: FacialActionType; label: string; emoji: string }>
                  ).map((act) => (
                    <button
                      key={act.id}
                      onClick={() => {
                        onTriggerQuickAction(act.id);
                        setShowPlusMenu(false);
                      }}
                      className="py-1.5 px-1.5 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/80 text-[11px] font-medium text-slate-700 flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition"
                    >
                      <span>{act.emoji}</span>
                      <span className="truncate">{act.label}</span>
                    </button>
                  ))}
                </div>
              )}

              {/* Feature Grid */}
              <div className="grid grid-cols-4 gap-1.5">
                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    onOpenWardrobe();
                  }}
                  className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                >
                  <Shirt className="w-4 h-4 text-slate-700" />
                  <span className="text-[10px] font-medium">Wardrobe</span>
                </button>

                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    onOpenMusic();
                  }}
                  className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                >
                  <Music className="w-4 h-4 text-slate-700" />
                  <span className="text-[10px] font-medium">Music</span>
                </button>

                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    onToggleDance();
                  }}
                  className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition cursor-pointer ${
                    isDancing
                      ? 'bg-slate-900 border-slate-900 text-white'
                      : 'bg-slate-50 hover:bg-slate-100 border-slate-200/70 text-slate-700'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span className="text-[10px] font-medium">{isDancing ? 'Stop' : 'Dance'}</span>
                </button>

                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    photoInputRef.current?.click();
                  }}
                  className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                >
                  <Camera className="w-4 h-4 text-slate-700" />
                  <span className="text-[10px] font-medium">Photo</span>
                </button>

                {onOpenVoiceSettings && (
                  <button
                    onClick={() => {
                      setShowPlusMenu(false);
                      onOpenVoiceSettings();
                    }}
                    className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                  >
                    <Sliders className="w-4 h-4 text-slate-700" />
                    <span className="text-[10px] font-medium">Voice</span>
                  </button>
                )}

                {onToggleLiveVoiceCall && (
                  <button
                    onClick={() => {
                      setShowPlusMenu(false);
                      onToggleLiveVoiceCall();
                    }}
                    className={`flex flex-col items-center gap-1 p-2 rounded-xl border transition cursor-pointer ${
                      isLiveVoiceCallActive
                        ? 'bg-rose-600 border-rose-600 text-white'
                        : 'bg-slate-50 hover:bg-slate-100 border-slate-200/70 text-slate-700'
                    }`}
                  >
                    {isLiveVoiceCallActive ? <PhoneOff className="w-4 h-4" /> : <Phone className="w-4 h-4" />}
                    <span className="text-[10px] font-medium">{isLiveVoiceCallActive ? 'End Call' : 'Live Call'}</span>
                  </button>
                )}

                {onToggleMute && (
                  <button
                    onClick={() => {
                      onToggleMute();
                    }}
                    className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                  >
                    {isMuted ? <VolumeX className="w-4 h-4 text-rose-500" /> : <Volume2 className="w-4 h-4 text-slate-700" />}
                    <span className="text-[10px] font-medium">{isMuted ? 'Unmute' : 'Mute'}</span>
                  </button>
                )}

                {onToggleRenderEngine && (
                  <button
                    onClick={() => onToggleRenderEngine(renderEngine === '3d-vrm' ? '2d-live2d' : '3d-vrm')}
                    className="flex flex-col items-center gap-1 p-2 rounded-xl bg-slate-50 hover:bg-slate-100 border border-slate-200/70 text-slate-700 transition cursor-pointer"
                  >
                    <Box className="w-4 h-4 text-slate-700" />
                    <span className="text-[10px] font-medium">{renderEngine === '3d-vrm' ? '3D VRM' : '2.5D'}</span>
                  </button>
                )}
              </div>

              {/* Camera & Avatar Model Shortcuts */}
              {(onSelectVrmPreset || onResetCamera || onToggleCameraFraming) && (
                <div className="flex items-center gap-1.5 pt-1 border-t border-slate-100 flex-wrap">
                  {onSelectVrmPreset && (
                    <>
                      <button
                        onClick={() => {
                          onSelectVrmPreset('/avatar_c.vrm');
                          setShowPlusMenu(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer transition"
                      >
                        Victoria
                      </button>
                      <button
                        onClick={() => {
                          onSelectVrmPreset('/avatar_b.vrm');
                          setShowPlusMenu(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer transition"
                      >
                        Seed-san
                      </button>
                      <button
                        onClick={() => {
                          onSelectVrmPreset('/avatar.vrm');
                          setShowPlusMenu(false);
                        }}
                        className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 cursor-pointer transition"
                      >
                        Base VRM
                      </button>
                    </>
                  )}
                  <div className="flex-1" />
                  {onToggleCameraFraming && (
                    <button
                      onClick={onToggleCameraFraming}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 flex items-center gap-1 cursor-pointer transition"
                    >
                      <Maximize2 className="w-3 h-3" />
                      <span>{cameraFraming === 'full' ? 'Portrait' : 'Full Body'}</span>
                    </button>
                  )}
                  {onResetCamera && (
                    <button
                      onClick={onResetCamera}
                      className="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-[11px] font-medium text-slate-700 flex items-center gap-1 cursor-pointer transition"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>Reset</span>
                    </button>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>

        {/* Image Attachment Preview Badge */}
        <AnimatePresence>
          {attachedImage && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              className="flex items-center gap-2 p-1.5 px-3 bg-white/95 backdrop-blur-xl border border-slate-200 rounded-xl shadow-md pointer-events-auto"
            >
              <img
                src={attachedImage}
                alt="Attached preview"
                className="w-8 h-8 rounded-lg object-cover border border-slate-200"
              />
              <div className="flex flex-col">
                <span className="text-[11px] font-medium text-slate-800 leading-tight">
                  {charName} can see this photo
                </span>
                <span className="text-[9px] text-slate-400">Attached to next message</span>
              </div>
              <button
                onClick={() => setAttachedImage(null)}
                className="p-1 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 ml-2 transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Centered Mood / Status Pill (Matching Screenshot) */}
        <button
          onClick={() => setShowPlusMenu((prev) => !prev)}
          title="Toggle Quick Companion Tools"
          className="pointer-events-auto flex items-center gap-2 px-3.5 py-1.5 min-h-[36px] rounded-full bg-white/95 hover:bg-white backdrop-blur-md border border-slate-200/90 shadow-[0_4px_14px_rgba(15,23,42,0.06)] text-xs font-medium text-slate-700 transition-all cursor-pointer active:scale-95"
        >
          <span className="w-4 h-4 rounded-full bg-slate-800 text-white flex items-center justify-center text-[9px] leading-none">
            {isListening ? '●' : isThinking ? '⋯' : '•‿•'}
          </span>
          <span>{getMoodStatusLabel()}</span>
          {showPlusMenu ? (
            <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
          ) : (
            <ChevronUp className="w-3.5 h-3.5 text-slate-400" />
          )}
        </button>

        {/* Sleek Light Frosted Capsule Input Bar (Responsive across Mobile, Tablet, and PC) */}
        <div className="w-full max-w-[calc(100vw-1.5rem)] sm:max-w-lg md:max-w-xl lg:max-w-2xl bg-white/95 backdrop-blur-xl border border-slate-200/90 rounded-full p-1.5 sm:p-2 shadow-[0_8px_28px_rgba(15,23,42,0.08)] flex items-center gap-2 pointer-events-auto">
          <button
            onClick={onToggleContinuousListen}
            title={isContinuousListen ? 'Disable Voice Listening' : 'Tap to Speak'}
            className={`w-10 h-10 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer flex-shrink-0 ${
              isListening || isContinuousListen
                ? 'bg-rose-500 text-white shadow-sm animate-pulse'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600'
            }`}
          >
            <Mic className="w-4 h-4" />
          </button>

          <input
            ref={inputRef}
            type="text"
            value={inputText}
            onChange={(e) => setInputText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={attachedImage ? `Ask ${charName} about this photo...` : 'Type a message...'}
            disabled={isThinking}
            className="flex-1 bg-transparent text-slate-800 placeholder-slate-400 text-base sm:text-sm px-2 py-1.5 focus:outline-none min-w-0"
          />

          <button
            onClick={handleSend}
            disabled={(!inputText.trim() && !attachedImage) || isThinking}
            title="Send Message"
            className={`w-10 h-10 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer flex-shrink-0 ${
              (inputText.trim() || attachedImage) && !isThinking
                ? 'bg-slate-900 hover:bg-slate-800 text-white shadow-sm'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            <Send className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      id="companion-chat-dock"
      className="absolute inset-x-0 bottom-0 px-2.5 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 sm:pb-5 lg:pb-6 flex flex-col items-center gap-2 z-30 pointer-events-none"
    >
      {/* Hidden File / Camera Capture Input */}
      <input
        ref={photoInputRef}
        type="file"
        accept="image/*"
        capture="user"
        onChange={handlePhotoSelect}
        className="hidden"
      />

      {/* Popover Action Menu (+ Button) */}
      <AnimatePresence>
        {showPlusMenu && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.95 }}
            className="w-full max-w-[calc(100vw-1.25rem)] sm:max-w-lg lg:max-w-xl max-h-[58dvh] overflow-y-auto bg-slate-950/95 backdrop-blur-2xl border border-white/15 rounded-2xl p-3 sm:p-4 shadow-2xl flex flex-col gap-2 pointer-events-auto z-40"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-2">
              <span className="text-xs font-bold text-white/70">Quick Actions</span>
              <button
                onClick={() => setShowPlusMenu(false)}
                className="text-white/40 hover:text-white text-xs p-1 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-4 gap-2">
              <button
                onClick={() => {
                  setShowPlusMenu(false);
                  onOpenWardrobe();
                }}
                className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-pink-500/40 text-white transition-all cursor-pointer active:scale-95"
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-fuchsia-500 to-pink-600 flex items-center justify-center shadow-md shadow-pink-500/30 group-hover:scale-105 transition-transform">
                  <Shirt className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                </div>
                <span className="text-[10px] font-bold group-hover:text-pink-300 transition-colors">Wardrobe</span>
              </button>

              <button
                onClick={() => {
                  setShowPlusMenu(false);
                  onToggleDance();
                }}
                className={`group flex flex-col items-center gap-1.5 p-2 rounded-xl border transition-all cursor-pointer active:scale-95 ${
                  isDancing
                    ? 'bg-purple-950/50 border-purple-400 shadow-md shadow-purple-500/20'
                    : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 hover:border-purple-500/40'
                }`}
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-violet-500 to-purple-600 flex items-center justify-center shadow-md shadow-purple-500/30 group-hover:scale-105 transition-transform">
                  <Sparkles className={`w-4 h-4 text-white ${isDancing ? 'animate-spin' : ''}`} />
                </div>
                <span className="text-[10px] font-bold group-hover:text-purple-300 transition-colors">
                  {isDancing ? 'Stop' : 'Dance'}
                </span>
              </button>

              <button
                onClick={() => {
                  setShowPlusMenu(false);
                  onOpenMusic();
                }}
                className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-cyan-500/40 text-white transition-all cursor-pointer active:scale-95"
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400 to-blue-600 flex items-center justify-center shadow-md shadow-cyan-500/30 group-hover:scale-105 transition-transform">
                  <Music className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                </div>
                <span className="text-[10px] font-bold group-hover:text-cyan-300 transition-colors">Music</span>
              </button>

              <button
                onClick={() => {
                  setShowPlusMenu(false);
                  onOpenVision();
                }}
                className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-emerald-500/40 text-white transition-all cursor-pointer active:scale-95"
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-emerald-400 to-teal-600 flex items-center justify-center shadow-md shadow-emerald-500/30 group-hover:scale-105 transition-transform">
                  <Camera className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                </div>
                <span className="text-[10px] font-bold group-hover:text-emerald-300 transition-colors">Vision AI</span>
              </button>

              {onOpenVoiceSettings && (
                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    onOpenVoiceSettings();
                  }}
                  className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-amber-500/40 text-white transition-all cursor-pointer active:scale-95"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-amber-400 to-orange-500 flex items-center justify-center shadow-md shadow-amber-500/30 group-hover:scale-105 transition-transform">
                    <Sliders className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                  </div>
                  <span className="text-[10px] font-bold group-hover:text-amber-300 transition-colors">Voice</span>
                </button>
              )}

              <button
                onClick={() => {
                  setShowPlusMenu(false);
                  onOpenAffection();
                }}
                className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-rose-500/40 text-white transition-all cursor-pointer active:scale-95"
              >
                <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-rose-500 to-red-600 flex items-center justify-center shadow-md shadow-rose-500/30 group-hover:scale-105 transition-transform">
                  <Heart className="w-4 h-4 text-white fill-white/90 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                </div>
                <span className="text-[10px] font-bold group-hover:text-rose-300 transition-colors">Affection</span>
              </button>

              {onToggleMute && (
                <button
                  onClick={() => {
                    setShowPlusMenu(false);
                    onToggleMute();
                  }}
                  className="group flex flex-col items-center gap-1.5 p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-sky-500/40 text-white transition-all cursor-pointer active:scale-95"
                >
                  <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-sky-400 to-blue-600 flex items-center justify-center shadow-md shadow-sky-500/30 group-hover:scale-105 transition-transform">
                    {isMuted ? (
                      <VolumeX className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                    ) : (
                      <Volume2 className="w-4 h-4 text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]" />
                    )}
                  </div>
                  <span className="text-[10px] font-bold group-hover:text-sky-300 transition-colors">
                    {isMuted ? 'Unmute' : 'Mute'}
                  </span>
                </button>
              )}
            </div>

            {onTriggerQuickAction && (
              <div className="pt-2 border-t border-white/10 grid grid-cols-4 gap-1.5">
                {(
                  [
                    { id: 'shy', label: 'Shy Blush', emoji: '🌸' },
                    { id: 'embarrassed', label: 'Flustered', emoji: '😳' },
                    { id: 'love', label: 'Love', emoji: '🤩' },
                    { id: 'wink', label: 'Wink', emoji: '😉' },
                    { id: 'angry', label: 'Pout', emoji: '💢' },
                    { id: 'surprised', label: 'Shock', emoji: '😲' },
                    { id: 'excited', label: 'Hyped', emoji: '✨' },
                    { id: 'crying', label: 'Teary', emoji: '💧' },
                  ] as Array<{ id: FacialActionType; label: string; emoji: string }>
                ).map((act) => (
                  <button
                    key={act.id}
                    onClick={() => {
                      onTriggerQuickAction(act.id);
                      setShowPlusMenu(false);
                    }}
                    className="py-1.5 px-1.5 rounded-lg bg-white/5 hover:bg-white/15 border border-white/10 text-[10px] font-semibold text-white/90 flex items-center justify-center gap-1 cursor-pointer active:scale-95 transition"
                  >
                    <span>{act.emoji}</span>
                    <span className="truncate">{act.label}</span>
                  </button>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Image Attachment Preview Badge */}
      <AnimatePresence>
        {attachedImage && (
          <motion.div
            initial={{ opacity: 0, y: 10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.9 }}
            className="flex items-center gap-2 p-1.5 px-3 bg-slate-900/95 backdrop-blur-xl border border-cyan-400/50 rounded-xl shadow-lg pointer-events-auto"
          >
            <img
              src={attachedImage}
              alt="Attached preview"
              className="w-8 h-8 rounded-lg object-cover border border-white/20"
            />
            <div className="flex flex-col">
              <span className="text-[11px] font-bold text-cyan-300 leading-tight">
                {charName} can see this photo
              </span>
              <span className="text-[9px] text-white/50">Attached to next message</span>
            </div>
            <button
              onClick={() => setAttachedImage(null)}
              className="p-1 rounded-full bg-white/10 hover:bg-rose-500/30 text-white/60 hover:text-white ml-2 transition cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Glass Chat Input Capsule - Responsive Mobile, Tablet & PC Cyber Deck */}
      <div className="w-full max-w-[calc(100vw-1.25rem)] sm:max-w-xl lg:max-w-2xl xl:max-w-3xl bg-slate-950/85 backdrop-blur-2xl border border-white/15 rounded-2xl p-1.5 sm:p-2 shadow-2xl shadow-black/80 flex items-center gap-1.5 sm:gap-2 pointer-events-auto">
        {/* Plus Action Button */}
        <button
          onClick={() => setShowPlusMenu((prev) => !prev)}
          title="Quick Actions"
          className="w-10 h-10 sm:w-10 sm:h-10 rounded-xl bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/10 hover:border-pink-400/40 transition-all active:scale-95 cursor-pointer flex items-center justify-center flex-shrink-0"
        >
          <Plus className={`w-4 h-4 transition-transform ${showPlusMenu ? 'rotate-45 text-pink-400' : ''}`} />
        </button>

        {/* Snap Photo / Upload File Button */}
        <button
          onClick={() => photoInputRef.current?.click()}
          title="Take Photo or Attach Picture for Companion to See"
          className={`w-10 h-10 sm:w-10 sm:h-10 rounded-xl transition-all active:scale-95 cursor-pointer flex items-center justify-center flex-shrink-0 ${
            attachedImage
              ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-black font-bold shadow-lg shadow-cyan-500/40 ring-2 ring-cyan-300'
              : 'bg-cyan-950/40 hover:bg-cyan-900/50 text-cyan-300 hover:text-cyan-200 border border-cyan-400/40 shadow-sm'
          }`}
        >
          <Camera className="w-4 h-4" />
        </button>

        {/* Text Input */}
        <input
          ref={inputRef}
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={attachedImage ? `Ask ${charName} about this photo...` : `Message ${charName}...`}
          disabled={isThinking}
          className="flex-1 bg-transparent text-white placeholder-white/40 text-base sm:text-sm px-2 py-1.5 focus:outline-none min-w-0"
        />

        {/* Voice Microphone Button (Push-to-Talk / Toggle) */}
        <button
          onClick={onToggleContinuousListen}
          title={isContinuousListen ? 'Disable Continuous Listening' : 'Tap to Speak'}
          className={`min-w-[40px] h-10 px-2.5 sm:px-3.5 rounded-xl flex items-center justify-center gap-1.5 text-xs font-bold transition-all active:scale-95 cursor-pointer flex-shrink-0 ${
            isListening || isContinuousListen
              ? 'bg-gradient-to-r from-rose-500 via-pink-500 to-rose-600 text-white shadow-lg shadow-rose-500/50 border border-rose-300 animate-pulse'
              : 'bg-white/5 hover:bg-white/10 text-white/80 hover:text-white border border-white/10'
          }`}
        >
          <Mic className="w-4 h-4" />
          <span className="hidden sm:inline text-[11px] font-bold">
            {isListening ? 'Listening...' : 'Voice'}
          </span>
        </button>

        {/* Send Button */}
        <button
          onClick={handleSend}
          disabled={(!inputText.trim() && !attachedImage) || isThinking}
          title="Send Message"
          className={`w-10 h-10 sm:w-10 sm:h-10 rounded-xl transition-all active:scale-95 cursor-pointer flex items-center justify-center flex-shrink-0 ${
            (inputText.trim() || attachedImage) && !isThinking
              ? 'bg-gradient-to-r from-pink-500 via-rose-500 to-purple-600 hover:from-pink-400 hover:to-purple-500 text-white shadow-lg shadow-pink-500/40 border border-pink-300/40'
              : 'bg-white/5 text-white/30 border border-white/5 cursor-not-allowed'
          }`}
        >
          <Send className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
};
