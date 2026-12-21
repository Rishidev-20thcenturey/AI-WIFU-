import React, { useEffect, useRef, useState } from 'react';
import { ChatMessage, EmotionType } from '../types';
import { Sparkles, MessageCircle, Volume2, Mic, Radio, Waves, Sliders, Heart } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { audioEngine } from '../services/audioEngine';
import { liveReactionEngine, LiveReactionEvent } from '../services/liveReactionEngine';

interface ChatHUDProps {
  lastMessage: ChatMessage | null;
  chatHistory: ChatMessage[];
  isTalking: boolean;
  isListening: boolean;
  isThinking: boolean;
  interimTranscript: string;
  onTopicClick: (topic: string) => void;
  starterMessages: string[];
  isPlayingMusic?: boolean;
  currentTrackTitle?: string;
  onOpenMusicPlayer?: () => void;
  isLiveVoiceCallActive?: boolean;
  liveCallDuration?: number;
  onToggleLiveVoiceCall?: () => void;
  onOpenVoiceSettings?: () => void;
  activeVoiceName?: string;
  isLightStudio?: boolean;
}

function formatCallDuration(seconds: number = 0): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  const pad = (n: number) => n.toString().padStart(2, '0');
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMins = mins % 60;
    return `${hrs}:${pad(remMins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

export const ChatHUD: React.FC<ChatHUDProps> = ({
  lastMessage,
  isTalking,
  isListening,
  isThinking,
  interimTranscript,
  onTopicClick,
  starterMessages,
  isPlayingMusic = false,
  currentTrackTitle = '',
  onOpenMusicPlayer,
  isLiveVoiceCallActive = false,
  liveCallDuration = 0,
  onToggleLiveVoiceCall,
  onOpenVoiceSettings,
  activeVoiceName = 'Kore',
  isLightStudio = false,
}) => {
  const [audioLevels, setAudioLevels] = useState<number[]>([15, 25, 40, 60, 35, 20]);
  const [isSubtitleVisible, setIsSubtitleVisible] = useState<boolean>(true);
  const [lastMessageId, setLastMessageId] = useState<string | null>(null);
  const [activeReaction, setActiveReaction] = useState<LiveReactionEvent | null>(null);
  const reactionTimerRef = useRef<number | null>(null);

  // Subscribe to real-time word-to-reaction events
  useEffect(() => {
    const unsubscribe = liveReactionEngine.subscribe((event) => {
      setActiveReaction(event);
      if (reactionTimerRef.current !== null) {
        clearTimeout(reactionTimerRef.current);
      }
      reactionTimerRef.current = window.setTimeout(() => {
        setActiveReaction((current) => (current?.id === event.id ? null : current));
        reactionTimerRef.current = null;
      }, 3000);
    });
    return () => {
      unsubscribe();
      if (reactionTimerRef.current !== null) {
        clearTimeout(reactionTimerRef.current);
        reactionTimerRef.current = null;
      }
    };
  }, []);

  // When a new message comes in, show subtitle and set auto-fade timeout
  useEffect(() => {
    if (lastMessage && lastMessage.id !== lastMessageId) {
      setLastMessageId(lastMessage.id);
      setIsSubtitleVisible(true);
    }
  }, [lastMessage, lastMessageId]);

  // Auto-dismiss subtitles 6 seconds after she stops talking
  useEffect(() => {
    if (!isTalking && isSubtitleVisible) {
      const timer = setTimeout(() => {
        setIsSubtitleVisible(false);
      }, 6000);
      return () => clearTimeout(timer);
    }
  }, [isTalking, isSubtitleVisible]);

  // Subscribe to audio engine spectrum analyzer for real-time waveform bars
  useEffect(() => {
    const unsubscribe = audioEngine.addSpectrumListener((freqData, volume) => {
      if (freqData.length >= 6) {
        const bands = [
          freqData[2] || 10,
          freqData[6] || 20,
          freqData[12] || 30,
          freqData[20] || 25,
          freqData[32] || 15,
          freqData[48] || 10,
        ].map((v) => Math.max(10, Math.min(100, Math.round((v / 255) * 100))));
        setAudioLevels(bands);
      }
    });
    return unsubscribe;
  }, []);

  const getEmotionBadge = (emotion?: EmotionType) => {
    switch (emotion) {
      case 'love':
        return { label: 'Affection', color: 'text-pink-300' };
      case 'shy':
        return { label: 'Shy Blush', color: 'text-rose-300' };
      case 'blush':
      case 'embarrassed':
        return { label: 'Flustered', color: 'text-rose-400' };
      case 'pout':
      case 'angry':
        return { label: 'Pout', color: 'text-amber-300' };
      case 'happy':
        return { label: 'Happy', color: 'text-emerald-300' };
      case 'excited':
        return { label: 'Excited', color: 'text-yellow-300' };
      case 'wink':
      case 'smug':
        return { label: 'Playful', color: 'text-purple-300' };
      case 'surprised':
        return { label: 'Surprised', color: 'text-cyan-300' };
      case 'sleepy':
        return { label: 'Sleepy', color: 'text-blue-300' };
      case 'crying':
        return { label: 'Teary', color: 'text-sky-300' };
      default:
        return { label: 'Calm', color: 'text-white/60' };
    }
  };

  const badge = getEmotionBadge(lastMessage?.emotion);

  if (isLightStudio) {
    return (
      <>
        {/* Floating Speech Card: Centered compact card below header on mobile, upper-right spacious card on tablet/PC */}
        <AnimatePresence>
          {lastMessage && isSubtitleVisible && (
            <motion.div
              key={lastMessage.id}
              initial={{ opacity: 0, y: -6, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -6, scale: 0.97 }}
              transition={{ duration: 0.22 }}
              className="fixed top-[calc(3.75rem+env(safe-area-inset-top))] inset-x-3 mx-auto max-w-md sm:inset-x-auto sm:mx-0 sm:top-16 sm:right-6 sm:w-[320px] lg:top-20 lg:right-10 lg:w-[380px] xl:w-[420px] bg-white/95 backdrop-blur-md border border-slate-200/80 shadow-[0_10px_30px_rgba(15,23,42,0.08)] rounded-2xl px-3.5 py-2.5 text-slate-700 z-20 pointer-events-auto"
            >
              <div className="flex items-start gap-2">
                {lastMessage.image && (
                  <img
                    src={lastMessage.image}
                    alt="Snapshot"
                    className="w-10 h-10 rounded-lg object-cover border border-slate-200 flex-shrink-0 mt-0.5"
                  />
                )}
                <div className="flex-1 min-w-0 max-h-24 sm:max-h-36 lg:max-h-44 overflow-y-auto pr-1">
                  <p className="text-xs sm:text-[13px] lg:text-sm text-slate-700 leading-relaxed">
                    {lastMessage.text}
                  </p>
                </div>
                <button
                  onClick={() => setIsSubtitleVisible(false)}
                  title="Dismiss"
                  className="text-slate-400 hover:text-slate-700 text-[11px] leading-none p-1 transition cursor-pointer shrink-0"
                >
                  ✕
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Bottom-Center Light Status Indicators (Above Mood Chip + Input Dock) */}
        <div
          id="chat-hud"
          className="absolute inset-x-0 bottom-[calc(7.25rem+env(safe-area-inset-bottom))] sm:bottom-32 px-3 sm:px-6 max-w-md sm:max-w-lg lg:max-w-2xl mx-auto pointer-events-none flex flex-col items-center gap-2 z-20"
        >
          {isLiveVoiceCallActive && (
            <motion.div
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 6 }}
              className="px-3.5 py-1.5 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 text-slate-700 text-xs flex items-center gap-2 shadow-md pointer-events-auto"
            >
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              <span className="font-medium text-[11px]">Live Call</span>
              <span className="text-slate-300">·</span>
              <span className="font-mono text-[11px] tabular-nums text-slate-600">
                {formatCallDuration(liveCallDuration)}
              </span>
              <div className="flex items-end gap-0.5 h-2.5">
                {audioLevels.map((h, i) => (
                  <div
                    key={i}
                    style={{ height: `${isTalking || isListening ? h : 20}%` }}
                    className="w-0.5 bg-slate-700 rounded-full transition-all duration-75"
                  />
                ))}
              </div>
            </motion.div>
          )}

          <AnimatePresence>
            {activeReaction && (
              <motion.div
                key={activeReaction.id}
                initial={{ opacity: 0, y: 6, scale: 0.95 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: 4, scale: 0.95 }}
                className="px-3 py-1 rounded-full bg-white/95 backdrop-blur-md border border-slate-200/90 shadow-md flex items-center gap-1.5 pointer-events-auto"
              >
                <span className="text-sm">{activeReaction.badgeEmoji}</span>
                <span className="text-xs font-medium text-slate-700">{activeReaction.badgeLabel}</span>
                <span className="text-xs text-slate-500">{activeReaction.kaomoji}</span>
              </motion.div>
            )}
          </AnimatePresence>

          <AnimatePresence>
            {isListening && interimTranscript && (
              <motion.div
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: 4 }}
                className="px-3.5 py-1.5 bg-white/95 backdrop-blur-md border border-slate-200 text-slate-700 rounded-full text-xs flex items-center gap-2 shadow-md pointer-events-auto"
              >
                <Mic className="w-3.5 h-3.5 text-rose-500 animate-pulse" />
                <span className="truncate max-w-xs">"{interimTranscript}"</span>
              </motion.div>
            )}
          </AnimatePresence>

          {isThinking && (
            <div className="px-3 py-1 bg-white/95 backdrop-blur-md border border-slate-200 text-slate-600 rounded-full text-xs flex items-center gap-1.5 shadow-sm pointer-events-auto">
              <div className="w-1.5 h-1.5 rounded-full bg-slate-600 animate-ping" />
              <span>Thinking...</span>
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <div
      id="chat-hud"
      className="absolute inset-x-0 bottom-[calc(5.25rem+env(safe-area-inset-bottom))] sm:bottom-24 px-3 sm:px-6 max-w-md sm:max-w-xl lg:max-w-2xl mx-auto pointer-events-none flex flex-col items-center gap-2 z-20"
    >
      {/* Real-time Hands-Free Voice Call Status Pill */}
      {isLiveVoiceCallActive && (
        <motion.div
          initial={{ opacity: 0, y: -8, scale: 0.95 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: -8, scale: 0.95 }}
          className="px-3.5 py-1.5 rounded-full bg-black/80 backdrop-blur-xl border border-cyan-400/50 text-cyan-300 text-xs font-mono flex items-center gap-2 shadow-[0_0_20px_rgba(34,211,238,0.25)] pointer-events-auto"
        >
          <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
          <span className="font-bold tracking-wider text-[10px]">LIVE CALL</span>
          <span className="text-white/30">•</span>
          <span className="font-mono text-[11px] font-bold text-cyan-100 bg-cyan-950/60 px-1.5 py-0.5 rounded-md border border-cyan-500/30">
            {formatCallDuration(liveCallDuration)}
          </span>
          <span className="text-white/30">•</span>
          <div className="flex items-end gap-0.5 h-2.5">
            {audioLevels.map((h, i) => (
              <div
                key={i}
                style={{ height: `${isTalking || isListening ? h : 20}%` }}
                className="w-0.5 bg-cyan-400 rounded-full transition-all duration-75"
              />
            ))}
          </div>
        </motion.div>
      )}

      {/* Real-time Word-Triggered Live Reaction Floating Banner */}
      <AnimatePresence>
        {activeReaction && (
          <motion.div
            key={activeReaction.id}
            initial={{ opacity: 0, y: -10, scale: 0.9 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.9 }}
            transition={{ type: 'spring', stiffness: 400, damping: 25 }}
            className="px-3.5 py-1.5 rounded-full backdrop-blur-xl bg-black/80 border shadow-2xl flex items-center gap-2 pointer-events-auto"
            style={{ borderColor: `${activeReaction.color}66` }}
          >
            <span className="text-base animate-bounce">{activeReaction.badgeEmoji}</span>
            <span className="text-xs font-semibold text-white tracking-wide">
              {activeReaction.badgeLabel}
            </span>
            <span
              className="text-xs font-mono font-bold px-1.5 py-0.5 rounded-md bg-white/10"
              style={{ color: activeReaction.color }}
            >
              {activeReaction.kaomoji}
            </span>
            <span className="text-[10px] text-white/40 font-mono">
              {activeReaction.source === 'user' ? '✨ auto-react' : '💬 companion'}
            </span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live Speaking Subtitle / Speech Bubble (Compact, Auto-fading, Dismissible) */}
      <AnimatePresence>
        {lastMessage && isSubtitleVisible && (
          <motion.div
            key={lastMessage.id}
            initial={{ opacity: 0, y: 8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.97 }}
            transition={{ duration: 0.25 }}
            className="w-full bg-black/60 backdrop-blur-xl border border-white/10 shadow-xl rounded-xl px-3.5 py-2 text-white pointer-events-auto relative group"
          >
            {/* Header / Dismiss */}
            <div className="flex items-center justify-between gap-2 mb-0.5">
              <div className="flex items-center gap-1.5">
                <div
                  className={`w-1.5 h-1.5 rounded-full ${
                    isTalking
                      ? 'bg-cyan-400 animate-pulse shadow-[0_0_6px_#22d3ee]'
                      : 'bg-emerald-400'
                  }`}
                />
                <span className="text-[11px] font-semibold text-white/80">
                  {lastMessage.sender === 'waifu' ? 'Companion' : 'You'}
                </span>
                <span className={`text-[10px] font-mono ${badge.color}`}>• {badge.label}</span>
              </div>

              <button
                onClick={() => setIsSubtitleVisible(false)}
                title="Dismiss Subtitle"
                className="text-white/40 hover:text-white text-[10px] font-mono px-1 rounded transition cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Spoken Text & Image */}
            <div className="flex items-start gap-2.5">
              {lastMessage.image && (
                <img
                  src={lastMessage.image}
                  alt="Snapshot"
                  className="w-12 h-12 rounded-lg object-cover border border-cyan-400/40 shadow-sm flex-shrink-0 mt-0.5"
                />
              )}
              <div className="flex-1 min-w-0">
                <p className="text-xs sm:text-sm text-white/90 leading-snug">
                  "{lastMessage.text}"
                  {lastMessage.action && (
                    <span className="text-[11px] text-white/50 italic ml-1.5 font-serif">
                      ({lastMessage.action})
                    </span>
                  )}
                </p>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Live Voice Input Transcription */}
      <AnimatePresence>
        {isListening && interimTranscript && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 4 }}
            className="px-3.5 py-1 bg-black/80 backdrop-blur-md border border-cyan-400/30 text-white rounded-full text-[11px] font-mono flex items-center gap-2 shadow-md pointer-events-auto"
          >
            <Mic className="w-3 h-3 text-cyan-400 animate-pulse" />
            <span className="truncate max-w-xs">"{interimTranscript}"</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Thinking Indicator */}
      {isThinking && (
        <div className="px-3 py-1 bg-black/70 backdrop-blur-md border border-white/10 text-white/80 rounded-full text-[11px] font-mono flex items-center gap-1.5 shadow-md pointer-events-auto">
          <div className="w-1.5 h-1.5 rounded-full bg-cyan-400 animate-ping" />
          <span>Thinking...</span>
        </div>
      )}
    </div>
  );
};
