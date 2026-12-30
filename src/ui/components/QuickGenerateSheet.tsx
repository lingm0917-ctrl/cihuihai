import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Wand2, X } from "lucide-react";
import type { StoryGenre } from "../../domain/vocab";
import { GlassIconDroplet } from "../glass/LiquidGlass";

interface QuickGenerateSheetProps {
  chapter: {
    id: string;
    order: number;
    titleZh: string;
    titleEn: string;
    remainingWords: number;
    totalWords: number;
    recommendedGenres?: StoryGenre[];
  } | null;
  onGenerate: (params: {
    chapterId: string;
    genre: StoryGenre;
    userCustomHook?: string;
  }) => Promise<void>;
  onClose: () => void;
}

const GENRES: Array<{ id: StoryGenre; label: string }> = [
  { id: "mystery", label: "悬疑推理" },
  { id: "survival", label: "极限求生" },
  { id: "scifi", label: "科幻赛博" },
  { id: "sitcom", label: "留学轻喜剧" },
  { id: "business", label: "职场商战" }
];

/**
 * Compact concentric Liquid Glass bottom sheet for launching a fresh AI stage play
 * directly from any chapter card on Home — zero detours to Settings.
 */
export function QuickGenerateSheet({
  chapter,
  onGenerate,
  onClose
}: QuickGenerateSheetProps) {
  const [genre, setGenre] = useState<StoryGenre>("mystery");
  const [hook, setHook] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!chapter) return;
    const defaultGenre = chapter.recommendedGenres?.[0] ?? "mystery";
    setGenre(defaultGenre);
    setHook("");
    setError(null);
  }, [chapter]);

  const handleSubmit = async () => {
    if (!chapter || submitting) return;
    setSubmitting(true);
    setError(null);
    try {
      await onGenerate({
        chapterId: chapter.id,
        genre,
        userCustomHook: hook.trim() || undefined
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "生成失败，请稍后重试");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {chapter && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => !submitting && onClose()}
            className="fixed inset-0 z-40 bg-black/28 backdrop-blur-[2px] dark:bg-black/50"
          />
          <motion.div
            initial={{ opacity: 0, y: 32, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ type: "spring", damping: 30, stiffness: 380 }}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[460px] px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="lg-sheet rounded-[34px] p-4">
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-black/[0.14] dark:bg-white/[0.2]" />

              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.12em] text-[#86868B] dark:text-[#8E8E93]">
                    {chapter.id.startsWith("dk")
                      ? `DK 主题剧场 · ${String(Math.max(1, chapter.order - 100)).padStart(2, "0")}`
                      : `AI 续写新幕 · Ch.${String(chapter.order).padStart(2, "0")}`}
                  </p>
                  <h3 className="font-editorial mt-0.5 truncate text-xl font-bold text-[#1D1D1F] dark:text-white">
                    {chapter.titleZh}
                  </h3>
                  <p className="mt-0.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
                    自动抽取 6 个本章未学新词（剩余 {chapter.remainingWords}/{chapter.totalWords}）+ 到期复习词
                  </p>
                </div>
                <GlassIconDroplet
                  onClick={() => !submitting && onClose()}
                  ariaLabel="关闭"
                  size="sm"
                >
                  <X className="h-4 w-4" />
                </GlassIconDroplet>
              </div>

              {/* Genre pills */}
              <div className="mt-4">
                <div className="mb-2 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
                  选择话剧风格
                </div>
                <div className="flex flex-wrap gap-2">
                  {GENRES.map((g) => {
                    const active = genre === g.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        disabled={submitting}
                        onClick={() => setGenre(g.id)}
                        className={`h-8 rounded-full px-3.5 text-xs font-medium transition ${
                          active
                            ? "bg-[#1D1D1F] text-white dark:bg-white dark:text-[#1D1D1F]"
                            : "bg-black/[0.05] text-[#3A3A3C] hover:bg-black/[0.09] dark:bg-white/[0.09] dark:text-[#D1D1D6]"
                        }`}
                      >
                        {g.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Optional hook */}
              <div className="mt-3.5">
                <input
                  type="text"
                  maxLength={80}
                  disabled={submitting}
                  value={hook}
                  onChange={(e) => setHook(e.target.value)}
                  placeholder="可选一句话设定（最多 80 字）：如“深夜博物馆停电后的失窃案”"
                  className="lg-input h-10 w-full rounded-2xl px-3.5 text-xs placeholder:text-[#86868B]"
                />
              </div>

              {error && (
                <p className="mt-2.5 rounded-2xl bg-[#FF3B30]/10 px-3 py-2 text-xs text-[#D70015] dark:bg-[#FF453A]/18 dark:text-[#FF6961]">
                  {error}
                </p>
              )}

              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleSubmit()}
                className="lg-btn-primary mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在编剧并校验台本（约 45 秒）...
                  </>
                ) : (
                  <>
                    <Wand2 className="h-4 w-4" />
                    立即生成并开演
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
