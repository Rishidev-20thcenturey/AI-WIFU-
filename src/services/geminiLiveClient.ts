import { VisemeType } from '../types';
import { audioEngine } from './audioEngine';

export interface LiveClientConfig {
  voiceName?: string; // Kore, Puck, Zephyr, Fenrir, Aoede
  systemInstruction?: string;
  onAudioData?: (base64Audio: string) => void;
  onTranscription?: (text: string, isUser: boolean) => void;
  onTurnComplete?: () => void;
  onViseme?: (viseme: VisemeType, openness: number) => void;
  onInterrupted?: () => void;
  onError?: (err: Error) => void;
  onConnected?: () => void;
  onDisconnected?: () => void;
}

export class GeminiLiveAudioClient {
  private ws: WebSocket | null = null;
  private inputAudioCtx: AudioContext | null = null;
  private outputAudioCtx: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private processor: ScriptProcessorNode | null = null;
  private isConnected: boolean = false;
  private isConnecting: boolean = false;
  private nextStartTime: number = 0;
  private activeSources: AudioBufferSourceNode[] = [];
  private analyser: AnalyserNode | null = null;
  private animFrameId: number | null = null;
  private connectionTimeoutId: number | null = null;
  private config: LiveClientConfig;

  constructor(config: LiveClientConfig = {}) {
    this.config = config;
  }

  public updateConfig(newConfig: Partial<LiveClientConfig>) {
    this.config = { ...this.config, ...newConfig };
  }

