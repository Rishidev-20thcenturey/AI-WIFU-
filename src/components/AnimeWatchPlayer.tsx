import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Upload,
  Sparkles,
  X,
  Film,
  Minus,
} from 'lucide-react';

interface AnimeWatchPlayerProps {
  onClose: () => void;
  onMinimize?: () => void;
  onReactToFrame: (base64Jpeg: string, promptHint: string) => void;
  onRectChange?: (rect: DOMRect | null) => void;
  onFocus?: () => void;
  zIndex?: number;
  initialPosition?: { x: number; y: number };
  onPositionChange?: (pos: { x: number; y: number }) => void;
  isReacting?: boolean;
  characterName?: string;
}

const PREVIEW_SUBTITLES = [
  '“The stars look close tonight... almost like we can reach them.”',
  '“Wait—did you hear that rooftop bell just now?”',
  '“Promise we’ll watch the finale together right here.”',
  '“Look! A shooting star just crossed over Shibuya!”',
];

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export const AnimeWatchPlayer: React.FC<AnimeWatchPlayerProps> = ({
  onClose,
  onMinimize,
  onReactToFrame,
  onRectChange,
  onFocus,
  zIndex = 12,
  initialPosition,
  onPositionChange,
  isReacting = false,
  characterName = 'Kira',
}) => {
  const windowRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const [videoName, setVideoName] = useState<string>('Twilight Rooftop Ep. 01 (Preview)');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [autoReact, setAutoReact] = useState<boolean>(false);
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [duration, setDuration] = useState<number>(48);
  const [position, setPosition] = useState<{ x: number; y: number }>(() => {
    if (initialPosition) return initialPosition;
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    const winW = Math.min(340, w - 24);
    return {
      x: Math.max(12, Math.round((w - winW) / 2)),
      y: Math.max(76, Math.round(h * 0.44)),
    };
  });

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({ active: false, startX: 0, startY: 0, origX: 0, origY: 0 });

  const reportRect = useCallback(() => {
    if (!onRectChange) return;
    if (windowRef.current) {
      onRectChange(windowRef.current.getBoundingClientRect());
    }
  }, [onRectChange]);

  useEffect(() => {
    reportRect();
    const timer = window.setTimeout(reportRect, 60);
    window.addEventListener('resize', reportRect);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('resize', reportRect);
      onRectChange?.(null);
    };
  }, [reportRect, position.x, position.y, onRectChange]);

  // Clean up object URL when changing/unmounting local video
  useEffect(() => {
    return () => {
      if (videoUrl) URL.revokeObjectURL(videoUrl);
    };
  }, [videoUrl]);

  // Animated HTML5 Canvas twilight rooftop preview loop when no local video is loaded
  useEffect(() => {
    if (videoUrl) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const petals = Array.from({ length: 18 }, (_, i) => ({
      x: (i * 57) % 480,
      y: (i * 39) % 270,
      speedX: 0.45 + (i % 4) * 0.18,
      speedY: 0.35 + (i % 3) * 0.22,
      size: 3 + (i % 4),
      rot: i * 0.7,
      rotSpeed: 0.015 + (i % 3) * 0.008,
    }));

    const stars = Array.from({ length: 28 }, (_, i) => ({
      x: ((i * 89 + 23) % 460) + 10,
      y: ((i * 41 + 11) % 120) + 10,
      r: (i % 3) * 0.65 + 0.7,
      phase: i * 0.9,
    }));

    let rafId = 0;
    let simTime = currentTime;
    let lastTs = performance.now();

    const drawFrame = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      if (isPlaying) {
        simTime = (simTime + dt) % 48;
      }

      const w = canvas.width;
      const h = canvas.height;

      // Dusk sky gradient
      const sky = ctx.createLinearGradient(0, 0, 0, h);
      sky.addColorStop(0, '#13214a');
      sky.addColorStop(0.5, '#3b4f8c');
      sky.addColorStop(0.82, '#e49aa6');
      sky.addColorStop(1, '#fbd0b0');
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, w, h);

      // Soft twinkling stars
      for (const s of stars) {
        const twinkle = 0.45 + 0.55 * Math.sin(ts * 0.002 + s.phase);
        ctx.fillStyle = `rgba(255, 252, 240, ${twinkle.toFixed(2)})`;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Glowing crescent-lit full moon
      const moonX = w * 0.76;
      const moonY = h * 0.28;
      const halo = ctx.createRadialGradient(moonX, moonY, 8, moonX, moonY, 64);
      halo.addColorStop(0, 'rgba(255, 248, 224, 0.9)');
      halo.addColorStop(0.35, 'rgba(255, 228, 196, 0.32)');
      halo.addColorStop(1, 'rgba(255, 228, 196, 0)');
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(moonX, moonY, 64, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff9e8';
      ctx.beginPath();
      ctx.arc(moonX, moonY, 22, 0, Math.PI * 2);
      ctx.fill();

      // Occasional shooting star
      const meteorCycle = simTime % 12;
      if (meteorCycle > 2 && meteorCycle < 3.4) {
        const p = (meteorCycle - 2) / 1.4;
        const mx = w * (0.18 + p * 0.55);
        const my = h * (0.12 + p * 0.26);
        const grad = ctx.createLinearGradient(mx, my, mx - 58, my - 26);
        grad.addColorStop(0, 'rgba(255,255,255,0.95)');
        grad.addColorStop(1, 'rgba(255,255,255,0)');
        ctx.strokeStyle = grad;
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(mx, my);
        ctx.lineTo(mx - 58, my - 26);
        ctx.stroke();
      }

      // Distant city skyline silhouette
      const buildings = [
        [0, 178, 42],
        [38, 152, 34],
        [70, 185, 48],
        [114, 140, 38],
        [150, 166, 44],
        [192, 132, 36],
        [226, 174, 52],
        [274, 148, 40],
        [312, 164, 46],
        [356, 138, 42],
        [394, 170, 48],
        [438, 156, 46],
      ];
      ctx.fillStyle = '#1b2442';
      for (const [bx, by, bw] of buildings) {
        ctx.fillRect(bx, by, bw, h - by);
        // Tiny warm apartment windows
        ctx.fillStyle = 'rgba(255, 224, 165, 0.55)';
        for (let wy = by + 10; wy < h - 42; wy += 12) {
          for (let wx = bx + 6; wx < bx + bw - 8; wx += 10) {
            if ((wx + wy) % 3 !== 0) {
              ctx.fillRect(wx, wy, 4, 5);
            }
          }
        }
        ctx.fillStyle = '#1b2442';
      }

      // Rooftop foreground ledge & safety rail
      ctx.fillStyle = '#11182c';
      ctx.fillRect(0, h - 44, w, 44);
      ctx.strokeStyle = 'rgba(215, 226, 255, 0.4)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, h - 66);
      ctx.lineTo(w, h - 66);
      ctx.moveTo(0, h - 55);
      ctx.lineTo(w, h - 55);
      for (let rx = 20; rx < w; rx += 46) {
        ctx.moveTo(rx, h - 66);
        ctx.lineTo(rx, h - 44);
      }
      ctx.stroke();

      // Drifting sakura petals
      for (const p of petals) {
        if (isPlaying) {
          p.x -= p.speedX;
          p.y += p.speedY + Math.sin(ts * 0.002 + p.rot) * 0.25;
          p.rot += p.rotSpeed;
          if (p.x < -12) p.x = w + 12;
          if (p.y > h + 12) p.y = -12;
        }
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.fillStyle = 'rgba(255, 206, 220, 0.85)';
        ctx.beginPath();
        ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Animated anime-style dialogue subtitle
      const subIdx = Math.floor(simTime / 12) % PREVIEW_SUBTITLES.length;
      const sub = PREVIEW_SUBTITLES[subIdx];
      ctx.font = '600 13px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.strokeStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.strokeText(sub, w / 2, h - 18, w - 30);
      ctx.fillStyle = '#ffffff';
      ctx.fillText(sub, w / 2, h - 18, w - 30);

      rafId = requestAnimationFrame(drawFrame);
    };

    const timeInterval = window.setInterval(() => {
      if (isPlaying) {
        setCurrentTime((prev) => (prev + 0.5) % 48);
      }
    }, 500);

    rafId = requestAnimationFrame(drawFrame);
    return () => {
      cancelAnimationFrame(rafId);
      window.clearInterval(timeInterval);
    };
  }, [videoUrl, isPlaying]);

  const captureFrameBase64 = useCallback((): string | null => {
    try {
      const temp = document.createElement('canvas');
      temp.width = 480;
      temp.height = 270;
      const tctx = temp.getContext('2d');
      if (!tctx) return null;

      if (videoUrl && videoRef.current) {
        tctx.drawImage(videoRef.current, 0, 0, temp.width, temp.height);
      } else if (canvasRef.current) {
        tctx.drawImage(canvasRef.current, 0, 0, temp.width, temp.height);
      } else {
        return null;
      }

      const dataUrl = temp.toDataURL('image/jpeg', 0.72);
      return dataUrl.split(',')[1] || null;
    } catch {
      return null;
    }
  }, [videoUrl]);

  const handleReactClick = useCallback(() => {
    const b64 = captureFrameBase64();
    if (!b64) return;
    const hint = videoUrl
      ? `We are watching "${videoName}" together right now! React playfully in 1 short sentence to this exact anime scene.`
      : `We are watching a cozy twilight rooftop anime scene together with shooting stars and sakura petals! React playfully in 1 short sentence.`;
    onReactToFrame(b64, hint);
  }, [captureFrameBase64, onReactToFrame, videoName, videoUrl]);

  // Optional auto-react every 25s when enabled and playing
  useEffect(() => {
    if (!autoReact || !isPlaying) return;
    const timer = window.setInterval(() => {
      handleReactClick();
    }, 25000);
    return () => window.clearInterval(timer);
  }, [autoReact, isPlaying, handleReactClick]);

  const handleFilePicked = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (videoUrl) URL.revokeObjectURL(videoUrl);
    const nextUrl = URL.createObjectURL(file);
    setVideoUrl(nextUrl);
    setVideoName(file.name.replace(/\.[^/.]+$/, ''));
    setCurrentTime(0);
    setIsPlaying(true);
    e.target.value = '';
  };

  const togglePlay = () => {
    if (videoUrl && videoRef.current) {
      if (videoRef.current.paused) {
        videoRef.current.play().catch(() => {});
        setIsPlaying(true);
      } else {
        videoRef.current.pause();
        setIsPlaying(false);
      }
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  const toggleMute = () => {
    const next = !isMuted;
    setIsMuted(next);
    if (videoRef.current) {
      videoRef.current.muted = next;
    }
  };

  const handleScrub = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextVal = parseFloat(e.target.value);
    setCurrentTime(nextVal);
    if (videoUrl && videoRef.current) {
      videoRef.current.currentTime = nextVal;
    }
  };

  const handleDragStart = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button, input')) return;
    onFocus?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: position.x,
      origY: position.y,
    };
  };

  const handleDragMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.startX;
    const dy = e.clientY - dragRef.current.startY;
    const winW = windowRef.current?.offsetWidth || 332;
    const maxX = Math.max(8, window.innerWidth - winW - 8);
    const maxY = Math.max(52, window.innerHeight - 160);
    const next = {
      x: Math.max(8, Math.min(maxX, dragRef.current.origX + dx)),
      y: Math.max(48, Math.min(maxY, dragRef.current.origY + dy)),
    };
    setPosition(next);
    onPositionChange?.(next);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    dragRef.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    reportRect();
  };

  return (
    <div
      ref={windowRef}
      onPointerDown={() => onFocus?.()}
      className="fixed w-[min(352px,calc(100vw-24px))] rounded-2xl border border-slate-300/90 shadow-xl overflow-hidden select-none os-stage-font"
      style={{
        left: `${position.x}px`,
        top: `${position.y}px`,
        zIndex,
        backgroundColor: 'rgba(255, 255, 255, 0.96)',
      }}
    >
      {/* Window Title Bar (draggable) */}
      <div
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        className="flex items-center justify-between px-3 h-11 bg-slate-100/95 border-b border-slate-200 cursor-grab active:cursor-grabbing touch-none"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Film className="w-4 h-4 text-sky-600 shrink-0" />
          <span className="text-[13px] font-semibold text-slate-800 truncate">
            {videoName}
          </span>
        </div>
        <div className="flex items-center shrink-0">
          {onMinimize && (
            <button
              type="button"
              onClick={onMinimize}
              aria-label="Minimize Anime player"
              className="w-11 h-11 -my-2 flex items-center justify-center text-slate-500 hover:text-slate-800 active:bg-slate-200/70 rounded-lg transition-colors"
            >
              <Minus className="w-4 h-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Anime player"
            className="w-11 h-11 -my-2 -mr-2 flex items-center justify-center text-slate-500 hover:text-rose-600 active:bg-rose-50 rounded-lg transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Video / Preview Surface */}
      <div className="relative bg-slate-900 aspect-video w-full overflow-hidden">
        {videoUrl ? (
          <video
            ref={videoRef}
            src={videoUrl}
            autoPlay
            playsInline
            muted={isMuted}
            onPlay={() => setIsPlaying(true)}
            onPause={() => setIsPlaying(false)}
            onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              const d = e.currentTarget.duration;
              if (Number.isFinite(d) && d > 0) setDuration(d);
            }}
            className="w-full h-full object-contain bg-black"
          />
        ) : (
          <canvas
            ref={canvasRef}
            width={480}
            height={270}
            className="w-full h-full block"
          />
        )}
      </div>

      {/* Playback Scrub + Timestamps */}
      <div className="px-3 pt-2.5 pb-1.5 flex items-center gap-2.5">
        <button
          type="button"
          onClick={togglePlay}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="w-11 h-11 -my-1 -ml-1.5 flex items-center justify-center rounded-xl text-slate-800 hover:bg-slate-100 active:bg-slate-200 transition-colors shrink-0"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
        </button>

        <input
          type="range"
          min={0}
          max={Math.max(1, duration)}
          step={0.5}
          value={Math.min(currentTime, duration)}
          onChange={handleScrub}
          aria-label="Seek video"
          className="flex-1 h-1.5 accent-sky-600 cursor-pointer"
        />

        <span className="os-mono-font tabular-nums text-[11px] font-medium text-slate-500 shrink-0">
          {formatTime(currentTime)} / {formatTime(duration)}
        </span>

        <button
          type="button"
          onClick={toggleMute}
          aria-label={isMuted ? 'Unmute' : 'Mute'}
          className="w-11 h-11 -my-1 -mr-1.5 flex items-center justify-center rounded-xl text-slate-600 hover:bg-slate-100 active:bg-slate-200 transition-colors shrink-0"
        >
          {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
        </button>
      </div>

      {/* Action Row */}
      <div className="px-3 pb-3 pt-1 flex items-center justify-between gap-2 border-t border-slate-100">
        <input
          ref={fileInputRef}
          type="file"
          accept="video/*"
          onChange={handleFilePicked}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="h-11 px-3 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 active:bg-slate-100 text-[12px] font-semibold text-slate-700 flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Upload className="w-3.5 h-3.5" />
          Open Video
        </button>

        <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-600 cursor-pointer min-h-[44px] px-1">
          <input
            type="checkbox"
            checked={autoReact}
            onChange={(e) => setAutoReact(e.target.checked)}
            className="w-4 h-4 rounded accent-sky-600"
          />
          Auto
        </label>

        <button
          type="button"
          onClick={handleReactClick}
          disabled={isReacting}
          className="h-11 px-3.5 rounded-xl bg-sky-600 hover:bg-sky-700 active:bg-sky-800 disabled:opacity-60 text-[12px] font-semibold text-white flex items-center gap-1.5 transition-colors shrink-0"
        >
          <Sparkles className="w-3.5 h-3.5" />
          {isReacting ? 'Watching...' : `Ask ${characterName}`}
        </button>
      </div>
    </div>
  );
};
