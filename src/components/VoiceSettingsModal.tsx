import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { X, Volume2, Mic, Sparkles, Radio, Check, Play, Sliders, Waves } from 'lucide-react';
import { CharacterPreset, VoiceSettings } from '../types';
import { audioEngine } from '../services/audioEngine';
import { requestGeminiTTS } from '../services/geminiService';

interface VoiceSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  selectedCharacter: CharacterPreset;
  voiceSettings: VoiceSettings;
  onChangeVoiceSettings: (settings: Partial<VoiceSettings>) => void;
  isLiveVoiceCallActive: boolean;
  onToggleLiveVoiceCall: () => void;
}

const PREBUILT_VOICES = [
  {
    id: 'Aoede',
    name: 'Aoede (アオエデ) - Yukiko',
    description: 'Angelic, celestial, gentle, and ethereal shrine maiden voice. Heavenly soothing tone.',
    vibe: 'Angelic Shrine Maiden',
    previewText: 'Welcome home, Senpai-san. May the sacred winds bring quiet warmth and celestial peace to your heart.',
  },
  {
    id: 'Zephyr',
    name: 'Zephyr (ゼファー) - Kira',
    description: 'Feisty, sharp, playful tsundere catgirl voice with high-presence anime bite.',
    vibe: 'Tsundere Catgirl',
    previewText: "H-Hmph! It is not like I was waiting for you or anything, b-baka!",
  },
  {
    id: 'Kore',
    name: 'Kore (コエ) - Sybran',
    description: 'Vibrant, sweet, bright holographic idol tone. Sparkly and musical.',
    vibe: 'Hologram Idol',
    previewText: 'Master! I am always here to play music and dance inside your capsule!',
  },
  {
    id: 'Fenrir',
    name: 'Fenrir (フェンリル) - Mai',
    description: 'Composed, elegant, mature, and playfully teasing senior actress tone.',
    vibe: 'Mature Kuudere',
    previewText: "Senpai, don't look away. You were thinking something indecent again, weren't you?",
  },
  {
    id: 'Leda',
    name: 'Leda (レダ) - Aoi',
    description: 'Crisp, cheerful, devoted cyber maid cadence with bright anime clarity.',
    vibe: 'Devoted Cyber Maid',
    previewText: 'Welcome back, Master! Aoi is fully charged and ready to assist you today!',
  },
  {
    id: 'Puck',
    name: 'Puck (パック) - Sakura',
    description: 'Bubbly, youthful, sweet, and giggly childhood friend tone.',
    vibe: 'Sweet Kouhai',
    previewText: 'Senpai~! Look look, I learned a new recipe today! Want to taste test with me?',
  },
];

