import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Trash2,
  Folder,
  FileSpreadsheet,
  Image as ImageIcon,
  Music,
  Film,
  Settings,
  Eye,
  Sparkles,
  FileText,
  Lock,
  X,
  Plus,
  Minus,
  RotateCw,
  Star,
  Globe,
  MessageCircle,
  SlidersHorizontal,
  Camera,
  LayoutPanelTop,
  Footprints,
  Armchair,
  ScanEye,
} from 'lucide-react';
import {
  EmotionType,
  OSBehaviorMode,
  OSComicCaption,
  OSStagePose,
} from '../types';
import { AnimeWatchPlayer } from './AnimeWatchPlayer';

interface PrankCard {
  id: string;
  title: string;
  subtitle: string;
  buttonLabel: string;
  dots: string;
  blockCaption: string;
  tapCaption: string;
  tapReply: string;
}

const PRANK_CARDS: PrankCard[] = [
  {
    id: 'gta6',
    title: 'GTA 6 FREE',
    subtitle: 'Enter your bank password',
    buttonLabel: 'Download',
    dots: '••••••••••',
    blockCaption: 'WAIT—NO!',
    tapCaption: 'STUPID!',
    tapReply: "STUPID! Don't type your bank password into a random popup!",
  },
  {
    id: 'ram',
    title: '1000GB Free RAM',
    subtitle: 'One click turbo download',
    buttonLabel: 'Install',
    dots: '••••••••',
    blockCaption: "DON'T CLICK!",
    tapCaption: 'SERIOUSLY?!',
    tapReply: "Seriously?! You can't download extra RAM off the internet!",
  },
  {
    id: 'memes',
    title: 'Secret Memes',
    subtitle: 'Totally not a virus.exe',
    buttonLabel: 'Unlock',
    dots: '•••••••••',
    blockCaption: 'HEY, STOP!',
    tapCaption: 'I SAID NO!',
    tapReply: "I said NO! That folder is definitely 100% suspicious!",
  },
];

const DEFAULT_NOTES = `Today's notes:
- Try tapping the desktop icons
- Open Anime to watch together
- Don't click sketchy free downloads!`;

interface LivingOSStageProps {
  characterName: string;
  onPoseChange: (pose: OSStagePose) => void;
  onEmotionReaction: (emotion: EmotionType, vrmAction?: string, durationMs?: number) => void;
  onQuickSpeak?: (text: string, emotion: EmotionType) => void;
  onOpenVision: () => void;
  onOpenMusic: () => void;
  onOpenMenu: () => void;
  onSwitchToStudio: () => void;
  onToggleChat: () => void;
  isChatOpen: boolean;
  onTakeSnapshot: () => void;
  sessionSnapshots: string[];
  onReactToAnimeFrame: (base64Jpeg: string, promptHint: string) => void;
  isAnimeReacting?: boolean;
  externalCaption?: OSComicCaption | null;
}

type WindowId = 'notes' | 'anime' | 'pictures' | 'sheet';

interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

