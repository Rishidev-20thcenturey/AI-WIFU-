import { VisemeType } from '../types';

class AudioEngine {
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private highPassFilter: BiquadFilterNode | null = null;
  private vocalPresenceFilter: BiquadFilterNode | null = null;
  private airFilter: BiquadFilterNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private masterGain: GainNode | null = null;
  private currentSource: AudioBufferSourceNode | null = null;
  private isMuted: boolean = false;
  private animationFrameId: number | null = null;
  private audioBufferCache = new Map<string, AudioBuffer>();
  private spectrumListeners = new Set<(freqData: Uint8Array, volume: number) => void>();

  constructor() {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.getVoices();
      if (window.speechSynthesis.onvoiceschanged !== undefined) {
        window.speechSynthesis.onvoiceschanged = () => {
          window.speechSynthesis.getVoices();
        };
      }
    }
  }

  private initContext() {
    if (!this.audioCtx) {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.audioCtx = new AudioContextClass();

      // Master Gain
      this.masterGain = this.audioCtx.createGain();
      this.masterGain.gain.setValueAtTime(1.0, this.audioCtx.currentTime);

      // Studio Vocal Equalizer Chain
      // 1. High Pass Filter to remove low-frequency rumble & plosives
      this.highPassFilter = this.audioCtx.createBiquadFilter();
      this.highPassFilter.type = 'highpass';
      this.highPassFilter.frequency.setValueAtTime(85, this.audioCtx.currentTime);

      // 2. Anime Vocal Presence Peaking EQ (3.2 kHz boost for bright, crisp anime voice)
      this.vocalPresenceFilter = this.audioCtx.createBiquadFilter();
      this.vocalPresenceFilter.type = 'peaking';
      this.vocalPresenceFilter.frequency.setValueAtTime(3200, this.audioCtx.currentTime);
      this.vocalPresenceFilter.Q.setValueAtTime(1.2, this.audioCtx.currentTime);
      this.vocalPresenceFilter.gain.setValueAtTime(2.5, this.audioCtx.currentTime);

      // 3. Air High Shelf (8 kHz sparkle)
      this.airFilter = this.audioCtx.createBiquadFilter();
      this.airFilter.type = 'highshelf';
      this.airFilter.frequency.setValueAtTime(8000, this.audioCtx.currentTime);
      this.airFilter.gain.setValueAtTime(1.5, this.audioCtx.currentTime);

      // 4. Dynamics Compressor for smooth vocal level
      this.compressor = this.audioCtx.createDynamicsCompressor();
      this.compressor.threshold.setValueAtTime(-24, this.audioCtx.currentTime);
      this.compressor.knee.setValueAtTime(8, this.audioCtx.currentTime);
      this.compressor.ratio.setValueAtTime(3.5, this.audioCtx.currentTime);
      this.compressor.attack.setValueAtTime(0.003, this.audioCtx.currentTime);
      this.compressor.release.setValueAtTime(0.25, this.audioCtx.currentTime);

      // 5. Spectrum Analyser
      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 256;
      this.analyser.smoothingTimeConstant = 0.82;

      // Connect filter chain: Input -> HighPass -> VocalPresence -> Air -> Compressor -> Analyser -> MasterGain -> Destination
      this.highPassFilter.connect(this.vocalPresenceFilter);
      this.vocalPresenceFilter.connect(this.airFilter);
      this.airFilter.connect(this.compressor);
      this.compressor.connect(this.analyser);
      this.analyser.connect(this.masterGain);
      this.masterGain.connect(this.audioCtx.destination);
    }

    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }
  }

  // Configure custom dynamic vocal acoustics based on companion archetype
  public setAcousticProfile(profile?: string) {
    this.initContext();
    if (!this.audioCtx || !this.vocalPresenceFilter || !this.airFilter || !this.highPassFilter) return;

    const now = this.audioCtx.currentTime;
    if (profile === 'angelic_shrine') {
      // Celestial shrine maiden: Smooth, high-shine air sparkle (9.5kHz), warm serene presence, crystal highs
      this.highPassFilter.frequency.setTargetAtTime(95, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(2800, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(0.9, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(1.8, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(9500, now, 0.05);
      this.airFilter.gain.setTargetAtTime(3.2, now, 0.05); // Celestial heavenly air shimmer
    } else if (profile === 'tsundere_cat') {
      // Tsundere cat: Sharp high presence for lively feisty anime nyas
      this.highPassFilter.frequency.setTargetAtTime(110, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(3500, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(1.4, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(3.2, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(8000, now, 0.05);
      this.airFilter.gain.setTargetAtTime(1.8, now, 0.05);
    } else if (profile === 'mature_actress') {
      // Mature elegant actress: Warm velvet lows, subtle presence, intimate close proximity
      this.highPassFilter.frequency.setTargetAtTime(75, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(2200, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(1.0, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(1.5, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(7500, now, 0.05);
      this.airFilter.gain.setTargetAtTime(1.0, now, 0.05);
    } else if (profile === 'cyber_maid') {
      // Cyber maid: Crisp, energetic, high clarity
      this.highPassFilter.frequency.setTargetAtTime(90, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(3300, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(1.2, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(2.8, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(8500, now, 0.05);
      this.airFilter.gain.setTargetAtTime(2.0, now, 0.05);
    } else if (profile === 'sweet_kouhai') {
      // Sweet kouhai: High-frequency cuteness, bright overtone
      this.highPassFilter.frequency.setTargetAtTime(120, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(3800, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(1.3, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(3.0, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(9000, now, 0.05);
      this.airFilter.gain.setTargetAtTime(2.2, now, 0.05);
    } else {
      // Default Hologram Idol
      this.highPassFilter.frequency.setTargetAtTime(85, now, 0.05);
      this.vocalPresenceFilter.frequency.setTargetAtTime(3200, now, 0.05);
      this.vocalPresenceFilter.Q.setTargetAtTime(1.2, now, 0.05);
      this.vocalPresenceFilter.gain.setTargetAtTime(2.5, now, 0.05);
      this.airFilter.frequency.setTargetAtTime(8000, now, 0.05);
      this.airFilter.gain.setTargetAtTime(1.5, now, 0.05);
    }
  }

  private currentSessionId: number = 0;
  private pendingSpeakTimeout: number | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;

  public setMuted(muted: boolean) {
    this.isMuted = muted;
    if (this.masterGain && this.audioCtx) {
      this.masterGain.gain.setValueAtTime(muted ? 0 : 1, this.audioCtx.currentTime);
    }
    if (muted) {
      this.stopPlayback();
    }
  }

  public isContextRunning(): boolean {
    return !!this.audioCtx && this.audioCtx.state === 'running';
  }

  public addSpectrumListener(cb: (freqData: Uint8Array, volume: number) => void) {
    this.spectrumListeners.add(cb);
    return () => {
      this.spectrumListeners.delete(cb);
    };
  }

  // Play procedural cute anime sound effects
  public playSoundEffect(
    type: 'headpat' | 'blush' | 'pout' | 'heart' | 'alert' | 'levelup' | 'camera' | 'knock' | 'poke' | 'giggle' | 'ready'
  ) {
    if (this.isMuted) return;
    try {
      this.initContext();
      if (!this.audioCtx) return;

      const ctx = this.audioCtx;
      const now = ctx.currentTime;

      if (type === 'ready') {
        // Soft friendly double-ping indicating mic is ready to listen
        [880, 1174.66].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + idx * 0.07);
          gain.gain.setValueAtTime(0.06, now + idx * 0.07);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.07 + 0.14);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.07);
          osc.stop(now + idx * 0.07 + 0.15);
        });
      } else if (type === 'knock') {
        // Crisp physical capsule glass knock
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(820, now);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.08);
        gain.gain.setValueAtTime(0.22, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.09);
      } else if (type === 'poke') {
        // Cute bouncy boing poke
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, now);
        osc.frequency.exponentialRampToValueAtTime(850, now + 0.06);
        osc.frequency.exponentialRampToValueAtTime(620, now + 0.14);
        gain.gain.setValueAtTime(0.12, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.15);
      } else if (type === 'giggle') {
        // Cute cheerful double note
        [783.99, 1046.5].forEach((f, idx) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + idx * 0.08);
          gain.gain.setValueAtTime(0.08, now + idx * 0.08);
          gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.08 + 0.12);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + idx * 0.08);
          osc.stop(now + idx * 0.08 + 0.13);
        });
      } else if (type === 'headpat') {
        // Soft cute high harmonic purr
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.15);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'blush') {
        // Shimmering anime chime
        const freqs = [659.25, 783.99, 987.77, 1318.51];
        freqs.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(f, now + i * 0.04);
          gain.gain.setValueAtTime(0.06, now + i * 0.04);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.04 + 0.3);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.04);
          osc.stop(now + i * 0.04 + 0.35);
        });
      } else if (type === 'pout') {
        // Cute comic descending boing
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(220, now + 0.18);
        gain.gain.setValueAtTime(0.1, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.2);
      } else if (type === 'heart' || type === 'levelup') {
        // Joyful ascending arpeggio
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((f, i) => {
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(f, now + i * 0.06);
          gain.gain.setValueAtTime(0.08, now + i * 0.06);
          gain.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.25);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(now + i * 0.06);
          osc.stop(now + i * 0.06 + 0.3);
        });
      } else if (type === 'camera') {
        // Shutter click
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'square';
        osc.frequency.setValueAtTime(1200, now);
        osc.frequency.setValueAtTime(800, now + 0.04);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.1);
      }
    } catch (err) {
      console.warn('SFX playback error:', err);
    }
  }

  // Play studio AI audio buffer through the vocal enhancement equalizer graph
  public playAudioBuffer(
    buffer: AudioBuffer,
    onVisemeUpdate: (viseme: VisemeType, openness: number) => void,
    onEnd: () => void
  ) {
    this.stopPlayback();
    if (this.isMuted) {
      onEnd();
      return;
    }
    this.initContext();
    if (!this.audioCtx || !this.highPassFilter || !this.analyser) {
      onEnd();
      return;
    }
    if (this.audioCtx.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    const thisSession = ++this.currentSessionId;

    const source = this.audioCtx.createBufferSource();
    source.buffer = buffer;

    // Connect into the studio equalizer pipeline
    source.connect(this.highPassFilter);
    this.currentSource = source;

    const dataArray = new Uint8Array(this.analyser.frequencyBinCount);

    const updateLipSync = () => {
      if (this.currentSessionId !== thisSession || !this.analyser) return;
      this.analyser.getByteFrequencyData(dataArray);

      // Compute spectral bands for accurate Japanese vowel visemes
      let sum = 0;
      let lowSum = 0; // ~100Hz - 800Hz (Vowels: O, U)
      let midSum = 0; // ~800Hz - 2500Hz (Vowels: A, E)
      let highSum = 0; // ~2500Hz - 6000Hz (Vowels: I, Sibilants)

      for (let i = 0; i < dataArray.length; i++) {
        sum += dataArray[i];
        if (i < 8) lowSum += dataArray[i];
        else if (i < 26) midSum += dataArray[i];
        else highSum += dataArray[i];
      }

      const avg = sum / dataArray.length;
      const normalizedVol = Math.min(1, avg / 120);

      // Notify spectrum waveform visualizers
      this.spectrumListeners.forEach((listener) => listener(dataArray, normalizedVol));

      // Calculate mouth openness
      const openness = Math.min(1, Math.max(0, (avg - 12) / 65));

      let viseme: VisemeType = 'rest';
      if (openness > 0.08) {
        if (lowSum > midSum * 1.15 && lowSum > highSum) {
          viseme = openness > 0.6 ? 'ou' : 'oh';
        } else if (highSum > midSum * 1.1) {
          viseme = 'ee';
        } else if (midSum > lowSum && midSum > highSum) {
          viseme = openness > 0.5 ? 'aa' : 'ih';
        } else {
          viseme = 'aa';
        }
      }

      onVisemeUpdate(viseme, openness);

      this.animationFrameId = requestAnimationFrame(updateLipSync);
    };

    source.onended = () => {
      if (this.currentSessionId === thisSession) {
        if (this.animationFrameId) cancelAnimationFrame(this.animationFrameId);
        this.currentSource = null;
        onVisemeUpdate('rest', 0);
        this.spectrumListeners.forEach((listener) => listener(new Uint8Array(128), 0));
        onEnd();
      }
    };

    source.start(0);
    this.animationFrameId = requestAnimationFrame(updateLipSync);
  }

  // Enhanced Speech Synthesis fallback with neural voice selection & smooth cadence
  public speakWithWebSpeech(
    text: string,
    pitch: number = 1.25,
    rate: number = 1.05,
    onVisemeUpdate: (viseme: VisemeType, openness: number) => void,
    onEnd: () => void
  ) {
    this.stopPlayback();
    if (this.isMuted || !('speechSynthesis' in window)) {
      onEnd();
      return;
    }

    const thisSession = ++this.currentSessionId;

    // Clean text of bracket tags, markdown asterisks, kaomojis, stammers, elongated cries, and emojis
    const cleanText = text
      .replace(/\[(?:emotion|action|viseme|mood|pose):[^\]]*\]/gi, '')
      .replace(/\[.*?\]/g, '')
      .replace(/\*.*?\*/g, '')
      .replace(/https?:\/\/\S+/gi, '')
      .replace(/[\(（][^\w\u3040-\u30ff\u4e00-\u9faf]*[\)）][\/\\]?/g, '')
      .replace(/[\(（][^a-zA-Z0-9\u3040-\u30ff\u4e00-\u9faf]{2,}.*?[\)）][\/\\]?/g, '')
      .replace(/[><^][\/\\_-]{2,}[><^]/g, '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\b([A-Za-z])-\1([a-zA-Z]*)/g, '$1$2')
      .replace(/\b([A-Za-z])-\1\b/gi, '$1')
      .replace(/kyaa+/gi, 'Kyah!')
      .replace(/ehehe+/gi, 'Hehe,')
      .replace(/ahaha+/gi, 'Haha,')
      .replace(/mou+/gi, 'Moh,')
      .replace(/nyan+/gi, 'nyan')
      .replace(/nyaa+/gi, 'nyah')
      .replace(/([a-zA-Z])\1{3,}/g, '$1$1')
      .replace(/~+/g, ',')
      .replace(/\s+/g, ' ')
      .trim();

    if (!cleanText) {
      onEnd();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(cleanText);
    // Clamp pitch and rate to natural ranges so mobile/Android TTS engines never sound metallic or distorted
    utterance.pitch = Math.min(1.18, Math.max(0.85, pitch));
    utterance.rate = Math.min(1.25, Math.max(0.85, rate));

    // Match voice language to spoken text so English dialogue is never read with a mismatched language pack
    const hasJapaneseChars = /[\u3040-\u30ff\u4e00-\u9faf]/.test(cleanText);
    const voices = window.speechSynthesis.getVoices();
    const rankedVoice = hasJapaneseChars
      ? voices.find((v) => v.lang.toLowerCase().startsWith('ja')) ||
        voices.find((v) => v.name.includes('Kyoko') || v.name.includes('Ayumi')) ||
        voices[0]
      : voices.find((v) => v.lang.toLowerCase().startsWith('en') && v.name.includes('Google') && v.name.includes('Female')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en') && v.name.includes('Natural') && v.name.includes('Female')) ||
        voices.find((v) => v.name.includes('Google US English') || v.name.includes('Google UK English Female')) ||
        voices.find((v) => v.name.includes('Samantha') || v.name.includes('Victoria') || v.name.includes('Karen') || v.name.includes('Zira')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en') && (v.name.toLowerCase().includes('female') || v.name.toLowerCase().includes('woman'))) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('en-us') || v.lang.toLowerCase().startsWith('en-gb') || v.lang.toLowerCase().startsWith('en')) ||
        voices[0];

    if (rankedVoice) {
      utterance.voice = rankedVoice;
      utterance.lang = rankedVoice.lang;
    }

    let intervalId: number | null = null;
    const visemes: VisemeType[] = ['aa', 'ih', 'ee', 'oh', 'ou', 'smile'];

    utterance.onstart = () => {
      if (this.currentSessionId !== thisSession) {
        window.speechSynthesis.cancel();
        return;
      }
      let counter = 0;
      intervalId = window.setInterval(() => {
        if (this.currentSessionId !== thisSession) {
          if (intervalId) clearInterval(intervalId);
          return;
        }
        counter++;
        const openness = 0.35 + Math.sin(counter * 0.65) * 0.4 + Math.random() * 0.2;
        const currentViseme = visemes[Math.floor(Math.random() * visemes.length)];
        onVisemeUpdate(currentViseme, Math.max(0.15, Math.min(1, openness)));
      }, 70);
    };

    const cleanup = () => {
      if (intervalId) clearInterval(intervalId);
      if (this.activeUtterance === utterance) {
        this.activeUtterance = null;
      }
      if (this.currentSessionId === thisSession) {
        onVisemeUpdate('rest', 0);
        onEnd();
      }
    };

    utterance.onend = cleanup;
    utterance.onerror = cleanup;

    this.activeUtterance = utterance;

    // Small delay ensures window.speechSynthesis.cancel() has completed before new utterance begins
    this.pendingSpeakTimeout = window.setTimeout(() => {
      if (this.currentSessionId === thisSession && 'speechSynthesis' in window) {
        window.speechSynthesis.speak(utterance);
      }
    }, 50);
  }

  public stopPlayback() {
    this.currentSessionId++;
    if (this.pendingSpeakTimeout) {
      clearTimeout(this.pendingSpeakTimeout);
      this.pendingSpeakTimeout = null;
    }
    if (this.activeUtterance) {
      this.activeUtterance.onstart = null;
      this.activeUtterance.onend = null;
      this.activeUtterance.onerror = null;
      this.activeUtterance = null;
    }
    if (this.animationFrameId) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
    if (this.currentSource) {
      try {
        this.currentSource.onended = null;
        this.currentSource.stop();
        this.currentSource.disconnect();
      } catch {
        // ignore already stopped
      }
      this.currentSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
  }

  // Parse standard RIFF/WAV header directly when browser decodeAudioData rejects or audioCtx wasn't ready
  private parseWavPcm(bytes: Uint8Array): AudioBuffer | null {
    if (!this.audioCtx || bytes.byteLength < 44) return null;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    // 'RIFF' and 'WAVE'
    if (view.getUint32(0, false) !== 0x52494646 || view.getUint32(8, false) !== 0x57415645) {
      return null;
    }

    let offset = 12;
    let audioFormat = 1;
    let numChannels = 1;
    let wavSampleRate = 24000;
    let bitsPerSample = 16;
    let dataOffset = -1;
    let dataSize = 0;

    while (offset + 8 <= bytes.byteLength) {
      const chunkId = view.getUint32(offset, false);
      const chunkSize = view.getUint32(offset + 4, true);
      const payloadStart = offset + 8;

      if (chunkId === 0x666d7420 && chunkSize >= 16 && payloadStart + 16 <= bytes.byteLength) {
        // 'fmt '
        audioFormat = view.getUint16(payloadStart, true);
        numChannels = Math.max(1, view.getUint16(payloadStart + 2, true));
        wavSampleRate = view.getUint32(payloadStart + 4, true) || 24000;
        bitsPerSample = view.getUint16(payloadStart + 14, true);
      } else if (chunkId === 0x64617461) {
        // 'data'
        dataOffset = payloadStart;
        dataSize = Math.min(chunkSize === 0xffffffff ? bytes.byteLength - payloadStart : chunkSize, bytes.byteLength - payloadStart);
        break;
      }
      offset = payloadStart + chunkSize + (chunkSize & 1);
    }

    if (dataOffset < 0 || dataSize <= 0) return null;
    // Only parse uncompressed PCM (1) or IEEE float (3); never misinterpret compressed codecs as raw PCM
    if (audioFormat !== 1 && audioFormat !== 3) return null;
    if (bitsPerSample !== 16 && bitsPerSample !== 24 && bitsPerSample !== 32) return null;

    const bytesPerSample = bitsPerSample / 8;
    const frameCount = Math.floor(dataSize / (bytesPerSample * numChannels));
    if (frameCount <= 0) return null;

    const audioBuffer = this.audioCtx.createBuffer(numChannels, frameCount, wavSampleRate);
    for (let ch = 0; ch < numChannels; ch++) {
      const channelData = audioBuffer.getChannelData(ch);
      for (let i = 0; i < frameCount; i++) {
        const pos = dataOffset + (i * numChannels + ch) * bytesPerSample;
        if (bitsPerSample === 16) {
          channelData[i] = view.getInt16(pos, true) / 32768.0;
        } else if (bitsPerSample === 24) {
          let val = bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16);
          if (val & 0x800000) val |= ~0xffffff;
          channelData[i] = val / 8388608.0;
        } else if (audioFormat === 3) {
          channelData[i] = Math.max(-1, Math.min(1, view.getFloat32(pos, true)));
        } else {
          channelData[i] = view.getInt32(pos, true) / 2147483648.0;
        }
      }
    }
    return audioBuffer;
  }

  // Convert base64 WAV / container / raw PCM audio string from Gemini TTS to an AudioBuffer safely
  public async decodeBase64ToBuffer(
    base64Data: string,
    sampleRate: number = 24000,
    mimeType?: string | null
  ): Promise<AudioBuffer | null> {
    try {
      this.initContext();
      if (!this.audioCtx) return null;
      if (this.audioCtx.state === 'suspended') {
        await this.audioCtx.resume().catch(() => {});
      }

      const cleanBase64 = base64Data.replace(/^data:[^;]+;base64,/, '').replace(/\s+/g, '');
      if (!cleanBase64) return null;

      // Check fast cache
      const cacheKey = `${mimeType || ''}:${sampleRate}:${cleanBase64.slice(0, 64)}:${cleanBase64.length}`;
      if (this.audioBufferCache.has(cacheKey)) {
        return this.audioBufferCache.get(cacheKey)!;
      }

      const binaryString = atob(cleanBase64);
      const len = binaryString.length;
      if (len < 4) return null;

      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      let audioBuffer: AudioBuffer | null = null;

      // Parse sample rate from mimeType if specified (e.g. audio/pcm;rate=24000)
      let effectiveRate = sampleRate;
      if (mimeType) {
        const rateMatch = mimeType.match(/rate=(\d+)/i);
        if (rateMatch) {
          const parsed = parseInt(rateMatch[1], 10);
          if (Number.isFinite(parsed) && parsed >= 8000 && parsed <= 96000) {
            effectiveRate = parsed;
          }
        }
      }

      // Detect containerized audio signatures so we NEVER feed compressed bytes into raw PCM decoding
      const isWav = len >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46; // RIFF
      const isMp3 = len >= 3 && ((bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) || (bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0));
      const isOgg = len >= 4 && bytes[0] === 0x4f && bytes[1] === 0x67 && bytes[2] === 0x67 && bytes[3] === 0x53; // OggS
      const isFlac = len >= 4 && bytes[0] === 0x66 && bytes[1] === 0x4c && bytes[2] === 0x61 && bytes[3] === 0x43; // fLaC
      const isWebm = len >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3; // EBML
      const isMp4 = len >= 8 && bytes[4] === 0x66 && bytes[5] === 0x74 && bytes[6] === 0x79 && bytes[7] === 0x70; // ftyp
      const hasContainerSignature = isWav || isMp3 || isOgg || isFlac || isWebm || isMp4;

      const lowerMime = (mimeType || '').toLowerCase();
      const isExplicitContainerMime =
        lowerMime.includes('wav') ||
        lowerMime.includes('mp3') ||
        lowerMime.includes('mpeg') ||
        lowerMime.includes('ogg') ||
        lowerMime.includes('opus') ||
        lowerMime.includes('webm') ||
        lowerMime.includes('mp4') ||
        lowerMime.includes('aac') ||
        lowerMime.includes('flac');

      if (hasContainerSignature || isExplicitContainerMime) {
        try {
          const bufferCopy = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
          audioBuffer = await this.audioCtx.decodeAudioData(bufferCopy);
        } catch {
          audioBuffer = isWav ? this.parseWavPcm(bytes) : null;
        }
        // IMPORTANT: Do NOT fall through to raw PCM on unrecognized/failed containers — returning null
        // triggers clean WebSpeech fallback instead of deafening static noise.
        if (!audioBuffer) {
          return null;
        }
      } else {
        // Headerless raw 16-bit PCM (e.g. audio/pcm or audio/l16)
        const sampleCount = Math.floor(len / 2);
        if (sampleCount > 0) {
          const dataView = new DataView(bytes.buffer, bytes.byteOffset, sampleCount * 2);

          // Check waveform smoothness in little-endian vs big-endian to avoid endian-swapped screech
          const checkSamples = Math.min(sampleCount - 1, 512);
          let diffLE = 0;
          let diffBE = 0;
          for (let i = 0; i < checkSamples; i++) {
            diffLE += Math.abs(dataView.getInt16(i * 2 + 2, true) - dataView.getInt16(i * 2, true));
            diffBE += Math.abs(dataView.getInt16(i * 2 + 2, false) - dataView.getInt16(i * 2, false));
          }
          const useLittleEndian = diffLE <= diffBE;

          const float32 = new Float32Array(sampleCount);
          for (let i = 0; i < sampleCount; i++) {
            const int16 = dataView.getInt16(i * 2, useLittleEndian);
            float32[i] = int16 / 32768.0;
          }

          audioBuffer = this.audioCtx.createBuffer(1, float32.length, effectiveRate);
          audioBuffer.getChannelData(0).set(float32);
        }
      }

      if (audioBuffer) {
        if (this.audioBufferCache.size > 30) {
          const firstKey = this.audioBufferCache.keys().next().value;
          if (firstKey) this.audioBufferCache.delete(firstKey);
        }
        this.audioBufferCache.set(cacheKey, audioBuffer);
      }

      return audioBuffer;
    } catch (err) {
      console.warn('Failed to decode base64 audio:', err);
      return null;
    }
  }
}

export const audioEngine = new AudioEngine();
