import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Crosshair,
  Flame,
  Loader2,
  Minus,
  Plus,
  Shuffle,
  Volume2,
  X
} from "lucide-react";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { UserWordProgress, VocabWord } from "../../domain/vocab";
import type { ConstellationNode, Ring2Satellite } from "../../engine/knowledgeGraph";

type LodTier = "overview" | "standard" | "deep";

interface SelectedTarget {
  kind: "center" | "node";
  node?: ConstellationNode;
}

interface FreeformConstellationModalProps {
  open: boolean;
  center: VocabWord;
  nodes: ConstellationNode[];
  ring2: Ring2Satellite[];
  trail: VocabWord[];
  topicTitle?: string;
  progressMap: Record<string, UserWordProgress>;
  accent: "en-GB" | "en-US";
  speechRate: number;
  voiceGender: "female" | "male";
  loadingNodeLabel?: string | null;
  transientSynonym?: { lemma: string; zh?: string; en?: string } | null;
  addingWord?: boolean;
  onClose: () => void;
  onOpenWordNote: (word: VocabWord) => void;
  onHopToNode: (node: ConstellationNode) => void;
  onLaunchEpisode: (episodeId: string) => void;
  onStepBack: () => void;
  onShuffle: () => void;
  onMarkWord: (wordId: string, override: "slashed" | "hard") => void;
  onIngestSynonym?: (lemma: string) => void;
  onClearTransient?: () => void;
}

const WORLD_CENTER = 500;
const MIN_SCALE = 0.58;
const MAX_SCALE = 1.95;

function getLodTier(s: number): LodTier {
  if (s < 0.78) return "overview";
  if (s > 1.28) return "deep";
  return "standard";
}

function lodLabel(tier: LodTier): string {
  if (tier === "overview") return "远览";
  if (tier === "deep") return "深潜";
  return "标准";
}

function shortMeaning(zh: string, maxLen = 10): string {
  const first = zh
    .replace(/^(?:n|v|vt|vi|adj|adv|prep|conj)\.\s*/i, "")
    .split(/[；;，,。/]/)[0]
    ?.trim();
  if (!first) return zh.slice(0, maxLen);
  return first.length > maxLen ? `${first.slice(0, maxLen)}…` : first;
}

/**
 * Full-Screen Apple Freeform–style Interactive Semantic Zoom Constellation Canvas.
 * Supports GPU 60fps drag panning, multi-touch pinch zoom, wheel zoom, one-handed zoom dock,
 * 3-tier automatic Semantic Zoom LOD (Overview < 0.85x, Standard 0.85–1.35x, Deep Dive > 1.35x),
 * single-tap Liquid Glass preview sheet, and double-tap center hopping.
 */
