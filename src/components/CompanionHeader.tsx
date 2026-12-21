import React, { useState } from 'react';
import {
  Heart,
  Brain,
  Box,
  Sparkles,
  Camera,
  Eye,
  EyeOff,
  Menu,
  ChevronDown,
  Phone,
  PhoneOff,
  Video,
  Info,
  Settings,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { CharacterPreset } from '../types';

interface CompanionHeaderProps {
  selectedCharacter: CharacterPreset;
  allCharacters: CharacterPreset[];
  onSelectCharacter: (char: CharacterPreset) => void;
  renderEngine?: '3d-vrm' | '2d-live2d';
  onToggleRenderEngine?: (engine: '3d-vrm' | '2d-live2d') => void;
  onOpenMenu: () => void;
  onOpenAffection?: () => void;
  onOpenMemoryCore?: () => void;
  affectionScore?: number;
  affectionLevel?: number;
  isPlainMode?: boolean;
  onTogglePlainMode?: () => void;
  isLiveVisionActive?: boolean;
  onToggleLiveVision?: () => void;
  isLiveVoiceCallActive?: boolean;
  liveCallDuration?: number;
  onToggleLiveVoiceCall?: () => void;
  onOpenVoiceSettings?: () => void;
  activeVoiceName?: string;
  isTalking?: boolean;
  isListening?: boolean;
  isThinking?: boolean;
  isPlayingMusic?: boolean;
  currentTrackTitle?: string;
  isLightStudio?: boolean;
}

const formatCallDuration = (seconds: number) => {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

export const CompanionHeader: React.FC<CompanionHeaderProps> = ({
  selectedCharacter,
  allCharacters,
  onSelectCharacter,
  renderEngine = '3d-vrm',
  onToggleRenderEngine,
  onOpenMenu,
  onOpenAffection,
  onOpenMemoryCore,
  affectionScore = 100,
  affectionLevel = 5,
  isPlainMode = false,
  onTogglePlainMode,
  isLiveVisionActive = false,
  onToggleLiveVision,
  isLiveVoiceCallActive = false,
  liveCallDuration = 0,
  onToggleLiveVoiceCall,
  onOpenVoiceSettings,
  activeVoiceName,
  isTalking = false,
  isListening = false,
  isThinking = false,
  isPlayingMusic = false,
  currentTrackTitle,
  isLightStudio = false,
}) => {
  const [showDropdown, setShowDropdown] = useState(false);
  const charName = selectedCharacter?.name || 'AI Companion';
  const initialLetter = charName.charAt(0);
  const hairColor = selectedCharacter?.appearance?.hairColor || '#ec4899';

  if (isLightStudio) {
    return (
      <header className="absolute top-0 inset-x-0 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-2 sm:px-5 sm:pt-4 lg:px-8 lg:pt-5 flex items-center justify-between z-30 pointer-events-none">
        {/* Top-Left: Clean Camera & Memory Core Icon Buttons */}
        <div className="flex items-center gap-2 sm:gap-2.5 pointer-events-auto">
          {onToggleLiveVision && (
            <button
              onClick={onToggleLiveVision}
              title={isLiveVisionActive ? 'Turn Off Live Camera' : '1-Tap Live Camera'}
              className={`w-11 h-11 sm:w-10 sm:h-10 lg:w-11 lg:h-11 rounded-xl flex items-center justify-center transition-all cursor-pointer active:scale-95 border shadow-[0_2px_10px_rgba(15,23,42,0.06)] ${
                isLiveVisionActive
                  ? 'bg-slate-900 border-slate-900 text-white'
                  : 'bg-white/95 hover:bg-white border-slate-200/80 text-slate-600 hover:text-slate-900'
              }`}
            >
              {isLiveVisionActive ? <Video className="w-4 h-4" /> : <Camera className="w-4 h-4" />}
            </button>
          )}

          {onOpenMemoryCore && (
            <button
              onClick={onOpenMemoryCore}
              title="Memory Core"
              className="w-11 h-11 sm:w-10 sm:h-10 lg:w-11 lg:h-11 rounded-xl bg-white/95 hover:bg-white border border-slate-200/80 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
            >
              <Brain className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Top-Right: Optional Active Call Status + Info & Settings Icon Buttons */}
        <div className="flex items-center gap-2 sm:gap-2.5 pointer-events-auto">
          {isLiveVoiceCallActive && onToggleLiveVoiceCall && (
            <button
              onClick={onToggleLiveVoiceCall}
              title="End Live Voice Call"
              className="h-11 sm:h-10 lg:h-11 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-medium flex items-center gap-1.5 shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <PhoneOff className="w-3.5 h-3.5" />
              <span className="tabular-nums">{formatCallDuration(liveCallDuration)}</span>
            </button>
          )}

          {onOpenAffection && (
            <button
              onClick={onOpenAffection}
              title="Companion Info & Bond"
              className="w-11 h-11 sm:w-10 sm:h-10 lg:w-11 lg:h-11 rounded-xl bg-white/95 hover:bg-white border border-slate-200/80 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
            >
              <Info className="w-4 h-4" />
            </button>
          )}

          <button
            onClick={onOpenMenu}
            title="Settings & Studio Controls"
            className="w-11 h-11 sm:w-10 sm:h-10 lg:w-11 lg:h-11 rounded-xl bg-white/95 hover:bg-white border border-slate-200/80 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-all cursor-pointer active:scale-95 shadow-[0_2px_10px_rgba(15,23,42,0.06)]"
          >
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>
    );
  }

  return (
    <header className="absolute top-0 inset-x-0 px-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-2 sm:px-5 sm:pt-4 lg:px-8 lg:pt-5 flex items-center justify-between z-30 pointer-events-none gap-1.5 sm:gap-3">
      {/* Left: Level 10 Holographic Persona Badge */}
      <div className="relative pointer-events-auto min-w-0 flex-shrink">
        <button
          onClick={() => setShowDropdown((prev) => !prev)}
          className="group relative flex items-center gap-2 px-2.5 sm:px-3.5 py-1.5 min-h-[42px] rounded-2xl bg-slate-950/80 hover:bg-slate-900/90 backdrop-blur-2xl border border-white/15 hover:border-pink-500/40 text-white transition-all duration-200 shadow-xl shadow-black/40 active:scale-95 cursor-pointer max-w-[140px] sm:max-w-[220px] lg:max-w-xs overflow-hidden"
        >
          {/* Top specular highlight */}
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-white/30 to-transparent" />

          {/* Level 10 Avatar Orb */}
          <div className="relative flex-shrink-0">
            <div
              className="w-7 h-7 rounded-xl flex items-center justify-center text-[11px] font-bold text-white shadow-md border border-white/30 group-hover:scale-105 transition-transform"
              style={{
                background: `linear-gradient(135deg, ${hairColor}ee, #1e1b4b)`,
              }}
            >
              <span className="drop-shadow-[0_1px_2px_rgba(0,0,0,0.9)]">{initialLetter}</span>
            </div>
            {/* Live activity indicator */}
            <span
              className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full ring-2 ring-slate-950 ${
                isLiveVoiceCallActive
                  ? 'bg-rose-500 animate-ping'
                  : isTalking
                  ? 'bg-cyan-400 animate-pulse'
                  : isListening
                  ? 'bg-pink-400 animate-pulse'
                  : isThinking
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.8)]'
              }`}
            />
          </div>

          <div className="flex flex-col text-left min-w-0">
            <div className="flex items-center gap-1">
              <span className="text-xs font-bold text-white tracking-wide truncate max-w-[70px] sm:max-w-[110px] group-hover:text-pink-200 transition-colors">
                {charName}
              </span>
              <ChevronDown className="w-3 h-3 text-white/50 flex-shrink-0 group-hover:text-white transition-colors" />
            </div>
            <div className="flex items-center gap-1 text-[10px]">
              <span className="text-white/60 font-medium truncate max-w-[65px] sm:max-w-[100px]">
                {isLiveVoiceCallActive
                  ? `${formatCallDuration(liveCallDuration)}`
                  : isTalking
                  ? 'Speaking'
                  : isListening
                  ? 'Listening'
                  : isThinking
                  ? 'Thinking'
                  : isPlayingMusic && currentTrackTitle
                  ? 'Music'
                  : 'Online'}
              </span>
            </div>
          </div>
        </button>

        {/* Quick Dropdown Persona Roster */}
        <AnimatePresence>
          {showDropdown && (
            <motion.div
              initial={{ opacity: 0, y: 8, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8, scale: 0.95 }}
              className="absolute left-0 top-full mt-2 w-56 sm:w-64 p-2 rounded-2xl bg-slate-950/95 backdrop-blur-2xl border border-white/15 shadow-2xl z-50 flex flex-col gap-1"
            >
              <div className="px-2.5 py-1 text-[10px] font-mono text-white/40 uppercase tracking-wider">
                Select AI Companion
              </div>
              {allCharacters.map((char) => (
                <button
                  key={char?.id || Math.random().toString()}
                  onClick={() => {
                    if (char) onSelectCharacter(char);
                    setShowDropdown(false);
                  }}
                  className={`flex items-center gap-2.5 p-2 rounded-xl text-left transition cursor-pointer ${
                    selectedCharacter?.id === char?.id
                      ? 'bg-pink-500/20 text-white font-bold border border-pink-500/40'
                      : 'hover:bg-white/10 text-white/70 hover:text-white'
                  }`}
                >
                  <div
                    className="w-3.5 h-3.5 rounded-full border border-white/30 flex-shrink-0"
                    style={{ backgroundColor: char?.appearance?.hairColor || '#ec4899' }}
                  />
                  <div className="truncate">
                    <div className="text-xs font-semibold">{char?.name || 'Companion'}</div>
                    <div className="text-[9px] text-white/40 truncate">{char?.title || ''}</div>
                  </div>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Right: Level 10 Quick Action Controls */}
      <div className="flex items-center gap-1 sm:gap-2 pointer-events-auto flex-shrink-0">
        {/* Memory Core Pill (Desktop / Tablet) */}
        {onOpenMemoryCore && (
          <button
            onClick={onOpenMemoryCore}
            title="Neural Memory Core (Long-term Memories)"
            className="hidden md:flex items-center gap-1.5 px-3 py-2 min-h-[40px] rounded-2xl bg-slate-950/80 hover:bg-slate-900/90 backdrop-blur-xl border border-sky-500/40 hover:border-sky-400 text-sky-300 text-xs font-bold transition shadow-lg active:scale-95 cursor-pointer group"
          >
            <Brain className="w-3.5 h-3.5 text-sky-400 drop-shadow-[0_0_6px_rgba(56,189,248,0.8)] group-hover:scale-110 transition-transform" />
            <span className="font-mono text-[11px]">Memory</span>
          </button>
        )}

        {/* Affection Bond Badge: Level 10 Soulbound Relic */}
        {onOpenAffection && (
          <button
            onClick={onOpenAffection}
            title="Neural Bond & Affection"
            className="relative flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[40px] rounded-2xl bg-gradient-to-r from-pink-950/80 via-rose-900/60 to-purple-950/80 hover:from-pink-900/90 hover:to-purple-900/90 backdrop-blur-xl border border-pink-500/50 hover:border-pink-400 text-pink-200 text-xs font-bold transition-all shadow-lg shadow-pink-500/20 active:scale-95 cursor-pointer group overflow-hidden"
          >
            <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-pink-300/40 to-transparent" />
            <Heart className="w-3.5 h-3.5 fill-pink-400 text-pink-400 flex-shrink-0 drop-shadow-[0_0_8px_rgba(244,114,182,0.9)] animate-pulse" />
            <span className="font-black text-xs tracking-tight text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.8)]">
              Lv.{affectionLevel}
            </span>
            <span className="text-[10px] text-pink-300/70 font-mono hidden lg:inline">({affectionScore}%)</span>
          </button>
        )}

        {/* 3D vs 2.5D Mode Quick Pill: Shown on Tablet/PC (mobile switches via Menu Drawer to keep header clean) */}
        {renderEngine && onToggleRenderEngine && (
          <div className="hidden sm:flex items-center p-0.5 rounded-2xl bg-slate-950/85 backdrop-blur-xl border border-white/15 shadow-xl">
            <button
              onClick={() => onToggleRenderEngine('3d-vrm')}
              title="Switch to 3D VRM Mode"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer ${
                renderEngine === '3d-vrm'
                  ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-black shadow-md shadow-cyan-500/40 ring-1 ring-cyan-300'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>3D</span>
            </button>
            <button
              onClick={() => onToggleRenderEngine('2d-live2d')}
              title="Switch to 2.5D Anime Canvas Mode"
              className={`flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold transition-all cursor-pointer ${
                renderEngine === '2d-live2d'
                  ? 'bg-gradient-to-r from-pink-500 to-rose-500 text-white shadow-md shadow-pink-500/40 ring-1 ring-pink-300'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>2.5D</span>
            </button>
          </div>
        )}

        {/* 1-Tap Live Camera & Vision Share Toggle: Level 10 Cyber Lens */}
        {onToggleLiveVision && (
          <button
            onClick={onToggleLiveVision}
            title={isLiveVisionActive ? 'Turn Off Live Camera' : '1-Tap Live Camera (Share View)'}
            className={`relative w-10 h-10 sm:w-10 sm:h-10 rounded-2xl backdrop-blur-xl border transition-all duration-200 shadow-xl active:scale-95 cursor-pointer group flex items-center justify-center ${
              isLiveVisionActive
                ? 'bg-gradient-to-r from-cyan-400 to-blue-500 text-black border-cyan-200 font-extrabold shadow-cyan-500/50 ring-2 ring-cyan-400/70'
                : 'bg-slate-950/80 hover:bg-slate-900 text-cyan-300 hover:text-white border-cyan-500/40 hover:border-cyan-300 shadow-cyan-950/40'
            }`}
          >
            {isLiveVisionActive ? (
              <Video className="w-4 h-4 text-black animate-pulse" />
            ) : (
              <Camera className="w-4 h-4 text-cyan-300 drop-shadow-[0_0_6px_rgba(34,211,238,0.8)] group-hover:scale-110 transition-transform" />
            )}
          </button>
        )}

        {/* Plain / Zen View Toggle (Tablet/PC quick icon; accessible on Mobile inside Menu Drawer) */}
        {onTogglePlainMode && (
          <button
            onClick={onTogglePlainMode}
            title={isPlainMode ? 'Show Full Interface' : 'Zen View (Hide UI)'}
            className={`hidden sm:flex w-10 h-10 items-center justify-center rounded-2xl bg-slate-950/80 hover:bg-slate-900/90 backdrop-blur-xl border transition-all shadow-xl active:scale-95 cursor-pointer ${
              isPlainMode
                ? 'text-cyan-300 border-cyan-400/60 ring-1 ring-cyan-400/50'
                : 'border-white/15 text-white/75 hover:text-white hover:border-white/30'
            }`}
          >
            {isPlainMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}

        {/* Live Voice Call Button: Level 10 Quantum Comms Beacon */}
        <button
          onClick={onToggleLiveVoiceCall}
          title={isLiveVoiceCallActive ? 'End Live Voice Call' : 'Start Live Voice Call'}
          className={`relative flex items-center justify-center gap-1.5 min-w-[40px] min-h-[40px] px-2.5 sm:px-3.5 py-1.5 rounded-2xl text-xs font-bold transition-all duration-200 shadow-xl active:scale-95 cursor-pointer flex-shrink-0 overflow-hidden ${
            isLiveVoiceCallActive
              ? 'bg-gradient-to-r from-red-600 to-rose-600 text-white shadow-rose-500/50 border border-red-400/60 animate-pulse'
              : 'bg-gradient-to-r from-cyan-950/80 via-slate-950/80 to-blue-950/80 hover:from-cyan-900/60 hover:to-blue-900/60 backdrop-blur-xl border border-cyan-400/50 hover:border-cyan-300 text-cyan-200 hover:text-white shadow-cyan-500/20'
          }`}
        >
          <div className="absolute inset-x-0 top-0 h-[1px] bg-gradient-to-r from-transparent via-cyan-300/40 to-transparent" />
          {isLiveVoiceCallActive ? (
            <>
              <PhoneOff className="w-3.5 h-3.5 text-white flex-shrink-0" />
              <span className="hidden sm:inline">End</span>
              <span className="bg-black/50 px-1.5 py-0.5 rounded-md text-[10px] font-mono tracking-wider text-rose-100 border border-white/20">
                {formatCallDuration(liveCallDuration)}
              </span>
            </>
          ) : (
            <>
              <Phone className="w-3.5 h-3.5 text-cyan-400 flex-shrink-0 drop-shadow-[0_0_6px_rgba(34,211,238,0.8)] animate-bounce" />
              <span className="hidden sm:inline">Call</span>
            </>
          )}
        </button>

        {/* Unified Settings / Menu Drawer Button */}
        <button
          onClick={onOpenMenu}
          title="Studio Settings & Features"
          className="w-10 h-10 rounded-2xl bg-slate-950/80 hover:bg-slate-900/90 backdrop-blur-xl border border-white/15 hover:border-pink-500/50 text-white/80 hover:text-white transition-all shadow-xl active:scale-95 cursor-pointer flex items-center justify-center flex-shrink-0 group"
        >
          <Menu className="w-4 h-4 group-hover:rotate-90 transition-transform duration-300" />
        </button>
      </div>
    </header>
  );
};