  public async connect(): Promise<void> {
    if (this.isConnected || this.isConnecting) return;
    this.isConnecting = true;

    try {
      // 1. Setup AudioContexts (explicitly resume for mobile Safari/Chrome & handle native hardware sample rates)
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.inputAudioCtx = new AudioCtx({ sampleRate: 16000 });
      this.outputAudioCtx = new AudioCtx({ sampleRate: 24000 });
      if (this.inputAudioCtx.state === 'suspended') {
        await this.inputAudioCtx.resume().catch(() => {});
      }
      if (this.outputAudioCtx.state === 'suspended') {
        await this.outputAudioCtx.resume().catch(() => {});
      }

      this.analyser = this.outputAudioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.4;
      this.analyser.connect(this.outputAudioCtx.destination);

      // 2. Request mic stream
      this.micStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      // 3. Connect WebSocket to backend Live API proxy
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/api/live`;
      const ws = new WebSocket(wsUrl);
      this.ws = ws;

      // Safe connection timeout guard (wait for server { ready: true })
      this.connectionTimeoutId = window.setTimeout(() => {
        if (!this.isConnected && this.isConnecting) {
          console.warn('[LiveClient] Live socket connection timeout - initiating voice fallback');
          this.cleanup();
          this.config.onError?.(new Error('Live Voice connection timed out'));
        }
      }, 7000);

      ws.onopen = () => {
        // Send initial setup config and wait for { ready: true } from server before streaming audio
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(
            JSON.stringify({
              type: 'setup',
              voiceName: this.config.voiceName || 'Kore',
              systemInstruction:
                this.config.systemInstruction ||
                'You are an expressive, loving anime companion waifu in a live voice conversation.',
            })
          );
        }
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.ready) {
            if (this.connectionTimeoutId !== null) {
              clearTimeout(this.connectionTimeoutId);
              this.connectionTimeoutId = null;
            }
            this.isConnected = true;
            this.isConnecting = false;
            this.nextStartTime = this.outputAudioCtx?.currentTime || 0;
            this.config.onConnected?.();
            this.startMicStreaming();
            this.startVisemeTracking();
            return;
          }
          if (msg.error) {
            if (this.connectionTimeoutId !== null) {
              clearTimeout(this.connectionTimeoutId);
              this.connectionTimeoutId = null;
            }
            const err = new Error(String(msg.error));
            this.cleanup();
            this.config.onError?.(err);
            return;
          }
          if (msg.audio) {
            this.config.onAudioData?.(msg.audio);
            this.playAudioChunk(msg.audio);
          }
          if (msg.interrupted) {
            this.handleInterruption();
          }
          if (msg.userTranscription) {
            this.config.onTranscription?.(msg.userTranscription, true);
          }
          if (msg.modelTranscription) {
            this.config.onTranscription?.(msg.modelTranscription, false);
          }
          if (msg.turnComplete) {
            this.config.onTurnComplete?.();
          }
        } catch (err) {
          console.warn('[LiveClient] Notice parsing message chunk:', err);
        }
      };

      ws.onerror = () => {
        if (this.connectionTimeoutId !== null) {
          clearTimeout(this.connectionTimeoutId);
          this.connectionTimeoutId = null;
        }
        console.warn('[LiveClient] Live audio channel unavailable, falling back');
        this.cleanup();
        this.config.onError?.(new Error('Live Audio WebSocket stream unavailable'));
      };

      ws.onclose = (ev) => {
        if (this.connectionTimeoutId !== null) {
          clearTimeout(this.connectionTimeoutId);
          this.connectionTimeoutId = null;
        }
        const wasConnecting = this.isConnecting && !this.isConnected;
        this.cleanup();
        if (wasConnecting) {
          this.config.onError?.(new Error(ev.reason || 'Live Voice session closed before becoming ready'));
        }
        this.config.onDisconnected?.();
      };
    } catch (err) {
      this.cleanup();
      this.isConnecting = false;
      this.config.onError?.(err instanceof Error ? err : new Error(String(err)));
    }
  }

  private startMicStreaming() {
    if (!this.inputAudioCtx || !this.micStream || !this.ws) return;

    if (this.inputAudioCtx.state === 'suspended') {
      this.inputAudioCtx.resume().catch(() => {});
    }

    const source = this.inputAudioCtx.createMediaStreamSource(this.micStream);
    const actualSampleRate = this.inputAudioCtx.sampleRate || 16000;
    const micOpenedAt = performance.now();
    // Buffer size 2048 works reliably across mobile and desktop; resampled to exact 16kHz PCM
    this.processor = this.inputAudioCtx.createScriptProcessor(2048, 1, 1);

    this.processor.onaudioprocess = (e) => {
      if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      // Skip initial 220ms mic-open hardware click/pop so Gemini never hears false syllables on connect
      if (performance.now() - micOpenedAt < 220) return;
      try {
        const rawInput = e.inputBuffer.getChannelData(0);

        // Compute RMS amplitude for echo/silence gating
        let sumSquares = 0;
        for (let i = 0; i < rawInput.length; i++) {
          sumSquares += rawInput[i] * rawInput[i];
        }
        const rms = Math.sqrt(sumSquares / rawInput.length);

        // Acoustic Echo Gate while speaker output is playing
        if (this.activeSources.length > 0 && rms < 0.045) {
          return;
        }

        // Resample to 16000 Hz if browser ignored sampleRate hint (e.g. Bluetooth / 48kHz mobile device)
        const pcmInput = actualSampleRate === 16000 ? rawInput : this.resampleTo16kHz(rawInput, actualSampleRate);
        const base64PCM = this.floatTo16BitPCMBase64(pcmInput);
        if (base64PCM && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ audio: base64PCM }));
        }
      } catch {
        // ignore streaming send error if socket is closing
      }
    };

    // Route processor to a 0-gain node so onaudioprocess fires without looping user voice into output speakers
    const muteGain = this.inputAudioCtx.createGain();
    muteGain.gain.value = 0;
    source.connect(this.processor);
    this.processor.connect(muteGain);
    muteGain.connect(this.inputAudioCtx.destination);
  }

  private resampleTo16kHz(input: Float32Array, sourceRate: number): Float32Array {
    if (!Number.isFinite(sourceRate) || sourceRate <= 0 || sourceRate === 16000) {
      return input;
    }
    const ratio = sourceRate / 16000;
    const outputLength = Math.max(1, Math.floor(input.length / ratio));
    const output = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const srcIdx = i * ratio;
      const idx0 = Math.floor(srcIdx);
      const idx1 = Math.min(input.length - 1, idx0 + 1);
      const frac = srcIdx - idx0;
      output[i] = input[idx0] * (1 - frac) + input[idx1] * frac;
    }
    return output;
  }

  private floatTo16BitPCMBase64(float32Array: Float32Array): string {
    const buffer = new ArrayBuffer(float32Array.length * 2);
    const view = new DataView(buffer);
    let offset = 0;
    for (let i = 0; i < float32Array.length; i++, offset += 2) {
      const s = Math.max(-1, Math.min(1, float32Array[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true); // Little endian
    }
    const bytes = new Uint8Array(buffer);
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  private playAudioChunk(base64Audio: string) {
    if (!this.outputAudioCtx || !this.analyser) return;

    if (this.outputAudioCtx.state === 'suspended') {
      this.outputAudioCtx.resume().catch(() => {});
    }

    // Stop any standalone TTS or WebSpeech playback immediately
    audioEngine.stopPlayback();

    try {
      const binaryString = atob(base64Audio);
      const len = binaryString.length;
      const bytes = new Uint8Array(len);
      for (let i = 0; i < len; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      // Convert 16-bit PCM little endian into Float32Array
      const int16 = new Int16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2);
      const float32 = new Float32Array(int16.length);
      for (let i = 0; i < int16.length; i++) {
        float32[i] = int16[i] / 32768.0;
      }

      if (float32.length === 0) return;

      const audioBuffer = this.outputAudioCtx.createBuffer(1, float32.length, 24000);
      audioBuffer.getChannelData(0).set(float32);

      const source = this.outputAudioCtx.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(this.analyser);

      const currentTime = this.outputAudioCtx.currentTime;
      // Seamless zero-overlap audio stream timeline:
      // If buffer underrun occurred or fresh turn started, align to currentTime
      if (this.nextStartTime < currentTime) {
        this.nextStartTime = currentTime;
      }

      source.start(this.nextStartTime);
      this.nextStartTime += audioBuffer.duration;

      this.activeSources.push(source);
      source.onended = () => {
        const idx = this.activeSources.indexOf(source);
        if (idx > -1) this.activeSources.splice(idx, 1);
      };
    } catch (err) {
      console.warn('[LiveClient] Audio playback chunk error:', err);
    }
  }

  private handleInterruption() {
    this.activeSources.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeSources = [];
    if (this.outputAudioCtx) {
      this.nextStartTime = this.outputAudioCtx.currentTime;
    }
    this.config.onInterrupted?.();
  }

  private startVisemeTracking() {
    const update = () => {
      if (!this.analyser || !this.isConnected) {
        this.config.onViseme?.('rest', 0);
        return;
      }

      const freqData = new Uint8Array(this.analyser.frequencyBinCount);
      this.analyser.getByteFrequencyData(freqData);

      let sum = 0;
      let maxVal = 0;
      for (let i = 0; i < freqData.length; i++) {
        sum += freqData[i];
        if (freqData[i] > maxVal) maxVal = freqData[i];
      }
      const avg = sum / freqData.length;
      const openness = Math.min(1, Math.max(0, (avg / 128) * 1.5));

      if (openness > 0.08) {
        // Formant estimation
        const low = (freqData[1] || 0) + (freqData[2] || 0);
        const mid = (freqData[4] || 0) + (freqData[5] || 0);
        const high = (freqData[8] || 0) + (freqData[9] || 0);

        let detectedViseme: VisemeType = 'aa';
        if (low > mid && low > high) {
          detectedViseme = 'ou';
        } else if (high > mid && high > low) {
          detectedViseme = 'ee';
        } else if (mid > high) {
          detectedViseme = 'oh';
        } else {
          detectedViseme = 'aa';
        }
        this.config.onViseme?.(detectedViseme, openness);
      } else {
        this.config.onViseme?.('rest', 0);
      }

      this.animFrameId = requestAnimationFrame(update);
    };

    this.animFrameId = requestAnimationFrame(update);
  }

  public sendVideoFrame(base64Jpeg: string) {
    if (!this.isConnected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    try {
      const clean = base64Jpeg.replace(/^data:image\/\w+;base64,/, '');
      this.ws.send(
        JSON.stringify({
          video: clean,
        })
      );
    } catch (e) {
      console.warn('[LiveClient] Error sending video frame:', e);
    }
  }

  public disconnect() {
    this.cleanup();
  }

  private cleanup() {
    this.isConnected = false;
    this.isConnecting = false;

    if (this.connectionTimeoutId !== null) {
      clearTimeout(this.connectionTimeoutId);
      this.connectionTimeoutId = null;
    }

    if (this.animFrameId) {
      cancelAnimationFrame(this.animFrameId);
      this.animFrameId = null;
    }

    this.activeSources.forEach((src) => {
      try {
        src.onended = null;
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    });
    this.activeSources = [];

    if (this.processor) {
      this.processor.disconnect();
      this.processor.onaudioprocess = null;
      this.processor = null;
    }

    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }

    if (this.inputAudioCtx) {
      this.inputAudioCtx.close().catch(() => {});
      this.inputAudioCtx = null;
    }

    if (this.outputAudioCtx) {
      this.outputAudioCtx.close().catch(() => {});
      this.outputAudioCtx = null;
    }

    if (this.ws) {
      this.ws.onopen = null;
      this.ws.onmessage = null;
      this.ws.onerror = null;
      this.ws.onclose = null;
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close();
      }
      this.ws = null;
    }
  }

  public getIsActive(): boolean {
    return this.isConnected;
  }
}
