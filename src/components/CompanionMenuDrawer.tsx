import React, { useRef } from 'react';
import {
  X,
  Sparkles,
  Shirt,
  Music,
  Camera,
  Heart,
  Brain,
  Sliders,
  Eye,
  EyeOff,
  RotateCcw,
  Upload,
  Box,
  Users,
  Smile,
  Phone,
  PhoneOff,
  Wand2,
  ChevronRight,
  ShieldCheck,
  Zap,
  Smartphone,
  LayoutPanelTop,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CharacterPreset, OSStageMode } from '../types';
import { liveReactionEngine } from '../services/liveReactionEngine';

interface CompanionMenuDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCharacter: CharacterPreset;
  allCharacters: CharacterPreset[];
  onSelectCharacter: (char: CharacterPreset) => void;
  renderEngine: '3d-vrm' | '2d-live2d';
  onToggleRenderEngine: (engine: '3d-vrm' | '2d-live2d') => void;
  onOpenWardrobe: () => void;
  onOpenMusic: () => void;
  onOpenVision: () => void;
  onOpenAffection: () => void;
  onOpenMemoryCore: () => void;
  onOpenVoiceSettings: () => void;
  isPlainMode: boolean;
  onTogglePlainMode?: () => void;
  onResetCamera?: () => void;
  onCustomVRMUpload?: (file: File) => void;
  onResetCustomVRM?: () => void;
  onSelectVrmPreset?: (url: string) => void;
  activeVrmUrl?: string | null;
  customVrmName?: string | null;
  isCustomVRM?: boolean;
  isLiveVoiceCallActive?: boolean;
  onToggleLiveVoiceCall?: () => void;
  activeStance?: 'idol' | 'shy' | 'playful' | 'curious';
  onSelectStance?: (stance: 'idol' | 'shy' | 'playful' | 'curious') => void;
  stageMode?: OSStageMode;
  onToggleStageMode?: (mode: OSStageMode) => void;
}