export const VoiceSettingsModal: React.FC<VoiceSettingsModalProps> = ({
  isOpen,
  onClose,
  selectedCharacter,
  voiceSettings,
  onChangeVoiceSettings,
  isLiveVoiceCallActive,
  onToggleLiveVoiceCall,
}) => {
  const [isPlayingPreview, setIsPlayingPreview] = useState<string | null>(null);

  const handleTestVoice = async (voiceId: string, previewText: string) => {
    setIsPlayingPreview(voiceId);
    audioEngine.playSoundEffect('giggle');

    try {
      const res = await requestGeminiTTS(previewText, voiceId, 'happy');
      if (res.audioBase64) {
        const buffer = await audioEngine.decodeBase64ToBuffer(res.audioBase64, res.sampleRate, res.mimeType);
        if (buffer) {
          audioEngine.playAudioBuffer(
            buffer,
            () => {},
            () => setIsPlayingPreview(null)
          );
          return;
        }
      }

      // Fallback
      audioEngine.speakWithWebSpeech(
        previewText,
        voiceSettings.pitch,
        voiceSettings.speed,
        () => {},
        () => setIsPlayingPreview(null)
      );
    } catch {
      setIsPlayingPreview(null);
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        id="voice-settings-modal"
        className="fixed inset-0 z-50 flex items-center justify-center p-2.5 sm:p-4 lg:p-6 bg-black/80 backdrop-blur-md"
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.94, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.94, y: 15 }}
          className="relative w-full max-w-xl lg:max-w-2xl cyber-panel-glow border-cyan-500/40 rounded-2xl sm:rounded-3xl p-4 sm:p-6 text-white shadow-2xl overflow-hidden flex flex-col max-h-[90dvh]"
        >
          {/* Header */}
          <div className="flex items-center justify-between border-b border-cyan-500/20 pb-4 mb-5">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-cyan-500/10 border border-cyan-500/30 rounded-2xl text-cyan-400">
                <Waves className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-lg font-bold tracking-tight text-white flex items-center gap-2">
                  <span className="font-mono text-cyan-200">AI VOICE MATRIX 2099</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 text-cyan-300 font-mono border border-cyan-500/30">
                    24kHz HD
                  </span>
                </h2>
                <p className="text-xs text-cyan-300/60 font-mono">
                  Configure neural voice models, acoustic filtering, and hands-free call interaction.
                </p>
              </div>
            </div>
            <button
              onClick={onClose}
              className="p-2 text-cyan-400/60 hover:text-cyan-300 hover:bg-cyan-950/40 rounded-xl transition cursor-pointer border border-transparent hover:border-cyan-500/30"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="overflow-y-auto pr-1 space-y-6 scrollbar-thin">
            {/* Real-time Hands-Free Call Mode Banner */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-cyan-950/40 via-blue-950/30 to-purple-950/40 border border-cyan-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
              <div className="flex items-center gap-3">
                <div
                  className={`p-3 rounded-2xl border shrink-0 ${
                    isLiveVoiceCallActive
                      ? 'bg-cyan-500 text-black border-cyan-300 shadow-[0_0_15px_#22d3ee]'
                      : 'bg-white/5 text-white/70 border-white/10'
                  }`}
                >
                  <Radio className={`w-5 h-5 ${isLiveVoiceCallActive ? 'animate-pulse' : ''}`} />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white flex flex-wrap items-center gap-2">
                    <span>Hands-Free Real-Time Voice Call</span>
                    {isLiveVoiceCallActive && (
                      <span className="text-[10px] font-mono px-2 py-0.5 bg-emerald-500/20 text-emerald-300 rounded-full border border-emerald-500/30 animate-pulse">
                        LIVE CALL
                      </span>
                    )}
                  </h3>
                  <p className="text-xs text-white/60">
                    Seamless 2-way live talk. Waifu automatically listens, speaks, and replies.
                  </p>
                </div>
              </div>
              <button
                onClick={onToggleLiveVoiceCall}
                className={`px-4 py-2.5 sm:py-2 rounded-xl text-xs font-bold transition cursor-pointer active:scale-95 whitespace-nowrap shrink-0 ${
                  isLiveVoiceCallActive
                    ? 'bg-rose-500 hover:bg-rose-600 text-white shadow-lg'
                    : 'bg-cyan-400 hover:bg-cyan-300 text-black shadow-lg shadow-cyan-500/20'
                }`}
              >
                {isLiveVoiceCallActive ? 'End Live Call' : 'Start Live Call'}
              </button>
            </div>

            {/* Voice Model Selection Grid */}
            <div>
              <div className="flex items-center justify-between mb-3">
                <label className="text-xs font-semibold uppercase tracking-wider text-white/70 flex items-center gap-1.5 font-mono">
                  <Volume2 className="w-3.5 h-3.5 text-cyan-400" />
                  <span>Select Studio AI Voice Model</span>
                </label>
                <span className="text-[11px] text-white/40 font-mono">
                  Active: {voiceSettings.geminiVoice}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {PREBUILT_VOICES.map((v) => {
                  const isSelected = voiceSettings.geminiVoice === v.id;
                  const isPreviewing = isPlayingPreview === v.id;

                  return (
                    <div
                      key={v.id}
                      onClick={() => onChangeVoiceSettings({ geminiVoice: v.id })}
                      className={`p-3.5 rounded-2xl border transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                        isSelected
                          ? 'bg-white/10 border-cyan-400/80 shadow-[0_0_12px_rgba(56,189,248,0.2)]'
                          : 'bg-white/5 border-white/10 hover:border-white/20 hover:bg-white/[0.08]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="font-bold text-sm text-white">{v.name}</span>
                            <span className="text-[10px] px-2 py-0.5 rounded-md bg-white/10 text-white/70 font-mono">
                              {v.vibe}
                            </span>
                          </div>
                          <p className="text-xs text-white/60 mt-1 leading-snug">
                            {v.description}
                          </p>
                        </div>
                        {isSelected && (
                          <div className="w-5 h-5 rounded-full bg-cyan-400 text-black flex items-center justify-center shrink-0">
                            <Check className="w-3.5 h-3.5 stroke-[3]" />
                          </div>
                        )}
                      </div>

                      <div className="flex items-center justify-between pt-2 border-t border-white/5">
                        <span className="text-[10px] font-mono text-white/40">Studio 24kHz</span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleTestVoice(v.id, v.previewText);
                          }}
                          disabled={isPreviewing}
                          className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-xs text-white flex items-center gap-1.5 transition active:scale-95 cursor-pointer font-mono"
                        >
                          <Play className={`w-3 h-3 ${isPreviewing ? 'text-cyan-400 animate-spin' : ''}`} />
                          <span>{isPreviewing ? 'Testing...' : 'Test Voice'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Vocal Customization Sliders */}
            <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-white/80 font-mono">
                <Sliders className="w-3.5 h-3.5 text-cyan-400" />
                <span>Fine-Tuning Acoustics</span>
              </div>

              {/* Pitch */}
              <div>
                <div className="flex justify-between text-xs text-white/70 mb-1.5">
                  <span>Voice Pitch / Sweetness</span>
                  <span className="font-mono text-cyan-400">{voiceSettings.pitch.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0.8"
                  max="1.5"
                  step="0.05"
                  value={voiceSettings.pitch}
                  onChange={(e) => onChangeVoiceSettings({ pitch: parseFloat(e.target.value) })}
                  className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                />
              </div>

              {/* Speed */}
              <div>
                <div className="flex justify-between text-xs text-white/70 mb-1.5">
                  <span>Speaking Speed</span>
                  <span className="font-mono text-cyan-400">{voiceSettings.speed.toFixed(2)}x</span>
                </div>
                <input
                  type="range"
                  min="0.85"
                  max="1.35"
                  step="0.05"
                  value={voiceSettings.speed}
                  onChange={(e) => onChangeVoiceSettings({ speed: parseFloat(e.target.value) })}
                  className="w-full h-1.5 bg-white/10 rounded-lg appearance-none cursor-pointer accent-cyan-400"
                />
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="pt-4 mt-5 border-t border-white/10 flex justify-end">
            <button
              onClick={onClose}
              className="px-6 py-2.5 bg-white text-black font-bold rounded-xl text-xs hover:bg-white/90 transition active:scale-95 cursor-pointer shadow-lg"
            >
              Apply Voice Matrix
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
