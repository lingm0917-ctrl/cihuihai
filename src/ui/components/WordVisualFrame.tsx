import { useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, Expand, Image as ImageIcon, Loader2, X } from "lucide-react";
import type { WordVisualPayload } from "../../adapters/apiClient";
import { resolveMediaUrl } from "../../adapters/mediaUrl";
import { GlassIconDroplet } from "../glass/LiquidGlass";

interface WordVisualFrameProps {
  visual?: WordVisualPayload | null;
  loading?: boolean;
  /**
   * stage = 1: anti-spoiler mode — shows text-free dk_spot / wanx_dk only;
   *            hides labeled dk_plate diagrams and Chinese captions until Stage 2.
   * stage = 2: full review mode — reveals dk_plate cutaways, captions, and full-page DK lightbox.
   */
  stage?: 1 | 2;
  compact?: boolean;
  errorMessage?: string | null;
  onRequestGenerate?: () => void;
}

/**
 * Multi-tier DK Visual Dictionary + Wanx Flat Gouache Illustration Renderer
 * with built-in full-page DK unit diagram lightbox zoom.
 */
export function WordVisualFrame({
  visual,
  loading = false,
  stage = 2,
  compact = false,
  errorMessage = null,
  onRequestGenerate
}: WordVisualFrameProps) {
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [imgErr, setImgErr] = useState(false);

  if (loading) {
    return (
      <div
        className={`flex w-full flex-col items-center justify-center gap-1.5 rounded-2xl border border-black/[0.05] bg-black/[0.025] text-[#86868B] dark:border-white/[0.07] dark:bg-white/[0.04] dark:text-[#98989D] ${
          compact ? "h-28" : "h-36"
        }`}
      >
        <Loader2 className="h-4 w-4 animate-spin text-[#007AFF] dark:text-[#64B5FF]" />
        <span className="text-[11px]">正在准备 DK 风格联想配图...</span>
      </div>
    );
  }

  if (!visual || visual.status !== "ready") {
    if (!onRequestGenerate && !errorMessage) return null;
    return (
      <div className="space-y-1.5">
        {onRequestGenerate && (
          <button
            type="button"
            onClick={onRequestGenerate}
            className="flex h-10 w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-black/[0.12] bg-black/[0.02] text-xs font-medium text-[#6E6E73] transition hover:border-[#007AFF]/40 hover:text-[#007AFF] dark:border-white/[0.14] dark:bg-white/[0.03] dark:text-[#AEAEB2] dark:hover:text-[#64B5FF]"
          >
            <ImageIcon className="h-3.5 w-3.5" />
            生成联想配图
          </button>
        )}
        {errorMessage && (
          <p className="rounded-xl bg-[#FF9500]/10 px-3 py-1.5 text-center text-[11px] font-medium text-[#B25000] dark:bg-[#FF9F0A]/15 dark:text-[#FFD180]">
            {errorMessage}
          </p>
        )}
      </div>
    );
  }

  const kind = visual.kind ?? "text_only";
  const imageSrc = resolveMediaUrl(visual.imageUrl);
  const plateSrc = resolveMediaUrl(visual.plateUrl);

  // 1. Pure text mnemonic fallback (never show ugly placeholder SVG!)
  if (kind === "text_only" || !imageSrc || imgErr) {
    if (stage === 2 && visual.mnemonicCaption) {
      return (
        <div className="rounded-2xl border border-black/[0.06] bg-black/[0.025] px-3.5 py-2.5 text-xs leading-relaxed text-[#515154] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-[#C7C7CC]">
          <span className="font-semibold text-[#1D1D1F] dark:text-white">画面联想：</span>
          {visual.mnemonicCaption}
        </div>
      );
    }
    return null;
  }

  // 2. Stage 1 anti-spoiler guard for labeled DK cutaway plates (like Earth / Volcano / Road)
  if (stage === 1 && kind === "dk_plate") {
    return (
      <div className="flex items-center justify-between gap-2 rounded-2xl border border-black/[0.06] bg-black/[0.025] px-3.5 py-2.5 text-xs text-[#6E6E73] dark:border-white/[0.08] dark:bg-white/[0.04] dark:text-[#AEAEB2]">
        <span className="inline-flex items-center gap-1.5">
          <BookOpen className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
          已收录 {visual.dkTitle || "DK 场景剖面图解"}
        </span>
        <span className="text-[11px] text-[#86868B]">揭晓释义后展开防剧透</span>
      </div>
    );
  }

  const isPlate = kind === "dk_plate";
  const imgMaxHeight = isPlate
    ? compact
      ? "max-h-[184px]"
      : "max-h-[216px]"
    : compact
      ? "max-h-[116px]"
      : "max-h-[148px]";

  return (
    <>
      <div className="overflow-hidden rounded-2xl border border-black/[0.07] bg-white shadow-[0_2px_10px_rgba(0,0,0,0.04)] dark:border-white/[0.12]">
        {/* Pure white studio stage — strict overflow containment so diagram never overlaps footer */}
        <div
          onClick={() => plateSrc && stage === 2 && setLightboxOpen(true)}
          className={`relative flex w-full items-center justify-center overflow-hidden bg-white p-2.5 ${
            plateSrc && stage === 2 ? "cursor-zoom-in" : ""
          }`}
        >
          <img
            src={imageSrc}
            alt={visual.dkTitle || visual.sceneConcept || "词汇联想图"}
            loading="lazy"
            onError={() => setImgErr(true)}
            className={`${imgMaxHeight} w-auto max-w-full rounded-lg object-contain`}
          />
        </div>

        {/* Stage 2 Footer Bar: caption / DK unit source + clean non-overlapping full-page button */}
        {stage === 2 && (visual.mnemonicCaption || visual.dkTitle || plateSrc) && (
          <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] bg-[#FAFAFC] px-3 py-2 text-[11.5px] text-[#515154] dark:border-white/[0.08] dark:bg-[#242426] dark:text-[#D1D1D6]">
            <div className="min-w-0 flex-1">
              {visual.mnemonicCaption ? (
                <span className="leading-snug">
                  <span className="font-semibold text-[#1D1D1F] dark:text-white">画面联想：</span>
                  {visual.mnemonicCaption}
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 truncate font-medium">
                  <BookOpen className="h-3.5 w-3.5 shrink-0 text-[#007AFF] dark:text-[#64B5FF]" />
                  <span className="truncate">{visual.dkTitle || "DK 原书图解"}</span>
                </span>
              )}
            </div>
            {plateSrc && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }}
                aria-label="放大查看 DK 原书关联图解"
                className="inline-flex h-6 shrink-0 items-center gap-1 rounded-full bg-[#007AFF]/[0.1] px-2.5 text-[11px] font-semibold text-[#0066CC] transition hover:bg-[#007AFF]/[0.18] active:scale-95 dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
              >
                <Expand className="h-3 w-3" />
                看整页
              </button>
            )}
          </div>
        )}
      </div>

      {/* Full-Screen DK Unit Plate Lightbox Modal */}
      <AnimatePresence>
        {lightboxOpen && plateSrc && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setLightboxOpen(false)}
            className="fixed inset-0 z-[70] flex flex-col bg-black/78 backdrop-blur-md"
          >
            <div className="flex shrink-0 items-center justify-between px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top))]">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-white">
                  {visual.dkTitle || "DK 英语 10000 词 · 原书图解"}
                </div>
                <div className="text-[11px] text-white/65">
                  轻点空白处关闭 · 同主题关联词汇一目了然
                </div>
              </div>
              <GlassIconDroplet
                onClick={(e) => {
                  e.stopPropagation();
                  setLightboxOpen(false);
                }}
                ariaLabel="关闭图解大图"
                overMedia
                size="sm"
              >
                <X className="h-4 w-4" />
              </GlassIconDroplet>
            </div>

            <div
              onClick={(e) => e.stopPropagation()}
              className="flex flex-1 items-center justify-center overflow-auto px-3 pb-6"
            >
              <motion.img
                initial={{ scale: 0.94, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                exit={{ scale: 0.94, opacity: 0 }}
                src={plateSrc}
                alt={visual.dkTitle || "DK 完整图解页"}
                className="max-h-[82dvh] w-auto max-w-full rounded-2xl bg-white shadow-2xl"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