export const CompanionMenuDrawer: React.FC<CompanionMenuDrawerProps> = ({
  isOpen,
  onClose,
  selectedCharacter,
  allCharacters,
  onSelectCharacter,
  renderEngine,
  onToggleRenderEngine,
  onOpenWardrobe,
  onOpenMusic,
  onOpenVision,
  onOpenAffection,
  onOpenMemoryCore,
  onOpenVoiceSettings,
  isPlainMode,
  onTogglePlainMode,
  onResetCamera,
  onCustomVRMUpload,
  onResetCustomVRM,
  onSelectVrmPreset,
  activeVrmUrl,
  customVrmName = null,
  isCustomVRM = false,
  isLiveVoiceCallActive = false,
  onToggleLiveVoiceCall,
  activeStance = 'idol',
  onSelectStance,
  stageMode = 'os',
  onToggleStageMode,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onCustomVRMUpload) {
      onCustomVRMUpload(file);
      e.target.value = '';
      onClose();
    }
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          {/* Backdrop Blur */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/65 backdrop-blur-md"
          />

          {/* Drawer Body */}
          <motion.div
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', damping: 26, stiffness: 280 }}
            className="relative w-[min(92vw,24rem)] sm:w-full sm:max-w-md lg:max-w-lg h-full bg-slate-950/95 backdrop-blur-2xl border-l border-white/10 text-white shadow-2xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:p-6 overflow-y-auto flex flex-col gap-5 z-10"
          >
            {/* Header with Level 10 Holographic Badge */}
            <div className="flex items-center justify-between border-b border-white/10 pb-4">
              <div className="flex items-center gap-3">
                <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-pink-500 via-purple-500 to-cyan-400 p-[1.5px] shadow-lg shadow-pink-500/25">
                  <div className="w-full h-full rounded-[14px] bg-slate-950/85 backdrop-blur-md flex items-center justify-center">
                    <Sliders className="w-5 h-5 text-pink-300 drop-shadow-[0_0_8px_rgba(244,114,182,0.8)]" />
                  </div>
                </div>
                <div>
                  <h3 className="text-sm font-bold text-white tracking-wide flex items-center gap-1.5">
                    Companion Controls
                    <span className="px-1.5 py-0.5 rounded-full bg-pink-500/20 border border-pink-400/40 text-[9px] font-mono text-pink-300 font-bold">
                      PRO
                    </span>
                  </h3>
                  <p className="text-[11px] text-white/50">Customization & Neural Systems</p>
                </div>
              </div>

              <button
                onClick={onClose}
                className="p-2 rounded-xl bg-white/5 hover:bg-white/10 text-white/70 hover:text-white transition active:scale-95 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Hidden VRM File Input */}
            <input
              ref={fileInputRef}
              type="file"
              accept=".vrm,.glb,.gltf"
              className="hidden"
              onChange={handleFileChange}
            />

            {/* Section 1: Character Roster with Level 10 Avatar Medallions */}
            <div className="flex flex-col gap-2.5">
              <label className="text-[11px] font-bold text-pink-300 uppercase tracking-wider flex items-center gap-1.5">
                <Users className="w-3.5 h-3.5 text-pink-400" />
                Select Persona
              </label>
              <div className="grid grid-cols-2 gap-2">
                {allCharacters.map((char) => {
                  const isSelected = selectedCharacter?.id === char?.id;
                  const charInitial = (char?.name || 'K').charAt(0);
                  const hairColor = char?.appearance?.hairColor || '#ec4899';

                  return (
                    <button
                      key={char?.id || Math.random().toString()}
                      onClick={() => {
                        if (char) onSelectCharacter(char);
                      }}
                      className={`group relative flex items-center gap-2.5 p-2.5 rounded-2xl text-xs font-medium text-left transition-all duration-200 border cursor-pointer active:scale-98 ${
                        isSelected
                          ? 'bg-gradient-to-r from-pink-950/60 to-purple-950/60 border-pink-500 text-white shadow-lg shadow-pink-500/20 ring-1 ring-pink-400/50'
                          : 'bg-white/[0.04] hover:bg-white/[0.08] border-white/10 text-white/75 hover:text-white'
                      }`}
                    >
                      {/* Level 10 Avatar Crest */}
                      <div className="relative flex-shrink-0">
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center font-bold text-xs shadow-md transition-transform group-hover:scale-105 border ${
                            isSelected ? 'border-pink-300 shadow-pink-500/40' : 'border-white/20'
                          }`}
                          style={{
                            background: `linear-gradient(135deg, ${hairColor}dd, #1e1b4b)`,
                          }}
                        >
                          <span className="text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
                            {charInitial}
                          </span>
                        </div>
                        {/* Selected Beacon */}
                        {isSelected && (
                          <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-pink-400 ring-2 ring-slate-950 animate-pulse" />
                        )}
                      </div>

                      <div className="truncate flex-1 min-w-0">
                        <div className="font-bold leading-tight truncate text-[12px] group-hover:text-pink-200 transition-colors">
                          {char?.name || 'Companion'}
                        </div>
                        <div className="text-[9px] text-white/45 truncate mt-0.5">{char?.title || ''}</div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Section 2: Screen Mode & 3D / 2D Avatar Rendering Stage */}
            <div className="flex flex-col gap-2.5 bg-white/[0.03] rounded-2xl p-3 border border-white/10">
              <label className="text-[11px] font-bold text-cyan-300 uppercase tracking-wider flex items-center gap-1.5">
                <Box className="w-3.5 h-3.5 text-cyan-400" />
                Screen & 3D Stage
              </label>

              {/* Living OS Screen vs Studio View Switcher */}
              {onToggleStageMode && (
                <div className="flex items-center p-1 bg-black/60 rounded-2xl border border-white/10 shadow-inner">
                  <button
                    onClick={() => onToggleStageMode('os')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      stageMode === 'os'
                        ? 'bg-sky-500 text-white shadow-md'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <Smartphone className="w-4 h-4" />
                    <span>Living OS</span>
                  </button>
                  <button
                    onClick={() => onToggleStageMode('studio')}
                    className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                      stageMode === 'studio'
                        ? 'bg-slate-600 text-white shadow-md'
                        : 'text-white/60 hover:text-white'
                    }`}
                  >
                    <LayoutPanelTop className="w-4 h-4" />
                    <span>Studio View</span>
                  </button>
                </div>
              )}

              {/* Engine Switcher Capsule */}
              <div className="flex items-center p-1 bg-black/60 rounded-2xl border border-white/10 shadow-inner">
                <button
                  onClick={() => onToggleRenderEngine('3d-vrm')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    renderEngine === '3d-vrm'
                      ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-black shadow-lg shadow-cyan-500/30'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Box className="w-4 h-4" />
                  <span>3D VRM</span>
                </button>
                <button
                  onClick={() => onToggleRenderEngine('2d-live2d')}
                  className={`flex-1 flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    renderEngine === '2d-live2d'
                      ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-lg shadow-pink-500/30'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  <Sparkles className="w-4 h-4" />
                  <span>2.5D Canvas</span>
                </button>
              </div>

              {/* 3D Stance / Poses */}
              {renderEngine === '3d-vrm' && onSelectStance && (
                <div className="flex flex-col gap-1.5 mt-1">
                  <span className="text-[10px] text-white/50 font-medium">Character Posture:</span>
                  <div className="grid grid-cols-4 gap-1.5">
                    {(
                      [
                        { id: 'idol', label: 'Idol' },
                        { id: 'shy', label: 'Shy' },
                        { id: 'playful', label: 'Play' },
                        { id: 'curious', label: 'Curious' },
                      ] as const
                    ).map((s) => (
                      <button
                        key={s.id}
                        onClick={() => onSelectStance(s.id)}
                        className={`py-1.5 rounded-xl text-[11px] font-semibold transition cursor-pointer active:scale-95 ${
                          activeStance === s.id
                            ? 'bg-gradient-to-r from-cyan-500/30 to-blue-500/30 text-cyan-300 border border-cyan-400/60 shadow-sm font-bold'
                            : 'bg-black/40 hover:bg-black/60 text-white/60 border border-white/10'
                        }`}
                      >
                        {s.label}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Upload Custom VRM & Reset to Original */}
              {renderEngine === '3d-vrm' && (
                <div className="flex flex-col gap-2 mt-1">
                  {onSelectVrmPreset && (
                    <div className="grid grid-cols-3 gap-1.5">
                      {[
                        { url: '/avatar_c.vrm', label: 'Original' },
                        { url: '/avatar_b.vrm', label: 'Model B' },
                        { url: '/avatar.vrm', label: 'Model C' },
                      ].map((preset) => {
                        const active = !isCustomVRM && activeVrmUrl === preset.url;
                        return (
                          <button
                            key={preset.url}
                            onClick={() => onSelectVrmPreset(preset.url)}
                            className={`py-1.5 rounded-xl text-[11px] font-semibold transition cursor-pointer active:scale-95 ${
                              active
                                ? 'bg-purple-500/30 text-purple-200 border border-purple-400/60 font-bold'
                                : 'bg-black/40 hover:bg-black/60 text-white/60 border border-white/10'
                            }`}
                          >
                            {preset.label}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {isCustomVRM && customVrmName && (
                    <div className="text-[10px] text-purple-300/90 truncate px-1">
                      Active: {customVrmName}
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="flex-1 flex items-center justify-center gap-2 py-2 px-3 rounded-xl bg-gradient-to-r from-purple-600/40 via-violet-600/40 to-indigo-600/40 hover:from-purple-600/60 hover:to-indigo-600/60 border border-purple-400/50 text-purple-200 text-xs font-bold transition-all shadow-md shadow-purple-950/40 cursor-pointer active:scale-98"
                    >
                      <Upload className="w-4 h-4 text-purple-300" />
                      <span>{isCustomVRM ? 'Change .VRM File' : 'Upload Custom .VRM'}</span>
                    </button>

                    {(onResetCustomVRM || onResetCamera) && (
                      <button
                        onClick={() => {
                          if (isCustomVRM && onResetCustomVRM) {
                            onResetCustomVRM();
                          } else if (onResetCamera) {
                            onResetCamera();
                          }
                        }}
                        title={isCustomVRM ? 'Reset to Original Kira' : 'Reset View Position'}
                        className="p-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-white/70 hover:text-white transition cursor-pointer active:scale-95"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Section 3: Live Word Reactions (Level 10 Anime Action Hotbar Matrix) */}
            <div className="flex flex-col gap-2.5 bg-gradient-to-br from-pink-950/30 via-slate-900/40 to-purple-950/30 rounded-2xl p-3.5 border border-pink-500/30 shadow-lg">
              <label className="text-[11px] font-bold text-pink-300 uppercase tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <Smile className="w-3.5 h-3.5 text-pink-400" />
                  Live Word Reactions
                </span>
                <span className="px-1.5 py-0.5 rounded-md bg-pink-500/20 border border-pink-500/40 text-[9px] text-pink-300 font-mono">
                  1-TAP TEST
                </span>
              </label>
              <p className="text-[10px] text-white/60 leading-relaxed">
                Test how {selectedCharacter.name} automatically reacts in 3D when words are spoken:
              </p>
              <div className="grid grid-cols-3 gap-2">
                {[
                  {
                    text: 'I love you so much!',
                    label: 'Love',
                    desc: 'Heart Flutter',
                    grad: 'from-pink-900/40 to-rose-950/60 border-pink-500/40 hover:border-pink-300',
                  },
                  {
                    text: 'You are so cute!',
                    label: 'Cute',
                    desc: 'Cheek Blush',
                    grad: 'from-fuchsia-900/40 to-purple-950/60 border-fuchsia-500/40 hover:border-fuchsia-300',
                  },
                  {
                    text: 'Baka dummy!',
                    label: 'Baka',
                    desc: 'Tsundere Pout',
                    grad: 'from-rose-900/40 to-red-950/60 border-rose-500/40 hover:border-rose-300',
                  },
                  {
                    text: 'Hello Senpai!',
                    label: 'Wave',
                    desc: 'Greeting',
                    grad: 'from-amber-900/40 to-orange-950/60 border-amber-500/40 hover:border-amber-300',
                  },
                  {
                    text: 'Good girl, headpat!',
                    label: 'Pat',
                    desc: 'Joy Beam',
                    grad: 'from-cyan-900/40 to-blue-950/60 border-cyan-500/40 hover:border-cyan-300',
                  },
                  {
                    text: 'Wait, what?! Wow!',
                    label: 'Wow',
                    desc: 'Surprise',
                    grad: 'from-violet-900/40 to-indigo-950/60 border-purple-500/40 hover:border-purple-300',
                  },
                ].map((item, idx) => (
                  <button
                    key={idx}
                    onClick={() => {
                      liveReactionEngine.analyzeSpokenWords(item.text, 'user');
                    }}
                    title={item.text}
                    className={`relative p-2 rounded-xl bg-gradient-to-b ${item.grad} border text-center transition-all duration-200 cursor-pointer active:scale-95 shadow-sm hover:shadow-md overflow-hidden group`}
                  >
                    <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/40 to-transparent" />
                    <div className="text-xs font-bold text-white group-hover:scale-105 transition-transform">
                      {item.label}
                    </div>
                    <div className="text-[8px] text-white/50 group-hover:text-white/80 font-medium mt-0.5">
                      {item.desc}
                    </div>
                  </button>
                ))}
              </div>
            </div>

            {/* Section 4: Companion Features (Level 10 Cyber-App Cards with 3D Holographic Badges) */}
            <div className="flex flex-col gap-2.5">
              <label className="text-[11px] font-bold text-purple-300 uppercase tracking-wider flex items-center gap-1.5">
                <Wand2 className="w-3.5 h-3.5 text-purple-400" />
                Companion Features
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                {/* 1. Wardrobe & Scenery */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenWardrobe();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-pink-500/50 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-pink-500/10 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-fuchsia-500 via-pink-500 to-rose-600 p-[1px] shadow-lg shadow-pink-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-pink-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Shirt className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-pink-300 transition-colors">
                      Wardrobe
                    </div>
                    <div className="text-[10px] text-pink-300/70 font-medium truncate">Outfit & Scenery</div>
                  </div>
                </button>

                {/* 2. Voice Settings */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenVoiceSettings();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-cyan-500/50 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-cyan-500/10 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-cyan-400 via-teal-500 to-blue-600 p-[1px] shadow-lg shadow-cyan-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-cyan-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Sliders className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">
                      Voice Settings
                    </div>
                    <div className="text-[10px] text-cyan-300/70 font-medium truncate">Gemini Voice & Speed</div>
                  </div>
                </button>

                {/* 3. Music Player */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenMusic();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-purple-500/50 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-purple-500/10 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-violet-500 via-purple-600 to-indigo-700 p-[1px] shadow-lg shadow-purple-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-purple-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Music className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-purple-300 transition-colors">
                      Music Player
                    </div>
                    <div className="text-[10px] text-purple-300/70 font-medium truncate">Lo-Fi & Anime Jams</div>
                  </div>
                </button>

                {/* 4. Vision AI */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenVision();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-emerald-500/50 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-emerald-500/10 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-emerald-400 via-teal-500 to-cyan-600 p-[1px] shadow-lg shadow-emerald-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-emerald-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Camera className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-emerald-300 transition-colors">
                      Vision AI
                    </div>
                    <div className="text-[10px] text-emerald-300/70 font-medium truncate">Let her see you</div>
                  </div>
                </button>

                {/* 5. Neural Bond */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenAffection();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-rose-500/50 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-rose-500/10 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-rose-500 via-red-500 to-pink-600 p-[1px] shadow-lg shadow-rose-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-rose-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Heart className="w-5 h-5 text-white fill-white/80 drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-white group-hover:text-rose-300 transition-colors">
                      Neural Bond
                    </div>
                    <div className="text-[10px] text-rose-300/70 font-medium truncate">Affection & Sync</div>
                  </div>
                </button>

                {/* 6. Long-Term Memory Core */}
                <button
                  onClick={() => {
                    onClose();
                    onOpenMemoryCore();
                  }}
                  className="group relative flex items-center gap-3 p-2.5 rounded-2xl bg-sky-950/40 hover:bg-sky-950/70 border border-sky-500/40 hover:border-sky-400 text-left transition-all duration-200 cursor-pointer shadow-md hover:shadow-sky-500/20 active:scale-98 overflow-hidden"
                >
                  <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-sky-400 via-blue-600 to-indigo-700 p-[1px] shadow-lg shadow-sky-500/30 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                    <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 via-sky-900/40 to-black/50 flex items-center justify-center backdrop-blur-sm">
                      <Brain className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                    </div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-sky-200 group-hover:text-sky-100 transition-colors">
                      Memory Core
                    </div>
                    <div className="text-[10px] text-sky-300/70 font-medium truncate">Infinite Bank</div>
                  </div>
                </button>

                {/* 7. Zen View Toggle */}
                {onTogglePlainMode && (
                  <button
                    onClick={() => {
                      onClose();
                      onTogglePlainMode();
                    }}
                    className="group relative col-span-2 flex items-center gap-3 p-2.5 rounded-2xl bg-white/[0.04] hover:bg-white/[0.08] border border-white/10 hover:border-cyan-500/50 text-left transition-all duration-200 cursor-pointer shadow-md active:scale-98 overflow-hidden"
                  >
                    <div className="relative w-10 h-10 rounded-2xl bg-gradient-to-br from-slate-600 via-zinc-700 to-slate-800 p-[1px] shadow-lg shadow-slate-500/20 flex-shrink-0 group-hover:scale-105 transition-transform duration-200">
                      <div className="w-full h-full rounded-[15px] bg-gradient-to-b from-white/25 to-black/60 flex items-center justify-center backdrop-blur-sm">
                        {isPlainMode ? (
                          <EyeOff className="w-5 h-5 text-cyan-300 drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                        ) : (
                          <Eye className="w-5 h-5 text-white drop-shadow-[0_2px_4px_rgba(0,0,0,0.6)]" />
                        )}
                      </div>
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-white group-hover:text-cyan-300 transition-colors">
                        {isPlainMode ? 'Exit Zen Mode' : 'Zen View'}
                      </div>
                      <div className="text-[10px] text-white/50 font-medium truncate">
                        {isPlainMode ? 'Restore companion HUD' : 'Hide all HUD overlay'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-white/40 group-hover:text-white transition-transform group-hover:translate-x-0.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Section 5: Live Voice Call Action (Level 10 Quantum Comms Beacon) */}
            {onToggleLiveVoiceCall && (
              <div className="mt-auto pt-4 border-t border-white/10">
                <button
                  onClick={() => {
                    onClose();
                    onToggleLiveVoiceCall();
                  }}
                  className={`w-full relative flex items-center justify-center gap-2.5 py-3 px-4 rounded-2xl text-xs font-bold transition-all duration-200 shadow-xl cursor-pointer active:scale-98 overflow-hidden ${
                    isLiveVoiceCallActive
                      ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-rose-600/40 border border-red-400/60'
                      : 'bg-gradient-to-r from-cyan-500 via-blue-600 to-purple-600 hover:from-cyan-400 hover:to-purple-500 text-white shadow-cyan-500/30 border border-cyan-400/40'
                  }`}
                >
                  <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/50 to-transparent" />
                  {isLiveVoiceCallActive ? (
                    <>
                      <PhoneOff className="w-4 h-4" />
                      <span>End Live Voice Call</span>
                    </>
                  ) : (
                    <>
                      <Phone className="w-4 h-4 animate-bounce" />
                      <span>Start Live Voice Call (Quantum Comms)</span>
                    </>
                  )}
                </button>
              </div>
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