function toRectLike(rect: DOMRect | null): RectLike | null {
  if (!rect || rect.width === 0 || rect.height === 0) return null;
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

export const LivingOSStage: React.FC<LivingOSStageProps> = ({
  characterName,
  onPoseChange,
  onEmotionReaction,
  onQuickSpeak,
  onOpenVision,
  onOpenMusic,
  onOpenMenu,
  onSwitchToStudio,
  onToggleChat,
  isChatOpen,
  onTakeSnapshot,
  sessionSnapshots,
  onReactToAnimeFrame,
  isAnimeReacting = false,
  externalCaption = null,
}) => {
  const notesWindowRef = useRef<HTMLDivElement>(null);
  const popupCardRef = useRef<HTMLDivElement>(null);
  const popupButtonRef = useRef<HTMLButtonElement>(null);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844,
  }));

  const [openWindows, setOpenWindows] = useState<Record<WindowId, boolean>>({
    notes: true,
    anime: false,
    pictures: false,
    sheet: false,
  });
  const [windowOrder, setWindowOrder] = useState<WindowId[]>(['notes']);

  const [notesText, setNotesText] = useState<string>(() => {
    try {
      return localStorage.getItem('KIRA_OS_NOTES') || DEFAULT_NOTES;
    } catch {
      return DEFAULT_NOTES;
    }
  });

  const [notesPos, setNotesPos] = useState<{ x: number; y: number }>(() => {
    try {
      const saved = localStorage.getItem('KIRA_OS_NOTES_POS');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Number.isFinite(parsed.x) && Number.isFinite(parsed.y)) return parsed;
      }
    } catch {
      // ignore
    }
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    const cardW = Math.min(358, w - 24);
    return {
      x: Math.max(12, Math.round((w - cardW) / 2)),
      y: Math.max(120, Math.round(h * 0.59)),
    };
  });

  const [sheetPos, setSheetPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    return {
      x: Math.max(16, Math.round((w - Math.min(286, w - 32)) / 2)),
      y: Math.max(96, Math.round(h * 0.24)),
    };
  });

  const [picturesPos, setPicturesPos] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    return {
      x: Math.max(16, Math.round((w - Math.min(310, w - 32)) / 2)),
      y: Math.max(88, Math.round(h * 0.2)),
    };
  });

  const [prankIndex, setPrankIndex] = useState<number | null>(null);
  const [popupOffset, setPopupOffset] = useState<{ x: number; y: number }>(() => {
    const w = typeof window !== 'undefined' ? window.innerWidth : 390;
    const h = typeof window !== 'undefined' ? window.innerHeight : 844;
    return {
      x: Math.max(14, w - Math.min(248, w * 0.62) - 18),
      y: Math.max(78, Math.round(h * 0.14)),
    };
  });

  const [manualBehavior, setManualBehavior] = useState<'auto' | 'perched' | 'roaming' | 'peeking'>('auto');
  const [peekSide, setPeekSide] = useState<'left' | 'right'>('right');
  const [roamState, setRoamState] = useState<{ x: number; dir: number }>({ x: 0.5, dir: 1 });

  const [notesRect, setNotesRect] = useState<RectLike | null>(null);
  const [animeRect, setAnimeRect] = useState<RectLike | null>(null);
  const [popupBtnRect, setPopupBtnRect] = useState<RectLike | null>(null);
  const [popupRect, setPopupRect] = useState<RectLike | null>(null);

  const [localCaption, setLocalCaption] = useState<OSComicCaption | null>(null);
  const captionTimerRef = useRef<number | null>(null);

  const notesDragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });
  const popupDragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });
  const sheetDragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });
  const picDragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  const activePrank = prankIndex !== null ? PRANK_CARDS[prankIndex % PRANK_CARDS.length] : null;
  const displayedCaption = externalCaption || localCaption;

  const showCaption = useCallback(
    (
      text: string,
      tone: OSComicCaption['tone'] = 'tease',
      x = 0.5,
      y = 0.66,
      durationMs = 2600
    ) => {
      if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
      setLocalCaption({ id: Date.now(), text, tone, x, y });
      captionTimerRef.current = window.setTimeout(() => {
        setLocalCaption(null);
      }, durationMs);
    },
    []
  );

  useEffect(() => {
    return () => {
      if (captionTimerRef.current) window.clearTimeout(captionTimerRef.current);
    };
  }, []);

  // Persist notes
  useEffect(() => {
    try {
      localStorage.setItem('KIRA_OS_NOTES', notesText);
    } catch {
      // ignore
    }
  }, [notesText]);

  // Clamp and track viewport resize
  useEffect(() => {
    const onResize = () => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      setViewport({ w, h });
      setNotesPos((prev) => ({
        x: Math.max(8, Math.min(w - Math.min(358, w - 24) - 8, prev.x)),
        y: Math.max(64, Math.min(h - 190, prev.y)),
      }));
      setPopupOffset((prev) => ({
        x: Math.max(8, Math.min(w - 230, prev.x)),
        y: Math.max(64, Math.min(h - 240, prev.y)),
      }));
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Refresh DOM rects for accurate character anchoring
  const refreshRects = useCallback(() => {
    setNotesRect(notesWindowRef.current ? toRectLike(notesWindowRef.current.getBoundingClientRect()) : null);
    setPopupBtnRect(popupButtonRef.current ? toRectLike(popupButtonRef.current.getBoundingClientRect()) : null);
    setPopupRect(popupCardRef.current ? toRectLike(popupCardRef.current.getBoundingClientRect()) : null);
  }, []);

  useEffect(() => {
    refreshRects();
    const id = window.setTimeout(refreshRects, 80);
    return () => window.clearTimeout(id);
  }, [refreshRects, openWindows.notes, prankIndex, notesPos.x, notesPos.y, popupOffset.x, popupOffset.y, viewport.w, viewport.h]);

  const bringToFront = (id: WindowId) => {
    setWindowOrder((prev) => [...prev.filter((item) => item !== id), id]);
  };

  const getWindowZ = (id: WindowId): number => {
    const idx = windowOrder.indexOf(id);
    return 11 + (idx === -1 ? 0 : idx);
  };

  const openWindow = (id: WindowId) => {
    setOpenWindows((prev) => ({ ...prev, [id]: true }));
    bringToFront(id);
  };

  const closeWindow = (id: WindowId) => {
    setOpenWindows((prev) => ({ ...prev, [id]: false }));
  };

  const handleAnimeRectChange = useCallback((rect: DOMRect | null) => {
    setAnimeRect(toRectLike(rect));
  }, []);

  // Smooth horizontal roaming animation along bottom taskbar dock
  useEffect(() => {
    if (manualBehavior !== 'roaming' || activePrank) return;
    let rafId = 0;
    let lastTs = performance.now();
    let x = roamState.x;
    let dir = roamState.dir;

    const tick = (ts: number) => {
      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      x += dir * dt * 0.14;
      if (x > 0.78) {
        x = 0.78;
        dir = -1;
      } else if (x < 0.22) {
        x = 0.22;
        dir = 1;
      }
      setRoamState({ x, dir });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [manualBehavior, activePrank]);

  // Compute and emit the companion's full-body OS stage pose
  useEffect(() => {
    const vw = Math.max(320, viewport.w);
    const vh = Math.max(480, viewport.h);
    const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

    // 1. Priority: Blocking an active prank scam popup!
    if (activePrank) {
      const btn = popupBtnRect;
      const card = popupRect;
      const targetX = btn ? clamp((btn.left + btn.right) / 2 / vw, 0.15, 0.88) : 0.68;
      const targetY = btn ? clamp((btn.top + btn.bottom) / 2 / vh, 0.16, 0.62) : 0.34;
      const cardCenterX = card ? (card.left + card.right) / 2 / vw : 0.66;
      const standOnLeft = cardCenterX >= 0.45;
      const anchorX = standOnLeft
        ? clamp((card ? card.left / vw : 0.44) - 0.11, 0.23, 0.42)
        : clamp((card ? card.right / vw : 0.56) + 0.11, 0.58, 0.78);
      const anchorY = notesRect
        ? clamp(notesRect.top / vh, 0.56, 0.78)
        : clamp((card ? card.bottom / vh : 0.44) + 0.21, 0.58, 0.74);

      onPoseChange({
        mode: 'blocking',
        anchorX,
        anchorY,
        targetX,
        targetY,
        reachSide: standOnLeft ? 'right' : 'left',
        facingYaw: standOnLeft ? 0.32 : -0.32,
        scale: vw < 520 ? 0.96 : 1.0,
      });
      return;
    }

    // 2. Manual roaming walk along taskbar dock
    if (manualBehavior === 'roaming') {
      onPoseChange({
        mode: 'roaming',
        anchorX: roamState.x,
        anchorY: clamp((vh - 76) / vh, 0.8, 0.92),
        walkDir: roamState.dir,
        facingYaw: roamState.dir > 0 ? 0.45 : -0.45,
        scale: vw < 520 ? 0.92 : 0.95,
      });
      return;
    }

    // 3. Manual peek from screen edge
    if (manualBehavior === 'peeking') {
      const fromRight = peekSide === 'right';
      onPoseChange({
        mode: 'peeking',
        anchorX: fromRight ? 0.86 : 0.14,
        anchorY: 0.58,
        targetX: 0.5,
        targetY: 0.45,
        facingYaw: fromRight ? -0.38 : 0.38,
        reachSide: fromRight ? 'left' : 'right',
        scale: 0.98,
      });
      return;
    }

    // 4. Watching anime together when Anime player is open
    if (openWindows.anime && animeRect) {
      const centerX = (animeRect.left + animeRect.right) / 2 / vw;
      const sitOnRight = centerX < 0.52;
      const anchorX = sitOnRight
        ? clamp((animeRect.right / vw) - 0.18, 0.62, 0.8)
        : clamp((animeRect.left / vw) + 0.18, 0.2, 0.38);
      const anchorY = clamp(animeRect.top / vh, 0.38, 0.72);
      const targetX = clamp(centerX, 0.22, 0.78);
      const targetY = clamp((animeRect.top + animeRect.bottom) / 2 / vh, 0.32, 0.76);

      onPoseChange({
        mode: 'watching',
        anchorX,
        anchorY,
        targetX,
        targetY,
        facingYaw: sitOnRight ? -0.36 : 0.36,
        scale: vw < 520 ? 0.92 : 0.96,
      });
      return;
    }

    // 5. Default: Perched sitting on the Notes/Browser window top edge with swinging legs
    const sitX = notesRect
      ? clamp((notesRect.left + notesRect.width * 0.34) / vw, 0.26, 0.72)
      : 0.42;
    const sitY = notesRect
      ? clamp(notesRect.top / vh, 0.54, 0.76)
      : clamp((vh - 102) / vh, 0.74, 0.88);

    onPoseChange({
      mode: 'perched',
      anchorX: sitX,
      anchorY: sitY,
      targetX: 0.5,
      targetY: 0.4,
      facingYaw: 0.16,
      scale: vw < 520 ? 0.96 : 1.0,
    });
  }, [
    activePrank,
    popupBtnRect,
    popupRect,
    notesRect,
    animeRect,
    openWindows.anime,
    manualBehavior,
    roamState.x,
    roamState.dir,
    peekSide,
    viewport.w,
    viewport.h,
    onPoseChange,
  ]);

  const spawnPrankPopup = useCallback(
    (specificIndex?: number) => {
      const nextIdx =
        specificIndex !== undefined
          ? specificIndex
          : prankIndex === null
          ? 0
          : (prankIndex + 1) % PRANK_CARDS.length;
      const card = PRANK_CARDS[nextIdx];
      setPrankIndex(nextIdx);
      setManualBehavior('auto');
      onEmotionReaction('surprised', 'wave', 2200);
      showCaption(card.blockCaption, 'alert', 0.42, 0.66, 2600);
      onQuickSpeak?.(`Wait—what are you trying to do?! Do NOT tap that ${card.title} button!`, 'surprised');
    },
    [prankIndex, onEmotionReaction, showCaption, onQuickSpeak]
  );

  const handleTapFakeRedButton = () => {
    if (!activePrank) return;
    const card = activePrank;
    onEmotionReaction('pout', 'pout', 2800);
    showCaption(card.tapCaption, 'alert', 0.5, 0.7, 2600);
    onQuickSpeak?.(card.tapReply, 'pout');
    window.setTimeout(() => {
      setPrankIndex(null);
    }, 900);
  };

  const handleDesktopIconClick = (id: string) => {
    switch (id) {
      case 'recycle':
        onEmotionReaction('smug', undefined, 2000);
        showCaption('Nothing to hide?', 'tease', 0.46, 0.65, 2300);
        onQuickSpeak?.('Checking the Recycle Bin already? What did you delete in there?', 'smug');
        break;
      case 'work':
        openWindow('sheet');
        onEmotionReaction('thinking', undefined, 2000);
        showCaption('Work? Really?', 'curious', 0.48, 0.65, 2200);
        break;
      case 'rent':
        openWindow('sheet');
        onEmotionReaction('embarrassed', undefined, 2600);
        showCaption('Broke again?!', 'shy', 0.5, 0.64, 2500);
        onQuickSpeak?.('Whoa, $240 on anime figures this month? Good luck paying rent!', 'smug');
        break;
      case 'pictures':
        openWindow('pictures');
        onEmotionReaction('happy', undefined, 2000);
        showCaption('Look at us!', 'happy', 0.5, 0.65, 2200);
        break;
      case 'music':
        onOpenMusic();
        break;
      case 'anime':
        setManualBehavior('auto');
        openWindow('anime');
        onEmotionReaction('excited', 'clap', 2400);
        showCaption('Watch time!', 'happy', 0.5, 0.34, 2400);
        onQuickSpeak?.('Ooh, anime time! Pick a video or press play on our rooftop episode!', 'excited');
        break;
      case 'settings':
        onOpenMenu();
        break;
      case 'vision':
        onEmotionReaction('surprised', undefined, 1800);
        showCaption('Let me see!', 'curious', 0.5, 0.62, 2000);
        onOpenVision();
        break;
      case 'surprise':
        spawnPrankPopup();
        break;
      default:
        break;
    }
  };

  const handleBehaviorButton = (next: 'perched' | 'roaming' | 'peeking' | 'popup') => {
    if (next === 'popup') {
      spawnPrankPopup();
      return;
    }
    setPrankIndex(null);
    if (next === 'peeking') {
      const nextSide = peekSide === 'right' ? 'left' : 'right';
      setPeekSide(nextSide);
      setManualBehavior('peeking');
      onEmotionReaction('wink', 'wave', 2200);
      showCaption('Peek-a-boo!', 'happy', nextSide === 'right' ? 0.72 : 0.28, 0.42, 2000);
      return;
    }
    if (next === 'roaming') {
      setManualBehavior('roaming');
      onEmotionReaction('happy', undefined, 2000);
      showCaption('Stroll time!', 'happy', 0.5, 0.74, 2000);
      return;
    }
    setManualBehavior('perched');
    if (!openWindows.notes) openWindow('notes');
    onEmotionReaction('happy', undefined, 1800);
    showCaption('Comfy spot!', 'happy', 0.44, 0.62, 1800);
  };

  const startGenericDrag = (
    ref: React.MutableRefObject<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>,
    origin: { x: number; y: number },
    e: React.PointerEvent<HTMLDivElement>,
    onFocus?: () => void
  ) => {
    if ((e.target as HTMLElement).closest('button, input, textarea')) return;
    onFocus?.();
    e.currentTarget.setPointerCapture(e.pointerId);
    ref.current = { active: true, sx: e.clientX, sy: e.clientY, ox: origin.x, oy: origin.y };
  };

  const moveGenericDrag = (
    ref: React.MutableRefObject<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>,
    setter: React.Dispatch<React.SetStateAction<{ x: number; y: number }>>,
    e: React.PointerEvent<HTMLDivElement>,
    estW: number,
    estH: number,
    persistKey?: string
  ) => {
    if (!ref.current.active) return;
    const dx = e.clientX - ref.current.sx;
    const dy = e.clientY - ref.current.sy;
    const next = {
      x: Math.max(8, Math.min(Math.max(8, viewport.w - estW - 8), ref.current.ox + dx)),
      y: Math.max(54, Math.min(Math.max(60, viewport.h - estH - 64), ref.current.oy + dy)),
    };
    setter(next);
    if (persistKey) {
      try {
        localStorage.setItem(persistKey, JSON.stringify(next));
      } catch {
        // ignore
      }
    }
  };

  const endGenericDrag = (
    ref: React.MutableRefObject<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>,
    e: React.PointerEvent<HTMLDivElement>
  ) => {
    ref.current.active = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    refreshRects();
  };

  const captionToneClass =
    displayedCaption?.tone === 'alert'
      ? 'comic-reaction-alert'
      : displayedCaption?.tone === 'happy'
      ? 'comic-reaction-happy'
      : displayedCaption?.tone === 'shy'
      ? 'comic-reaction-shy'
      : 'comic-reaction-tease';

  const leftIcons = [
    { id: 'recycle', label: 'Recycle Bin', icon: Trash2, bg: 'from-slate-100 to-slate-200', fg: 'text-slate-600' },
    { id: 'work', label: 'work', icon: Folder, bg: 'from-amber-200 to-amber-400', fg: 'text-amber-800' },
    { id: 'rent', label: 'rent.xlsx', icon: FileSpreadsheet, bg: 'from-emerald-100 to-emerald-200', fg: 'text-emerald-700' },
    { id: 'pictures', label: 'Pictures', icon: ImageIcon, bg: 'from-sky-100 to-cyan-200', fg: 'text-sky-700' },
    { id: 'music', label: 'Music', icon: Music, bg: 'from-teal-500 to-emerald-600', fg: 'text-white' },
    { id: 'anime', label: 'Anime', icon: Film, bg: 'from-indigo-500 to-sky-600', fg: 'text-white' },
  ];

  const rightIcons = [
    { id: 'settings', label: 'Settings', icon: Settings, bg: 'from-slate-200 to-slate-300', fg: 'text-slate-700' },
    { id: 'vision', label: 'See Screen', icon: Eye, bg: 'from-blue-500 to-cyan-500', fg: 'text-white' },
    { id: 'surprise', label: 'Surprise', icon: Sparkles, bg: 'from-rose-500 to-pink-500', fg: 'text-white' },
  ];

  return (
    <div className="fixed inset-0 z-10 overflow-hidden os-ice-wallpaper os-stage-font select-none">
      {/* Crisp inline SVG faceted crystalline geometric wallpaper ribbons (0 KB asset bloat) */}
      <svg
        aria-hidden="true"
        viewBox="0 0 420 880"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none"
      >
        <defs>
          <linearGradient id="iceRibbonA" x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.88" />
            <stop offset="55%" stopColor="#ffffff" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#bfdbfe" stopOpacity="0.58" />
          </linearGradient>
          <linearGradient id="iceRibbonB" x1="100%" y1="0%" x2="0%" y2="100%">
            <stop offset="0%" stopColor="#e0f2fe" stopOpacity="0.85" />
            <stop offset="50%" stopColor="#f8fbff" stopOpacity="0.9" />
            <stop offset="100%" stopColor="#cfe3fc" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id="iceRibbonC" x1="0%" y1="100%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#eff6ff" stopOpacity="0.92" />
            <stop offset="100%" stopColor="#c7dcf9" stopOpacity="0.55" />
          </linearGradient>
        </defs>

        <path d="M-40 160 C 90 10, 260 60, 440 240 C 310 340, 120 380, -40 250 Z" fill="url(#iceRibbonA)" />
        <path d="M180 -60 C 350 90, 420 260, 290 460 C 160 360, 80 180, 180 -60 Z" fill="url(#iceRibbonB)" />
        <path d="M-60 410 C 120 320, 290 420, 390 610 C 210 670, 50 610, -60 490 Z" fill="url(#iceRibbonC)" />
        <path d="M260 360 C 440 430, 480 680, 320 920 C 200 760, 170 550, 260 360 Z" fill="url(#iceRibbonA)" opacity="0.72" />
        <path d="M40 920 C 130 690, 280 560, 450 640 L 450 920 Z" fill="url(#iceRibbonB)" opacity="0.58" />
        {/* Delicate crisp facet highlights */}
        <path d="M12 -20 C 120 180, 220 360, 395 620" fill="none" stroke="#ffffff" strokeOpacity="0.78" strokeWidth="1.5" />
        <path d="M350 -10 C 230 220, 160 400, 18 760" fill="none" stroke="#ffffff" strokeOpacity="0.65" strokeWidth="1.25" />
        <path d="M-10 290 C 170 250, 290 290, 440 390" fill="none" stroke="#ffffff" strokeOpacity="0.55" strokeWidth="1.1" />
      </svg>

      {/* Top Quick Behavior Strip (compact, airy, touch-friendly) */}
      <div className="fixed top-[max(8px,env(safe-area-inset-top))] left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-1.5 rounded-2xl border border-slate-300/75 shadow-sm" style={{ backgroundColor: 'rgba(255, 255, 255, 0.9)' }}>
        <button
          type="button"
          onClick={() => handleBehaviorButton('perched')}
          className={`min-h-[40px] px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold transition-colors ${
            manualBehavior === 'perched' || (manualBehavior === 'auto' && !activePrank && !openWindows.anime)
              ? 'text-sky-700 bg-sky-100/90'
              : 'text-slate-600 hover:bg-slate-100'
          }`}
          title="Sit on window"
        >
          <Armchair className="w-3.5 h-3.5" />
          Sit
        </button>
        <button
          type="button"
          onClick={() => handleBehaviorButton('roaming')}
          className={`min-h-[40px] px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold transition-colors ${
            manualBehavior === 'roaming' ? 'text-sky-700 bg-sky-100/90' : 'text-slate-600 hover:bg-slate-100'
          }`}
          title="Walk along taskbar"
        >
          <Footprints className="w-3.5 h-3.5" />
          Walk
        </button>
        <button
          type="button"
          onClick={() => handleBehaviorButton('peeking')}
          className={`min-h-[40px] px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold transition-colors ${
            manualBehavior === 'peeking' ? 'text-sky-700 bg-sky-100/90' : 'text-slate-600 hover:bg-slate-100'
          }`}
          title="Peek from side"
        >
          <ScanEye className="w-3.5 h-3.5" />
          Peek
        </button>
        <button
          type="button"
          onClick={() => handleBehaviorButton('popup')}
          className={`min-h-[40px] px-2.5 rounded-xl flex items-center gap-1 text-[11px] font-semibold transition-colors ${
            activePrank ? 'text-rose-700 bg-rose-100/90' : 'text-rose-600 hover:bg-rose-50'
          }`}
          title="Trigger prank popup"
        >
          <Sparkles className="w-3.5 h-3.5" />
          Popup
        </button>
      </div>

      {/* Left Desktop Icon Rail */}
      <div className="fixed left-2.5 top-[max(56px,calc(env(safe-area-inset-top)+48px))] z-10 flex flex-col gap-1.5">
        {leftIcons.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleDesktopIconClick(item.id)}
              className="group w-[68px] min-h-[60px] flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-white/45 active:bg-white/70 transition-colors cursor-pointer"
            >
              <div
                className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.bg} border border-white/80 shadow-sm flex items-center justify-center group-active:scale-95 transition-transform`}
              >
                <Icon className={`w-5 h-5 ${item.fg}`} />
              </div>
              <span className="text-[10.5px] font-semibold leading-tight text-center os-icon-label truncate max-w-[66px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Right Desktop Icon Rail */}
      <div className="fixed right-2.5 top-[max(56px,calc(env(safe-area-inset-top)+48px))] z-10 flex flex-col gap-1.5">
        {rightIcons.map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleDesktopIconClick(item.id)}
              className="group w-[68px] min-h-[60px] flex flex-col items-center justify-center gap-1 rounded-xl hover:bg-white/45 active:bg-white/70 transition-colors cursor-pointer"
            >
              <div
                className={`w-10 h-10 rounded-xl bg-gradient-to-br ${item.bg} border border-white/80 shadow-sm flex items-center justify-center group-active:scale-95 transition-transform`}
              >
                <Icon className={`w-5 h-5 ${item.fg}`} />
              </div>
              <span className="text-[10.5px] font-semibold leading-tight text-center os-icon-label truncate max-w-[66px]">
                {item.label}
              </span>
            </button>
          );
        })}
      </div>

      {/* Notes / Browser Window (docs/notes) — Open by default */}
      {openWindows.notes && (
        <div
          ref={notesWindowRef}
          onPointerDown={() => bringToFront('notes')}
          className="fixed w-[min(358px,calc(100vw-24px))] rounded-2xl border border-slate-300/90 shadow-xl overflow-hidden"
          style={{
            left: `${notesPos.x}px`,
            top: `${notesPos.y}px`,
            zIndex: getWindowZ('notes'),
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
          }}
        >
          {/* Browser Tab Bar (draggable) */}
          <div
            onPointerDown={(e) => startGenericDrag(notesDragRef, notesPos, e, () => bringToFront('notes'))}
            onPointerMove={(e) => moveGenericDrag(notesDragRef, setNotesPos, e, 340, 210, 'KIRA_OS_NOTES_POS')}
            onPointerUp={(e) => endGenericDrag(notesDragRef, e)}
            className="flex items-center justify-between px-2.5 h-10 bg-slate-100/95 border-b border-slate-200 cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-t-lg bg-white border border-b-0 border-slate-200 text-[12px] font-semibold text-slate-800">
                <Globe className="w-3.5 h-3.5 text-sky-600 shrink-0" />
                <span className="truncate">notes</span>
                <button
                  type="button"
                  onClick={() => closeWindow('notes')}
                  aria-label="Close Notes tab"
                  className="ml-1 w-5 h-5 flex items-center justify-center rounded hover:bg-slate-200 text-slate-500"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
              <Plus className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>

            <div className="flex items-center shrink-0">
              <button
                type="button"
                onClick={() => closeWindow('notes')}
                aria-label="Minimize Notes"
                className="w-9 h-9 flex items-center justify-center text-slate-500 hover:bg-slate-200 rounded-lg"
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => closeWindow('notes')}
                aria-label="Close Notes"
                className="w-9 h-9 flex items-center justify-center text-slate-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Address Bar */}
          <div className="flex items-center gap-2 px-3 py-1.5 border-b border-slate-100 bg-white">
            <RotateCw className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            <div className="flex-1 h-7 px-3 rounded-full bg-slate-100 flex items-center justify-between text-[12px] text-slate-600 min-w-0">
              <span className="truncate">
                <span className="font-semibold text-slate-800">docs</span>/notes
              </span>
              <Star className="w-3.5 h-3.5 text-slate-400 shrink-0" />
            </div>
            <button
              type="button"
              onClick={() => spawnPrankPopup(0)}
              className="h-8 px-2.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 text-[11px] font-bold shrink-0 transition-colors"
            >
              Free GTA 6?
            </button>
          </div>

          {/* Editable Notes Body */}
          <div className="p-3.5 bg-white">
            <h2 className="os-display-font text-[15px] font-bold text-slate-900 mb-1.5">Notes</h2>
            <textarea
              value={notesText}
              onChange={(e) => setNotesText(e.target.value)}
              rows={3}
              aria-label="Desktop notes"
              className="w-full resize-none bg-slate-50/80 border border-slate-200/80 rounded-xl px-3 py-2 text-[12.5px] leading-relaxed text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-400/50"
            />
          </div>
        </div>
      )}

      {/* Rent Sheet / Work Mini Window */}
      {openWindows.sheet && (
        <div
          onPointerDown={() => bringToFront('sheet')}
          className="fixed w-[min(286px,calc(100vw-32px))] rounded-2xl border border-slate-300/90 shadow-xl overflow-hidden"
          style={{
            left: `${sheetPos.x}px`,
            top: `${sheetPos.y}px`,
            zIndex: getWindowZ('sheet'),
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
          }}
        >
          <div
            onPointerDown={(e) => startGenericDrag(sheetDragRef, sheetPos, e, () => bringToFront('sheet'))}
            onPointerMove={(e) => moveGenericDrag(sheetDragRef, setSheetPos, e, 280, 210)}
            onPointerUp={(e) => endGenericDrag(sheetDragRef, e)}
            className="flex items-center justify-between px-3 h-11 bg-emerald-50 border-b border-emerald-200/80 cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="flex items-center gap-2 text-[13px] font-semibold text-emerald-900">
              <FileSpreadsheet className="w-4 h-4 text-emerald-600" />
              rent.xlsx
            </div>
            <button
              type="button"
              onClick={() => closeWindow('sheet')}
              aria-label="Close spreadsheet"
              className="w-11 h-11 -mr-2 flex items-center justify-center text-slate-500 hover:text-rose-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3 bg-white">
            <table className="w-full text-[12.5px]">
              <tbody className="divide-y divide-slate-100">
                <tr>
                  <td className="py-2 text-slate-700 font-medium">Instant Noodles</td>
                  <td className="py-2 text-right os-mono-font text-slate-900 font-semibold">$18</td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-700 font-medium">Anime Figures</td>
                  <td className="py-2 text-right os-mono-font text-rose-600 font-semibold">$240</td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-700 font-medium">Snacks & Boba</td>
                  <td className="py-2 text-right os-mono-font text-slate-900 font-semibold">$42</td>
                </tr>
                <tr>
                  <td className="py-2 text-slate-900 font-bold">Rent</td>
                  <td className="py-2 text-right os-mono-font text-slate-500 font-semibold">TBD</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pictures Window (session snapshots) */}
      {openWindows.pictures && (
        <div
          onPointerDown={() => bringToFront('pictures')}
          className="fixed w-[min(310px,calc(100vw-32px))] rounded-2xl border border-slate-300/90 shadow-xl overflow-hidden"
          style={{
            left: `${picturesPos.x}px`,
            top: `${picturesPos.y}px`,
            zIndex: getWindowZ('pictures'),
            backgroundColor: 'rgba(255, 255, 255, 0.96)',
          }}
        >
          <div
            onPointerDown={(e) => startGenericDrag(picDragRef, picturesPos, e, () => bringToFront('pictures'))}
            onPointerMove={(e) => moveGenericDrag(picDragRef, setPicturesPos, e, 300, 240)}
            onPointerUp={(e) => endGenericDrag(picDragRef, e)}
            className="flex items-center justify-between px-3 h-11 bg-sky-50 border-b border-sky-200/80 cursor-grab active:cursor-grabbing touch-none"
          >
            <div className="flex items-center gap-2 text-[13px] font-semibold text-sky-950">
              <ImageIcon className="w-4 h-4 text-sky-600" />
              Pictures
            </div>
            <button
              type="button"
              onClick={() => closeWindow('pictures')}
              aria-label="Close Pictures"
              className="w-11 h-11 -mr-2 flex items-center justify-center text-slate-500 hover:text-rose-600"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="p-3 bg-white">
            {sessionSnapshots.length === 0 ? (
              <div className="py-5 text-center text-[12.5px] text-slate-500">
                No snapshots yet. Grab one together!
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2 max-h-48 overflow-y-auto mb-2.5">
                {sessionSnapshots.map((src, idx) => (
                  <img
                    key={`${idx}-${src.slice(0, 16)}`}
                    src={src}
                    alt={`Snapshot ${idx + 1}`}
                    className="w-full h-24 object-cover rounded-xl border border-slate-200"
                  />
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onTakeSnapshot}
              className="w-full h-11 rounded-xl bg-sky-600 hover:bg-sky-700 text-white text-[12.5px] font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <Camera className="w-4 h-4" />
              Take Snapshot
            </button>
          </div>
        </div>
      )}

      {/* Anime Watch-Together Window */}
      {openWindows.anime && (
        <AnimeWatchPlayer
          onClose={() => closeWindow('anime')}
          onMinimize={() => closeWindow('anime')}
          onReactToFrame={onReactToAnimeFrame}
          onRectChange={handleAnimeRectChange}
          onFocus={() => bringToFront('anime')}
          zIndex={getWindowZ('anime')}
          isReacting={isAnimeReacting}
          characterName={characterName}
        />
      )}

      {/* Playful Scam Prank Popup Card (triggered by user, never on initial load) */}
      {activePrank && (
        <div
          ref={popupCardRef}
          onPointerDown={(e) => startGenericDrag(popupDragRef, popupOffset, e)}
          onPointerMove={(e) => moveGenericDrag(popupDragRef, setPopupOffset, e, 240, 210)}
          onPointerUp={(e) => endGenericDrag(popupDragRef, e)}
          className="fixed w-[min(248px,64vw)] rounded-3xl border border-slate-200/95 shadow-2xl px-4 pt-4 pb-4 cursor-grab active:cursor-grabbing touch-none"
          style={{
            left: `${popupOffset.x}px`,
            top: `${popupOffset.y}px`,
            zIndex: 18,
            backgroundColor: '#ffffff',
          }}
        >
          <button
            type="button"
            onClick={() => setPrankIndex(null)}
            aria-label="Dismiss popup"
            className="absolute top-1 right-1 w-9 h-9 flex items-center justify-center rounded-full text-slate-400 hover:text-slate-700 hover:bg-slate-100"
          >
            <X className="w-4 h-4" />
          </button>

          <h3 className="os-display-font text-[22px] leading-tight font-extrabold text-slate-900 text-center tracking-tight pr-3">
            {activePrank.title}
          </h3>
          <p className="text-[12px] text-slate-500 text-center mt-1 mb-3 font-medium">
            {activePrank.subtitle}
          </p>

          <div className="flex items-center gap-2 px-3 h-10 rounded-xl border-2 border-blue-500 bg-white mb-3">
            <Lock className="w-4 h-4 text-slate-400 shrink-0" />
            <span className="os-mono-font text-[15px] tracking-widest text-slate-800 truncate">
              {activePrank.dots}
            </span>
          </div>

          <button
            ref={popupButtonRef}
            type="button"
            onClick={handleTapFakeRedButton}
            className="w-full h-11 rounded-xl bg-rose-600 hover:bg-rose-700 active:scale-95 text-white os-display-font text-[16px] font-bold shadow-md transition-all"
          >
            {activePrank.buttonLabel}
          </button>
        </div>
      )}

      {/* Bold White Dark-Outlined Comic Reaction Caption (sits over avatar's waist/knees at z-30) */}
      {displayedCaption && (
        <div
          key={displayedCaption.id}
          className={`fixed z-30 pointer-events-none animate-os-caption comic-reaction-text ${captionToneClass} text-[clamp(1.65rem,7.2vw,2.6rem)] leading-none text-center whitespace-nowrap`}
          style={{
            left: `${Math.max(18, Math.min(82, displayedCaption.x * 100))}%`,
            top: `${Math.max(18, Math.min(78, displayedCaption.y * 100))}%`,
          }}
        >
          {displayedCaption.text}
        </div>
      )}

      {/* Compact Bottom OS Taskbar Dock (56px + safe-area inset) */}
      <nav
        aria-label="OS Taskbar"
        className="fixed bottom-0 inset-x-0 z-30 border-t border-slate-300/80 pb-[env(safe-area-inset-bottom)]"
        style={{ backgroundColor: 'rgba(248, 251, 255, 0.96)' }}
      >
        <div className="h-[56px] max-w-lg mx-auto px-2 flex items-center justify-around">
          <button
            type="button"
            onClick={() => openWindow('notes')}
            className={`min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
              openWindows.notes ? 'text-sky-700 bg-sky-100/80' : 'text-slate-600 hover:bg-slate-200/60'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Notes</span>
          </button>

          <button
            type="button"
            onClick={() => handleDesktopIconClick('anime')}
            className={`min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
              openWindows.anime ? 'text-sky-700 bg-sky-100/80' : 'text-slate-600 hover:bg-slate-200/60'
            }`}
          >
            <Film className="w-4 h-4" />
            <span>Anime</span>
          </button>

          <button
            type="button"
            onClick={() => handleDesktopIconClick('vision')}
            className="min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors"
          >
            <Eye className="w-4 h-4" />
            <span>Screen</span>
          </button>

          <button
            type="button"
            onClick={onToggleChat}
            className={`min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
              isChatOpen ? 'text-sky-700 bg-sky-100/80' : 'text-slate-600 hover:bg-slate-200/60'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Chat</span>
          </button>

          <button
            type="button"
            onClick={onSwitchToStudio}
            className="min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors"
          >
            <LayoutPanelTop className="w-4 h-4" />
            <span>Studio</span>
          </button>

          <button
            type="button"
            onClick={onOpenMenu}
            className="min-w-[48px] h-11 px-2 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-200/60 transition-colors"
          >
            <SlidersHorizontal className="w-4 h-4" />
            <span>Menu</span>
          </button>
        </div>
      </nav>
    </div>
  );
};