export function FreeformConstellationModal({
  open,
  center,
  nodes,
  ring2,
  trail,
  topicTitle,
  progressMap,
  accent,
  speechRate,
  voiceGender,
  loadingNodeLabel,
  transientSynonym,
  addingWord,
  onClose,
  onOpenWordNote,
  onHopToNode,
  onLaunchEpisode,
  onStepBack,
  onShuffle,
  onMarkWord,
  onIngestSynonym,
  onClearTransient
}: FreeformConstellationModalProps) {
  const audioState = useAudioState();
  const [lodTier, setLodTier] = useState<LodTier>("standard");
  const [selected, setSelected] = useState<SelectedTarget | null>(null);

  const viewportRef = useRef<HTMLDivElement | null>(null);
  const worldRef = useRef<HTMLDivElement | null>(null);
  const dotsRef = useRef<HTMLDivElement | null>(null);
  const zoomReadoutRef = useRef<HTMLSpanElement | null>(null);

  // Direct mutable transform refs for silky 60fps zero-rerender pan & pinch
  const tfRef = useRef({ tx: 0, ty: 0, scale: 0.86 });
  const lodRef = useRef<LodTier>("standard");
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const dragRef = useRef({
    active: false,
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    movedDist: 0,
    pinchDist: 0,
    pinchScale: 1,
    pinchCx: 0,
    pinchCy: 0
  });
  const lastTapRef = useRef<{ id: string; at: number }>({ id: "", at: 0 });

  const visibleNodes = useMemo(() => nodes.slice(0, 6), [nodes]);

  // Generous zero-overlap radial world coordinates around (500, 500) calibrated for 390px mobile fit
  const positioned = useMemo(() => {
    const count = Math.max(1, visibleNodes.length);
    const rx = 166;
    const ry = 172;
    return visibleNodes.map((node, i) => {
      // Portrait-optimized vertical hexagon (nodes at top/bottom + 4 diagonal wings)
      // keeps |cos(angle)| <= 0.866 so all 6 cards sit comfortably inside 390px mobile width
      const angle = -Math.PI / 2 + (i / count) * Math.PI * 2;
      const x = WORLD_CENTER + Math.cos(angle) * rx;
      const y = WORLD_CENTER + Math.sin(angle) * ry;
      return { node, x, y, angle };
    });
  }, [visibleNodes]);

  // Ring-2 ghost satellite positions (shown only in Overview < 0.78x)
  const positionedRing2 = useMemo(() => {
    if (positioned.length === 0) return [];
    return ring2.slice(0, 6).map((sat, i) => {
      const parent = positioned[sat.parentIndex % positioned.length];
      const offsetAngle = parent.angle + (i % 2 === 0 ? -0.22 : 0.22);
      return {
        sat,
        parent,
        x: WORLD_CENTER + Math.cos(offsetAngle) * 296,
        y: WORLD_CENTER + Math.sin(offsetAngle) * 284
      };
    });
  }, [positioned, ring2]);

  const applyTransform = useCallback((smooth = false) => {
    const { tx, ty, scale } = tfRef.current;
    const world = worldRef.current;
    if (world) {
      world.style.transition = smooth
        ? "transform 280ms cubic-bezier(0.22, 1, 0.36, 1)"
        : "none";
      world.style.transform = `translate3d(${tx}px, ${ty}px, 0) scale(${scale})`;
    }
    const dots = dotsRef.current;
    if (dots) {
      const spacing = Math.max(16, Math.min(44, 26 * scale));
      dots.style.backgroundSize = `${spacing}px ${spacing}px`;
      dots.style.backgroundPosition = `${tx % spacing}px ${ty % spacing}px`;
    }

    const nextTier = getLodTier(scale);
    if (zoomReadoutRef.current) {
      zoomReadoutRef.current.textContent = `${lodLabel(nextTier)} ${scale.toFixed(2)}x`;
    }
    if (nextTier !== lodRef.current) {
      lodRef.current = nextTier;
      setLodTier(nextTier);
    }
  }, []);

  const recenter = useCallback(
    (smooth = true, targetScale?: number) => {
      const vp = viewportRef.current;
      const vw = vp?.clientWidth || window.innerWidth;
      const vh = vp?.clientHeight || window.innerHeight;
      const defaultScale = vw < 430 ? 0.84 : 0.96;
      const nextScale = targetScale ?? defaultScale;
      tfRef.current = {
        scale: nextScale,
        tx: vw / 2 - WORLD_CENTER * nextScale,
        ty: vh / 2 - WORLD_CENTER * nextScale - 8
      };
      applyTransform(smooth);
    },
    [applyTransform]
  );

  const zoomAround = useCallback(
    (newScale: number, clientX: number, clientY: number, smooth = false) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, newScale));
      const rect = vp.getBoundingClientRect();
      const px = clientX - rect.left;
      const py = clientY - rect.top;
      const { tx, ty, scale } = tfRef.current;
      const wx = (px - tx) / scale;
      const wy = (py - ty) / scale;
      tfRef.current = {
        scale: clamped,
        tx: px - wx * clamped,
        ty: py - wy * clamped
      };
      applyTransform(smooth);
    },
    [applyTransform]
  );

  const nudgeZoom = useCallback(
    (delta: number) => {
      const vp = viewportRef.current;
      if (!vp) return;
      const rect = vp.getBoundingClientRect();
      zoomAround(
        tfRef.current.scale + delta,
        rect.left + rect.width / 2,
        rect.top + rect.height / 2,
        true
      );
    },
    [zoomAround]
  );

  // Lock page scroll, bind Escape, and center ONCE when opening (never re-trigger on parent re-renders!)
  const prevCenterIdRef = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      prevCenterIdRef.current = null;
      return;
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
    };
    window.addEventListener("keydown", onKey);
    prevCenterIdRef.current = center.id;
    const raf = window.requestAnimationFrame(() => recenter(false));
    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKey);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // Smoothly recenter ONLY when center word genuinely changes while already open
  useEffect(() => {
    if (!open) return;
    if (prevCenterIdRef.current === center.id) return;
    prevCenterIdRef.current = center.id;
    setSelected(null);
    recenter(true, tfRef.current.scale);
  }, [center.id, open, recenter]);

  // Non-passive wheel listener for smooth desktop/trackpad zoom
  useEffect(() => {
    const vp = viewportRef.current;
    if (!open || !vp) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.91;
      zoomAround(tfRef.current.scale * factor, e.clientX, e.clientY, false);
    };
    vp.addEventListener("wheel", onWheel, { passive: false });
    return () => vp.removeEventListener("wheel", onWheel);
  }, [open, zoomAround]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragRef.current.movedDist = 0;

    if (pointersRef.current.size === 1) {
      dragRef.current.active = true;
      dragRef.current.startX = e.clientX;
      dragRef.current.startY = e.clientY;
      dragRef.current.startTx = tfRef.current.tx;
      dragRef.current.startTy = tfRef.current.ty;
    } else if (pointersRef.current.size === 2) {
      dragRef.current.active = false;
      const pts = Array.from(pointersRef.current.values());
      dragRef.current.pinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      dragRef.current.pinchScale = tfRef.current.scale;
      dragRef.current.pinchCx = (pts[0].x + pts[1].x) / 2;
      dragRef.current.pinchCy = (pts[0].y + pts[1].y) / 2;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y);
      const factor = dist / dragRef.current.pinchDist;
      zoomAround(
        dragRef.current.pinchScale * factor,
        dragRef.current.pinchCx,
        dragRef.current.pinchCy,
        false
      );
      dragRef.current.movedDist = 99;
    } else if (dragRef.current.active) {
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      dragRef.current.movedDist = Math.max(dragRef.current.movedDist, Math.hypot(dx, dy));
      if (dragRef.current.movedDist > 5) {
        tfRef.current.tx = dragRef.current.startTx + dx;
        tfRef.current.ty = dragRef.current.startTy + dy;
        applyTransform(false);
      }
    }
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size === 0) {
      dragRef.current.active = false;
      const target = e.target as HTMLElement | null;
      if (dragRef.current.movedDist < 6 && !target?.closest("button")) {
        setSelected(null);
        onClearTransient?.();
      }
    }
  };

  const speakWord = (lemma: string, key: string) => {
    speechSynthesizer.speakWord(lemma, accent, speechRate, voiceGender, key);
  };

  const handleNodeTap = (node: ConstellationNode) => {
    if (dragRef.current.movedDist > 7) return;
    const now = Date.now();
    if (
      lastTapRef.current.id === node.id &&
      now - lastTapRef.current.at < 340 &&
      node.kind !== "episode"
    ) {
      lastTapRef.current = { id: "", at: 0 };
      setSelected(null);
      onHopToNode(node);
      return;
    }
    lastTapRef.current = { id: node.id, at: now };
    onClearTransient?.();
    setSelected({ kind: "node", node });
  };

  if (!open) return null;

  // Resolve currently previewed item for the floating bottom Liquid Glass sheet
  const sheetWord: VocabWord | null =
    selected?.kind === "center"
      ? center
      : selected?.kind === "node"
        ? selected.node?.word ?? null
        : null;
  const sheetNode = selected?.kind === "node" ? selected.node : undefined;
  const sheetProg = sheetWord ? progressMap[sheetWord.id] : undefined;
  const sheetHard = sheetProg?.manualOverride === "hard";
  const sheetMastered =
    sheetProg?.manualOverride === "slashed" || sheetProg?.status === "mastered";
  const hasBottomSheet = Boolean(selected || transientSynonym);

  const centerPhonetic =
    accent === "en-US" && center.phoneticUS ? center.phoneticUS : center.phoneticUK;

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#F2F6FC] text-black dark:bg-[#090B10] dark:text-white"
      >
        {/* 1. Floating Liquid Glass Top HUD */}
        <div className="pointer-events-none absolute inset-x-0 top-0 z-30 mx-auto flex w-full max-w-[680px] items-center justify-between gap-2 px-4 pt-[max(0.85rem,env(safe-area-inset-top))]">
          <div className="pointer-events-auto flex min-w-0 items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              aria-label="关闭全屏星图"
              className="lg-chrome flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-black transition active:scale-92 dark:text-white"
            >
              <X className="h-[18px] w-[18px] stroke-[2.1]" />
            </button>

            {trail.length > 0 ? (
              <button
                type="button"
                onClick={onStepBack}
                className="lg-chrome inline-flex h-9 items-center gap-0.5 rounded-full pl-2 pr-3 text-[13px] font-medium text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
              >
                <ChevronLeft className="h-4 w-4 stroke-[2.2]" />
                <span className="font-editorial max-w-[100px] truncate">
                  {trail[trail.length - 1].lemma}
                </span>
              </button>
            ) : (
              <div className="lg-chrome inline-flex h-9 max-w-[156px] items-center gap-1.5 rounded-full px-3 text-[13px] font-medium text-black dark:text-white">
                <span className="h-[6px] w-[6px] shrink-0 rounded-full bg-[#007AFF] dark:bg-[#0A84FF]" />
                <span className="truncate">{topicTitle ? `${topicTitle} · 词网` : "词海星图"}</span>
              </div>
            )}

            {loadingNodeLabel && (
              <span className="lg-chrome inline-flex h-8 items-center gap-1 rounded-full px-2.5 text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF]">
                <Loader2 className="h-3 w-3 animate-spin" />
                {loadingNodeLabel}
              </span>
            )}
          </div>

          <div className="pointer-events-auto flex shrink-0 items-center gap-1.5">
            <span
              ref={zoomReadoutRef}
              className="lg-chrome ios-num inline-flex h-9 items-center rounded-full px-3 text-[12px] font-semibold text-[rgba(60,60,67,0.7)] dark:text-[rgba(235,235,245,0.7)]"
            >
              标准 0.84x
            </span>
            <button
              type="button"
              onClick={onShuffle}
              aria-label="随机换一词"
              className="lg-chrome flex h-9 w-9 items-center justify-center rounded-full text-[#007AFF] transition active:scale-92 dark:text-[#0A84FF]"
            >
              <Shuffle className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* 2. Interactive Freeform Pan + Pinch-Zoom Viewport */}
        <div
          ref={viewportRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative flex-1 touch-none select-none overflow-hidden bg-[radial-gradient(circle_at_50%_42%,#FFFFFF_0%,#EEF4FC_100%)] active:cursor-grabbing dark:bg-[radial-gradient(circle_at_50%_42%,#181D27_0%,#080A0F_100%)]"
          style={{ cursor: "grab" }}
        >
          {/* Subtle Synchronized Apple Freeform Dot-Grid */}
          <div
            ref={dotsRef}
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 opacity-100 [background-image:radial-gradient(circle,rgba(60,60,67,0.13)_1.1px,transparent_1.1px)] dark:[background-image:radial-gradient(circle,rgba(235,235,245,0.13)_1.1px,transparent_1.1px)]"
            style={{ backgroundSize: "26px 26px" }}
          />

          {/* Virtual 1000x1000 Spatial World */}
          <div
            ref={worldRef}
            className="absolute left-0 top-0 h-[1000px] w-[1000px] origin-top-left will-change-transform"
          >
            {/* SVG Orbital Guides & Spokes */}
            <svg
              aria-hidden="true"
              viewBox="0 0 1000 1000"
              className="pointer-events-none absolute inset-0 h-full w-full"
            >
              <circle
                cx={WORLD_CENTER}
                cy={WORLD_CENTER}
                r="170"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.1"
                strokeDasharray="4 5"
                className="text-[#007AFF]/18 dark:text-[#0A84FF]/22"
              />
              {lodTier === "overview" && (
                <>
                  <circle
                    cx={WORLD_CENTER}
                    cy={WORLD_CENTER}
                    r="290"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="0.9"
                    strokeDasharray="3 6"
                    className="text-black/10 dark:text-white/10"
                  />
                  {positionedRing2.map(({ sat, parent, x, y }) => (
                    <line
                      key={sat.id}
                      x1={parent.x}
                      y1={parent.y}
                      x2={x}
                      y2={y}
                      stroke="currentColor"
                      strokeWidth="1"
                      strokeDasharray="3 4"
                      className="text-black/14 dark:text-white/14"
                    />
                  ))}
                </>
              )}

              {positioned.map(({ node, x, y }) => {
                const cls =
                  node.kind === "episode"
                    ? "text-[#5856D6]/38 dark:text-[#7D7AFF]/42"
                    : node.kind === "synonym"
                      ? "text-[#007AFF]/36 dark:text-[#0A84FF]/42"
                      : node.kind === "antonym"
                        ? "text-[#FF9500]/42 dark:text-[#FF9F0A]/46"
                        : node.kind === "word_family"
                          ? "text-[#00A6B8]/40 dark:text-[#32ADE6]/44"
                          : node.kind === "dk_scene"
                            ? "text-[#34C759]/40 dark:text-[#30D158]/44"
                            : "text-black/18 dark:text-white/18";
                return (
                  <line
                    key={node.id}
                    x1={WORLD_CENTER}
                    y1={WORLD_CENTER}
                    x2={x}
                    y2={y}
                    stroke="currentColor"
                    strokeWidth="1.4"
                    strokeDasharray={
                      node.kind === "episode" || node.kind === "antonym" ? "5 4" : undefined
                    }
                    className={cls}
                  />
                );
              })}
            </svg>

            {/* Midpoint Relation Labels (Standard & Deep Dive LOD) */}
            {lodTier !== "overview" &&
              positioned.map(({ node, x, y }) => (
                <div
                  key={`rel:${node.id}`}
                  style={{
                    left: `${(WORLD_CENTER + x) / 2}px`,
                    top: `${(WORLD_CENTER + y) / 2}px`
                  }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                >
                  <span className="rounded-full border border-black/[0.06] bg-white/90 px-2 py-0.5 text-[10.5px] font-medium text-[rgba(60,60,67,0.52)] dark:border-white/[0.1] dark:bg-[#1C1C1E]/90 dark:text-[rgba(235,235,245,0.48)]">
                    {node.relationLabel}
                  </span>
                </div>
              ))}

            {/* 2-Hop Ghost Satellites (Overview < 0.85x LOD only) */}
            {lodTier === "overview" &&
              positionedRing2.map(({ sat, x, y }) => (
                <div
                  key={sat.id}
                  style={{ left: `${x}px`, top: `${y}px` }}
                  className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2"
                >
                  <div className="font-editorial rounded-full border border-black/[0.06] bg-white/75 px-3 py-1 text-[13px] font-medium text-[rgba(60,60,67,0.58)] backdrop-blur-sm dark:border-white/[0.1] dark:bg-[#1C1C1E]/75 dark:text-[rgba(235,235,245,0.55)]">
                    {sat.label}
                  </div>
                </div>
              ))}

            {/* Center Anchor Node (Morphs smoothly across all 3 LOD levels) */}
            <div
              style={{ left: `${WORLD_CENTER}px`, top: `${WORLD_CENTER}px` }}
              className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
            >
              <div className="relative flex flex-col items-center">
                <span
                  aria-hidden="true"
                  className="ocean-sonar pointer-events-none absolute -inset-3 rounded-[28px] bg-[#007AFF]/18 dark:bg-[#0A84FF]/24"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    if (dragRef.current.movedDist > 7) return;
                    onClearTransient?.();
                    setSelected({ kind: "center" });
                  }}
                  className={`relative min-w-[128px] max-w-[186px] rounded-[22px] bg-[#007AFF] px-4 py-3 text-center text-white shadow-[0_12px_30px_rgba(0,122,255,0.34),inset_0_1px_0_rgba(255,255,255,0.32)] transition active:scale-96 dark:bg-[#0A84FF] ${
                    selected?.kind === "center" ? "ring-4 ring-[#007AFF]/30" : ""
                  }`}
                >
                  <div className="flex items-center justify-center gap-1.5">
                    <span className="font-editorial truncate text-[18px] font-bold leading-none">
                      {center.lemma}
                    </span>
                    <span
                      role="button"
                      tabIndex={-1}
                      onClick={(e) => {
                        e.stopPropagation();
                        speakWord(center.lemma, `ff:${center.id}`);
                      }}
                      className="inline-flex shrink-0 opacity-90"
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                    </span>
                  </div>

                  {lodTier !== "overview" && (
                    <div className="mt-1 truncate text-[11.5px] font-medium text-white/90">
                      {center.pos} {shortMeaning(center.coreMeaningZh, 10)}
                    </div>
                  )}

                  {lodTier === "deep" && (
                    <div className="mt-1.5 space-y-0.5 border-t border-white/25 pt-1.5 text-[10px] leading-snug text-white/85">
                      {centerPhonetic && <div>{centerPhonetic}</div>}
                      {(center.etymologyHint || center.englishCue) && (
                        <div className="line-clamp-2">
                          {center.etymologyHint || center.englishCue}
                        </div>
                      )}
                    </div>
                  )}
                </button>
              </div>
            </div>

            {/* 1-Hop Neighbor Nodes (Morphs smoothly across all 3 LOD levels) */}
            {positioned.map(({ node, x, y }) => {
              const w = node.word;
              const isEp = node.kind === "episode";
              const isSelected = selected?.kind === "node" && selected.node?.id === node.id;
              const dotCls = isEp
                ? "bg-[#5856D6] dark:bg-[#7D7AFF]"
                : node.kind === "antonym"
                  ? "bg-[#FF9500] dark:bg-[#FF9F0A]"
                  : node.kind === "word_family"
                    ? "bg-[#00A6B8] dark:bg-[#32ADE6]"
                    : node.kind === "dk_scene"
                      ? "bg-[#34C759] dark:bg-[#30D158]"
                      : node.weak
                        ? "bg-[#FF3B30] dark:bg-[#FF453A]"
                        : node.mastered
                          ? "bg-[#34C759] dark:bg-[#30D158]"
                          : node.kind === "synonym"
                            ? "bg-[#007AFF] dark:bg-[#0A84FF]"
                            : "bg-[rgba(60,60,67,0.35)] dark:bg-[rgba(235,235,245,0.35)]";
              const phonetic =
                w && (accent === "en-US" && w.phoneticUS ? w.phoneticUS : w.phoneticUK);
              const clue = w?.etymologyHint || w?.englishCue;

              return (
                <div
                  key={`${center.id}:${node.id}`}
                  style={{ left: `${x}px`, top: `${y}px` }}
                  className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
                >
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNodeTap(node);
                    }}
                    className={`min-w-[100px] max-w-[144px] rounded-[18px] bg-white/94 px-3 py-2 text-left shadow-[0_6px_18px_rgba(0,0,0,0.065),0_1px_2px_rgba(0,0,0,0.04)] backdrop-blur-md transition active:scale-96 dark:bg-[#222226]/94 dark:shadow-[0_8px_24px_rgba(0,0,0,0.45)] ${
                      isSelected
                        ? "border-[1.5px] border-[#007AFF] ring-4 ring-[#007AFF]/15 dark:border-[#0A84FF] dark:ring-[#0A84FF]/22"
                        : "border border-black/[0.06] dark:border-white/[0.1]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {isEp ? (
                          <Clapperboard className="h-3.5 w-3.5 shrink-0 text-[#5856D6] dark:text-[#7D7AFF]" />
                        ) : (
                          <span className={`h-[7px] w-[7px] shrink-0 rounded-full ${dotCls}`} />
                        )}
                        <span
                          className={`${isEp ? "" : "font-editorial"} truncate text-[15px] font-bold leading-tight text-black dark:text-white`}
                        >
                          {node.label}
                        </span>
                      </div>

                      {lodTier === "deep" && !isEp && (
                        <span
                          role="button"
                          tabIndex={-1}
                          onClick={(e) => {
                            e.stopPropagation();
                            speakWord(w?.lemma ?? node.label, `ff:n:${node.id}`);
                          }}
                          className="shrink-0 text-[#007AFF] dark:text-[#0A84FF]"
                        >
                          <Volume2 className="h-3 w-3" />
                        </span>
                      )}
                    </div>

                    {/* LOD 2+ (Standard & Deep Dive): Concise Meaning */}
                    {lodTier !== "overview" && (
                      <div className="mt-1 truncate text-[11.5px] leading-snug text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.68)]">
                        {w ? (
                          <>
                            <span className="font-editorial mr-1 italic text-[#007AFF] dark:text-[#0A84FF]">
                              {w.pos}
                            </span>
                            {shortMeaning(w.coreMeaningZh, 9)}
                          </>
                        ) : (
                          node.sublabel || node.relationLabel
                        )}
                      </div>
                    )}

                    {/* LOD 3 Only (Deep Dive > 1.35x): Phonetic + Mnemonic Micro Card */}
                    {lodTier === "deep" && (phonetic || clue) && (
                      <div className="ios-hairline-t mt-1.5 space-y-0.5 pt-1.5">
                        {phonetic && (
                          <div className="truncate text-[10px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                            {phonetic}
                          </div>
                        )}
                        {clue && (
                          <div className="line-clamp-2 text-[10px] leading-snug text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
                            {clue}
                          </div>
                        )}
                      </div>
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* 3. One-Handed Bottom-Right Floating Liquid Glass Zoom Dock */}
        <div
          className={`absolute right-4 z-30 flex flex-col items-center gap-2 transition-all duration-200 ${
            hasBottomSheet
              ? "bottom-[calc(15.6rem+env(safe-area-inset-bottom))]"
              : "bottom-[max(3.6rem,calc(env(safe-area-inset-bottom)+3rem))]"
          }`}
        >
          <div className="lg-chrome flex flex-col overflow-hidden rounded-full">
            <button
              type="button"
              onClick={() => nudgeZoom(0.26)}
              aria-label="放大画布"
              className="flex h-10 w-10 items-center justify-center text-black transition active:opacity-50 dark:text-white"
            >
              <Plus className="h-[18px] w-[18px]" />
            </button>
            <div className="ios-hairline-t mx-2" />
            <button
              type="button"
              onClick={() => nudgeZoom(-0.22)}
              aria-label="缩小画布"
              className="flex h-10 w-10 items-center justify-center text-black transition active:opacity-50 dark:text-white"
            >
              <Minus className="h-[18px] w-[18px]" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => recenter(true)}
            aria-label="居中复位"
            className="lg-chrome flex h-10 w-10 items-center justify-center rounded-full text-[#007AFF] transition active:scale-92 dark:text-[#0A84FF]"
          >
            <Crosshair className="h-[18px] w-[18px]" />
          </button>
        </div>

        {/* Subtle Bottom Gesture Hint when no preview sheet is active */}
        {!hasBottomSheet && (
          <div className="pointer-events-none absolute inset-x-0 bottom-[max(1.2rem,env(safe-area-inset-bottom))] z-20 flex justify-center px-4">
            <div className="lg-chrome rounded-full px-3.5 py-1.5 text-[12px] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.66)]">
              拖动平移 · 缩放展开词卡 · 轻点预览 / 双击设中心
            </div>
          </div>
        )}

        {/* 4. Floating Bottom Liquid Glass Preview Sheet (Single-Tap Node or Uncatalogued Synonym) */}
        <AnimatePresence>
          {(selected || transientSynonym) && (
            <motion.div
              initial={{ y: 140, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 140, opacity: 0 }}
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
              className="pointer-events-none absolute inset-x-0 bottom-0 z-40 mx-auto w-full max-w-[460px] px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
            >
              {transientSynonym ? (
                <div className="lg-sheet pointer-events-auto space-y-3 rounded-[24px] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span className="font-editorial text-[22px] font-bold leading-none text-black dark:text-white">
                          {transientSynonym.lemma}
                        </span>
                        <span className="rounded-full bg-[#007AFF]/12 px-2 py-0.5 text-[11.5px] font-semibold text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]">
                          词海暂未收录
                        </span>
                      </div>
                      <p className="mt-1.5 text-[14px] text-[rgba(60,60,67,0.72)] dark:text-[rgba(235,235,245,0.7)]">
                        {transientSynonym.zh || transientSynonym.en || "可一键检索并收入词海"}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onClearTransient?.()}
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[rgba(118,118,128,0.14)] text-[rgba(60,60,67,0.68)] dark:text-[rgba(235,235,245,0.68)]"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                  {onIngestSynonym && (
                    <button
                      type="button"
                      disabled={addingWord}
                      onClick={() => onIngestSynonym(transientSynonym.lemma)}
                      className="lg-btn-primary flex h-10 w-full items-center justify-center gap-1.5 rounded-full text-[14px] font-semibold"
                    >
                      {addingWord ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Plus className="h-4 w-4" />
                      )}
                      收录至词海并设为中心
                    </button>
                  )}
                </div>
              ) : (
                <div className="lg-sheet pointer-events-auto space-y-3 rounded-[24px] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-baseline gap-2">
                        <span
                          className={`${sheetNode?.kind === "episode" ? "" : "font-editorial"} text-[22px] font-bold leading-none text-black dark:text-white`}
                        >
                          {sheetWord?.lemma ?? sheetNode?.label}
                        </span>
                        {sheetWord?.phoneticUK && (
                          <span className="text-[13px] text-[rgba(60,60,67,0.48)] dark:text-[rgba(235,235,245,0.44)]">
                            {accent === "en-US" && sheetWord.phoneticUS
                              ? sheetWord.phoneticUS
                              : sheetWord.phoneticUK}
                          </span>
                        )}
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11.5px] font-semibold ${
                            sheetNode?.kind === "episode"
                              ? "bg-[#5856D6]/12 text-[#5856D6] dark:bg-[#5E5CE6]/22 dark:text-[#7D7AFF]"
                              : sheetNode?.kind === "antonym"
                                ? "bg-[#FF9500]/14 text-[#C96A00] dark:bg-[#FF9F0A]/22 dark:text-[#FFB340]"
                                : sheetNode?.kind === "word_family"
                                  ? "bg-[#00A6B8]/12 text-[#007D8C] dark:bg-[#32ADE6]/22 dark:text-[#64D2FF]"
                                  : sheetNode?.kind === "dk_scene"
                                    ? "bg-[#34C759]/14 text-[#1E8E3E] dark:bg-[#30D158]/20 dark:text-[#63E686]"
                                    : "bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
                          }`}
                        >
                          {selected?.kind === "center"
                            ? "当前中心词"
                            : sheetNode?.relationLabel ?? "关联词"}
                        </span>
                      </div>

                      <p className="mt-1.5 text-[14px] leading-snug text-[rgba(60,60,67,0.75)] dark:text-[rgba(235,235,245,0.74)]">
                        {sheetWord
                          ? `${sheetWord.pos} ${sheetWord.coreMeaningZh}`
                          : sheetNode?.kind === "episode"
                            ? `${sheetNode.sublabel ?? "互动剧场"} · 点击可直接重游该剧目语境`
                            : "点击「设为新中心」实时检索全库释义并展开词网"}
                      </p>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {sheetNode?.kind !== "episode" && (
                        <button
                          type="button"
                          onClick={() => {
                            const lemma = sheetWord?.lemma ?? sheetNode?.label;
                            if (lemma) speakWord(lemma, `ff:sheet:${lemma}`);
                          }}
                          aria-label="朗读单词"
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-[#007AFF]/12 text-[#007AFF] dark:bg-[#0A84FF]/20 dark:text-[#0A84FF]"
                        >
                          <Volume2
                            className={`h-4 w-4 ${
                              audioState.status === "playing" &&
                              audioState.activeKey?.startsWith("ff:sheet:")
                                ? "animate-pulse"
                                : ""
                            }`}
                          />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setSelected(null)}
                        aria-label="关闭速览"
                        className="flex h-8 w-8 items-center justify-center rounded-full bg-[rgba(118,118,128,0.12)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.28)] dark:text-[rgba(235,235,245,0.68)]"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  </div>

                  {sheetWord && (sheetWord.etymologyHint || sheetWord.englishCue) && (
                    <p className="rounded-[12px] bg-[#F5F5F9] px-3 py-2 text-[12.5px] leading-relaxed text-[rgba(60,60,67,0.72)] dark:bg-[#2C2C2E] dark:text-[rgba(235,235,245,0.72)]">
                      {sheetWord.etymologyHint || sheetWord.englishCue}
                    </p>
                  )}

                  <div className="flex items-center gap-2 pt-0.5">
                    {sheetWord && (
                      <>
                        <button
                          type="button"
                          onClick={() => onMarkWord(sheetWord.id, "hard")}
                          className={`inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium transition active:scale-95 ${
                            sheetHard
                              ? "bg-[#FF3B30]/12 text-[#FF3B30] dark:bg-[#FF453A]/20 dark:text-[#FF453A]"
                              : "bg-[rgba(118,118,128,0.12)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.28)] dark:text-[rgba(235,235,245,0.66)]"
                          }`}
                        >
                          <Flame className="h-3.5 w-3.5" />
                          标难
                        </button>
                        <button
                          type="button"
                          onClick={() => onMarkWord(sheetWord.id, "slashed")}
                          className={`inline-flex h-9 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium transition active:scale-95 ${
                            sheetMastered
                              ? "bg-[#34C759]/14 text-[#28A745] dark:bg-[#30D158]/20 dark:text-[#30D158]"
                              : "bg-[rgba(118,118,128,0.12)] text-[rgba(60,60,67,0.68)] dark:bg-[rgba(118,118,128,0.28)] dark:text-[rgba(235,235,245,0.66)]"
                          }`}
                        >
                          <Check className="h-3.5 w-3.5" />
                          已掌握
                        </button>
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        if (selected?.kind === "center") {
                          setSelected(null);
                          onOpenWordNote(center);
                        } else if (sheetNode?.kind === "episode" && sheetNode.episodeId) {
                          setSelected(null);
                          onLaunchEpisode(sheetNode.episodeId);
                        } else if (sheetNode) {
                          setSelected(null);
                          onHopToNode(sheetNode);
                        }
                      }}
                      className={`ml-auto inline-flex h-9 items-center gap-1 rounded-full px-4 text-[13px] font-semibold text-white transition active:scale-95 ${
                        sheetNode?.kind === "episode"
                          ? "bg-[#5856D6] dark:bg-[#5E5CE6]"
                          : "bg-[#007AFF] dark:bg-[#0A84FF]"
                      }`}
                    >
                      <span>
                        {selected?.kind === "center"
                          ? "进完整笔记"
                          : sheetNode?.kind === "episode"
                            ? "重游剧场"
                            : "设为新中心"}
                      </span>
                      <ChevronRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </AnimatePresence>
  );
}
