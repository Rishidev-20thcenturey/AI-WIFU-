import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Camera,
  Monitor,
  Sparkles,
  X,
  RefreshCw,
  Maximize2,
  Minimize2,
  Upload,
  HelpCircle,
  FileText,
  Code2,
  Check,
} from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';

interface LiveVisionPiPProps {
  isActive: boolean;
  onToggle: () => void;
  onFrameCaptured: (base64Jpeg: string) => void;
  onManualAnalyze?: (base64Jpeg: string, source?: 'camera' | 'screen', userQuestion?: string) => void;
  isCompanionThinking?: boolean;
  companionName?: string;
  isLiveVoiceCallActive?: boolean;
}

export const LiveVisionPiP: React.FC<LiveVisionPiPProps> = ({
  isActive,
  onToggle,
  onFrameCaptured,
  onManualAnalyze,
  isCompanionThinking = false,
  companionName = 'Kira',
  isLiveVoiceCallActive = false,
}) => {
  const [visionMode, setVisionMode] = useState<'camera' | 'screen'>('camera');
  const [streamReady, setStreamReady] = useState<boolean>(false);
  const [isMinimized, setIsMinimized] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [isFacingUser, setIsFacingUser] = useState<boolean>(true);
  const [sharedImagePreview, setSharedImagePreview] = useState<string | null>(null);
  const [selectedPromptChip, setSelectedPromptChip] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isMobile =
    typeof navigator !== 'undefined' &&
    (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(navigator.userAgent) ||
      window.innerWidth < 768);

  // Stop any active stream cleanly
  const stopCurrentStream = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setStreamReady(false);
    setErrorMsg(null);
  }, []);

  // Initialize Camera (Webcam / Phone)
  const initCamera = useCallback(async () => {
    stopCurrentStream();
    setSharedImagePreview(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setErrorMsg('Camera access restricted in this browser frame.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          facingMode: isFacingUser ? 'user' : 'environment',
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }
      setStreamReady(true);
      setErrorMsg(null);
    } catch (e: any) {
      console.warn('[LiveVision] Camera error:', e);
      setErrorMsg(
        e.name === 'NotAllowedError'
          ? 'Camera permission denied.'
          : 'Could not connect to camera.'
      );
      setStreamReady(false);
    }
  }, [isFacingUser, stopCurrentStream]);

  // Initialize Screen Share
  const initScreenShare = useCallback(async () => {
    stopCurrentStream();
    setSharedImagePreview(null);

    if (isMobile) {
      setErrorMsg('Mobile browsers do not support desktop screen recording. Choose a screenshot below:');
      return;
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      setErrorMsg('Screen capture is not supported in this frame.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          frameRate: { ideal: 15, max: 30 },
        },
        audio: false,
      });

      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.play().catch(() => {});
      }

      // Handle user stopping share via browser native banner
      stream.getVideoTracks()[0]?.addEventListener('ended', () => {
        stopCurrentStream();
      });

      setStreamReady(true);
      setErrorMsg(null);
    } catch (e: any) {
      console.warn('[LiveVision] Screen share cancelled/failed:', e);
      if (e.name !== 'NotAllowedError') {
        setErrorMsg('Could not share screen: ' + (e.message || 'Window restricted'));
      }
      setStreamReady(false);
    }
  }, [isMobile, stopCurrentStream]);

  // Handle stream mode change or active state
  useEffect(() => {
    if (!isActive) {
      stopCurrentStream();
      return;
    }

    if (visionMode === 'camera') {
      initCamera();
    } else {
      initScreenShare();
    }

    return () => {
      stopCurrentStream();
    };
  }, [isActive, visionMode, isFacingUser, initCamera, initScreenShare, stopCurrentStream]);

  // Capture current video frame as JPEG base64
  const captureCurrentFrame = useCallback((): string | null => {
    if (sharedImagePreview) return sharedImagePreview;
    if (!videoRef.current || !streamReady) return null;
    const video = videoRef.current;
    if (video.videoWidth === 0 || video.videoHeight === 0) return null;

    try {
      const canvas = document.createElement('canvas');
      const maxW = 1280;
      let w = video.videoWidth;
      let h = video.videoHeight;
      if (w > maxW) {
        h = Math.round((h * maxW) / w);
        w = maxW;
      }
      canvas.width = w;
      canvas.height = h;

      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      if (visionMode === 'camera' && isFacingUser) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

      return canvas.toDataURL('image/jpeg', 0.88);
    } catch (e) {
      console.warn('[LiveVision] Capture error:', e);
      return null;
    }
  }, [sharedImagePreview, streamReady, visionMode, isFacingUser]);

  // Auto-synchronize frames to Live AI every 3 seconds while active
  useEffect(() => {
    if (!isActive || (!streamReady && !sharedImagePreview)) return;
    const interval = setInterval(() => {
      const frame = captureCurrentFrame();
      if (frame) {
        onFrameCaptured(frame);
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [isActive, streamReady, sharedImagePreview, captureCurrentFrame, onFrameCaptured]);

  // Manual Trigger: User taps 'Look at this' / 'Analyze'
  const handleTriggerAnalysis = (customQuestion?: string) => {
    const frame = captureCurrentFrame();
    if (frame) {
      onFrameCaptured(frame);
      if (onManualAnalyze) {
        onManualAnalyze(frame, visionMode, customQuestion);
      }
    } else if (fileInputRef.current) {
      fileInputRef.current.click();
    }
  };

  // Handle screenshot or photo file upload
  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      const result = event.target?.result as string;
      if (result) {
        setSharedImagePreview(result);
        setErrorMsg(null);
        onFrameCaptured(result);
        if (onManualAnalyze) {
          onManualAnalyze(
            result,
            visionMode,
            visionMode === 'screen' ? 'Please take a look at my screen screenshot!' : 'Look at this photo!'
          );
        }
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  if (!isActive) return null;

  return (
    <AnimatePresence>
      <motion.div
        id="live-vision-pip"
        initial={{ opacity: 0, scale: 0.88, y: 16 }}
        animate={{ opacity: 1, scale: 1, y: 0 }}
        exit={{ opacity: 0, scale: 0.88, y: 16 }}
        drag
        dragMomentum={false}
        dragConstraints={{ left: -240, right: 8, top: -380, bottom: 80 }}
        className="fixed bottom-[calc(5.25rem+env(safe-area-inset-bottom))] right-2.5 sm:bottom-28 sm:right-6 lg:right-8 z-40 touch-none pointer-events-auto select-none max-w-[calc(100vw-1.25rem)]"
      >
        {/* Hidden Native File & Camera Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          onChange={handleFileChange}
          className="hidden"
        />

        <div className="relative rounded-2xl sm:rounded-3xl bg-slate-950/95 backdrop-blur-2xl border border-cyan-500/40 p-2.5 shadow-2xl shadow-cyan-950/60 flex flex-col gap-2 overflow-hidden transition-all duration-300 w-56 sm:w-72 lg:w-80">
          {/* Header Bar */}
          <div className="flex items-center justify-between px-1 pt-0.5 gap-2 select-none cursor-grab active:cursor-grabbing border-b border-white/10 pb-1.5">
            {/* Mode Switcher Tabs */}
            <div className="flex items-center p-0.5 rounded-xl bg-black/60 border border-white/10">
              <button
                onClick={() => setVisionMode('camera')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  visionMode === 'camera'
                    ? 'bg-cyan-500 text-black font-bold shadow-sm'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Camera className="w-3 h-3" />
                <span>Camera</span>
              </button>
              <button
                onClick={() => setVisionMode('screen')}
                className={`flex items-center gap-1 px-2 py-0.5 rounded-lg text-[11px] font-semibold transition cursor-pointer ${
                  visionMode === 'screen'
                    ? 'bg-gradient-to-r from-cyan-500 to-blue-500 text-white font-bold shadow-sm'
                    : 'text-white/60 hover:text-white'
                }`}
              >
                <Monitor className="w-3 h-3" />
                <span>Screen</span>
              </button>
            </div>

            {/* Quick Action Icons */}
            <div className="flex items-center gap-1">
              {visionMode === 'camera' && streamReady && (
                <button
                  onClick={() => setIsFacingUser((prev) => !prev)}
                  title="Flip Camera (Front/Back)"
                  className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                </button>
              )}

              <button
                onClick={() => setIsMinimized((prev) => !prev)}
                title={isMinimized ? 'Expand' : 'Minimize'}
                className="p-1 rounded-lg hover:bg-white/10 text-white/60 hover:text-white transition cursor-pointer"
              >
                {isMinimized ? <Maximize2 className="w-3 h-3" /> : <Minimize2 className="w-3 h-3" />}
              </button>

              <button
                onClick={onToggle}
                title="Close Vision"
                className="p-1 rounded-lg hover:bg-rose-500/20 text-rose-300 hover:text-white transition cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Viewport: Video Stream or Image Preview */}
          {!isMinimized && (
            <div className="relative w-full aspect-video bg-black rounded-xl sm:rounded-2xl overflow-hidden border border-white/10 flex items-center justify-center">
              {sharedImagePreview ? (
                <div className="relative w-full h-full">
                  <img
                    src={sharedImagePreview}
                    alt="Captured Screenshot"
                    className="w-full h-full object-contain bg-black/80"
                  />
                  <button
                    onClick={() => setSharedImagePreview(null)}
                    className="absolute top-1.5 right-1.5 p-1 rounded-full bg-black/70 hover:bg-black text-white/80 hover:text-white text-[10px] cursor-pointer"
                    title="Clear Image"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ) : errorMsg ? (
                <div className="p-3 text-center text-white/80 flex flex-col items-center justify-center gap-2">
                  <p className="text-[11px] text-cyan-200/90 font-medium leading-tight">
                    {errorMsg}
                  </p>
                  <div className="flex flex-col gap-1.5 w-full">
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      className="py-1 px-2.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-black font-bold text-[10px] flex items-center justify-center gap-1.5 shadow cursor-pointer active:scale-95"
                    >
                      <Upload className="w-3 h-3" />
                      <span>{visionMode === 'screen' ? 'Pick Screenshot / Photo' : 'Upload Photo'}</span>
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className={`w-full h-full object-cover ${
                      visionMode === 'camera' && isFacingUser ? 'transform -scale-x-100' : ''
                    }`}
                  />

                  {/* High-tech reticle scanner */}
                  <div className="absolute inset-0 pointer-events-none p-2 flex flex-col justify-between">
                    <div className="flex justify-between items-start">
                      <div className="w-2 h-2 border-t border-l border-cyan-400" />
                      <div className="w-2 h-2 border-t border-r border-cyan-400" />
                    </div>
                    <div className="self-center w-12 h-12 border border-dashed border-cyan-400/40 rounded-full animate-spin [animation-duration:9s] flex items-center justify-center">
                      <div className="w-1 h-1 bg-cyan-300 rounded-full" />
                    </div>
                    <div className="flex justify-between items-end">
                      <div className="w-2 h-2 border-b border-l border-cyan-400" />
                      <div className="w-2 h-2 border-b border-r border-cyan-400" />
                    </div>
                  </div>
                </>
              )}
            </div>
          )}

          {/* Prompt Chips in Screen Mode */}
          {visionMode === 'screen' && !isMinimized && (
            <div className="flex items-center gap-1 overflow-x-auto py-0.5 scrollbar-none">
              {[
                { label: 'Explain this', q: 'Please explain what is on my screen!' },
                { label: 'Help with code', q: 'Can you review or help me debug the code on screen?' },
                { label: 'Summarize', q: 'Summarize what is displayed on my screen.' },
              ].map((chip) => (
                <button
                  key={chip.label}
                  onClick={() => handleTriggerAnalysis(chip.q)}
                  disabled={isCompanionThinking || (!streamReady && !sharedImagePreview)}
                  className="px-2 py-0.5 rounded-full bg-cyan-950/60 hover:bg-cyan-900 border border-cyan-500/30 text-cyan-200 text-[10px] whitespace-nowrap transition cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}

          {/* Bottom Action Row */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handleTriggerAnalysis()}
              disabled={isCompanionThinking || (!streamReady && !sharedImagePreview && !errorMsg)}
              className={`flex-1 py-1.5 px-2.5 rounded-xl text-[11px] font-bold transition-all shadow flex items-center justify-center gap-1.5 cursor-pointer active:scale-95 ${
                isCompanionThinking
                  ? 'bg-purple-600/50 text-white/70 cursor-wait'
                  : 'bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white shadow-cyan-500/30'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>
                {isCompanionThinking
                  ? 'Analyzing...'
                  : visionMode === 'screen'
                  ? 'Ask About Screen'
                  : `Look At Me!`}
              </span>
            </button>

            {/* Direct Upload / Snapshot button */}
            <button
              onClick={() => fileInputRef.current?.click()}
              title={visionMode === 'screen' ? 'Upload Screenshot' : 'Take / Upload Photo'}
              className="p-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-white/80 hover:text-white transition cursor-pointer flex-shrink-0"
            >
              <Upload className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </motion.div>
    </AnimatePresence>
  );
};
