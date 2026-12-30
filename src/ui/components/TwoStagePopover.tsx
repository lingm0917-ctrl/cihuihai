import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, BookOpenCheck, Check, Flame, Loader2, Volume2, X } from "lucide-react";
import type { WordVisualPayload } from "../../adapters/apiClient";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { Accent, VoiceGender } from "../../domain/settings";
import type { UserWordProgress, VocabWord } from "../../domain/vocab";
import { GlassIconDroplet } from "../glass/LiquidGlass";
import { WordVisualFrame } from "./WordVisualFrame";

interface TwoStagePopoverProps {
  word: VocabWord | null;
  surface: string;
  stage: 1 | 2;
  accent: Accent;
  voiceGender?: VoiceGender;
  speechRate: number;
  progress?: UserWordProgress;
  visual?: WordVisualPayload | null;
  visualLoading?: boolean;
  visualError?: string | null;
  onRequestVisual?: () => void;
  onRevealChinese: () => void;
  onClose: () => void;
  onManualMark: (override: "slashed" | "hard") => void;
}

/**
 * Floating Apple HIG Concentric Liquid Glass Vocabulary Sheet (rounded-[34px]).
 * Stage 1 displays text-free minimalist SVG visual mnemonic + English context clue;
 * Stage 2 reveals Chinese meaning, visual mnemonic caption, and IELTS synonyms.
 */
export function TwoStagePopover({
  word,
  surface,
  stage,
  accent,
  voiceGender = "female",
  speechRate,
  progress,
  visual,
  visualLoading = false,
  visualError = null,
  onRequestVisual,
  onRevealChinese,
  onClose,
  onManualMark
}: TwoStagePopoverProps) {
  const audioState = useAudioState();
  const audioKey = word ? `popover:${word.id}` : "";
  const isLoading = audioState.status === "loading" && audioState.activeKey === audioKey;
  const isPlaying = audioState.status === "playing" && audioState.activeKey === audioKey;

  return (
    <AnimatePresence>
      {word && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/28 backdrop-blur-[2px] dark:bg-black/50"
          />
          <motion.div
            initial={{ opacity: 0, y: 34, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 26, scale: 0.98 }}
            transition={{ type: "spring", damping: 30, stiffness: 380 }}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[460px] px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="lg-sheet max-h-[84dvh] overflow-y-auto rounded-[34px] p-4 no-scrollbar">
              {/* Apple sheet grabber handle */}
              <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-black/[0.14] dark:bg-white/[0.2]" />

              {/* Header */}
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <h3 className="font-editorial text-[24px] font-bold leading-tight tracking-tight text-[#1D1D1F] dark:text-white">
                      {word.lemma}
                    </h3>
                    {surface.toLowerCase() !== word.lemma.toLowerCase() && (
                      <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] font-medium text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#AEAEB2]">
                        {surface}
                      </span>
                    )}
                  </div>

                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[#6E6E73] dark:text-[#98989D]">
                    {word.phoneticUK && (
                      <span className="font-mono text-[12px]">
                        {accent === "en-US" && word.phoneticUS
                          ? word.phoneticUS
                          : word.phoneticUK}
                      </span>
                    )}
                    <span className="rounded-full border border-black/[0.08] bg-black/[0.03] px-2 py-0.5 text-[11px] font-medium text-[#1D1D1F] dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-[#E5E5EA]">
                      {word.pos} · Band {word.bandLevel.toFixed(1)}
                    </span>
                  </div>
                </div>

                {/* Circular Glass Pronunciation Droplet + Close */}
                <div className="flex shrink-0 items-center gap-1.5">
                  <GlassIconDroplet
                    onClick={() =>
                      speechSynthesizer.speakWord(
                        word.lemma,
                        accent,
                        speechRate,
                        voiceGender,
                        audioKey
                      )
                    }
                    ariaLabel="播放发音"
                    active={isPlaying}
                    size="md"
                  >
                    {isLoading ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Volume2 className={`h-4 w-4 ${isPlaying ? "animate-pulse" : ""}`} />
                    )}
                  </GlassIconDroplet>
                  <GlassIconDroplet onClick={onClose} ariaLabel="关闭词卡" size="sm">
                    <X className="h-4 w-4" />
                  </GlassIconDroplet>
                </div>
              </div>

              {/* Word Visual Mnemonic Illustration (Stage 1: text-free dk_spot/wanx_dk; Stage 2: + dk_plate & caption & lightbox) */}
              {(visual?.status === "ready" || visualLoading || onRequestVisual || visualError) && (
                <div className="mt-3">
                  <WordVisualFrame
                    visual={visual}
                    loading={visualLoading}
                    stage={stage}
                    compact={stage === 2}
                    errorMessage={visualError}
                    onRequestGenerate={onRequestVisual}
                  />
                </div>
              )}

              {/* Stage 1: English context clue */}
              <div className="mt-3 rounded-2xl bg-black/[0.035] px-3.5 py-2.5 dark:bg-white/[0.06]">
                <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#6E6E73] dark:text-[#98989D]">
                  Stage 1 · 图景与语境线索（先猜 1 秒）
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#1D1D1F] dark:text-[#F5F5F7]">
                  {word.englishCue || "结合上方画面与剧情语境先猜一下词义，或点击下方揭晓中文释义。"}
                </p>
              </div>

              {/* Stage 1 CTA or Stage 2 Reveal */}
              {stage === 1 ? (
                <div className="mt-3.5 space-y-2">
                  <button
                    type="button"
                    onClick={onRevealChinese}
                    className="lg-btn-primary flex h-12 w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold"
                  >
                    Reveal Meaning · 揭晓中文与联想口诀
                    <ArrowRight className="h-4 w-4" />
                  </button>
                  <p className="text-center text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                    看图和英文线索就能懂？直接关闭继续剧情，自动记为掌握良好
                  </p>
                </div>
              ) : (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="mt-3 space-y-3"
                >
                  <div className="rounded-2xl border border-[#007AFF]/15 bg-[#007AFF]/[0.06] px-3.5 py-3 dark:border-[#0A84FF]/25 dark:bg-[#0A84FF]/[0.12]">
                    <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-[#0066CC] dark:text-[#64B5FF]">
                      Stage 2 · 核心释义与雅思考点
                    </div>
                    <p className="mt-1 text-[16px] font-semibold text-[#1D1D1F] dark:text-white">
                      {word.coreMeaningZh}
                    </p>
                    {word.etymologyHint && (
                      <p className="mt-1.5 text-xs leading-relaxed text-[#515154] dark:text-[#C7C7CC]">
                        <span className="font-semibold text-[#1D1D1F] dark:text-white">记忆钩子：</span>
                        {word.etymologyHint}
                      </p>
                    )}
                  </div>

                  {word.ieltsSynonyms.length > 0 && (
                    <div>
                      <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#98989D]">
                        雅思高频同义替换
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {word.ieltsSynonyms.map((syn) => (
                          <span
                            key={syn}
                            className="rounded-full bg-[#007AFF]/[0.09] px-2.5 py-1 text-xs font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]"
                          >
                            {syn}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {word.collocations.length > 0 && (
                    <div className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                      <span className="font-medium text-[#1D1D1F] dark:text-[#E5E5EA]">常用搭配：</span>
                      {word.collocations.join(" · ")}
                    </div>
                  )}

                  {/* Manual FSRS override */}
                  <div className="flex items-center justify-between gap-2 border-t border-black/[0.06] pt-3 dark:border-white/[0.08]">
                    <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                      已记入 FSRS 复习队列
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onManualMark("hard")}
                        className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
                          progress?.manualOverride === "hard"
                            ? "bg-[#FF3B30]/15 text-[#D70015] ring-1 ring-[#FF3B30]/35 dark:bg-[#FF453A]/25 dark:text-[#FF6961]"
                            : "bg-black/[0.05] text-[#515154] hover:bg-black/[0.09] dark:bg-white/[0.09] dark:text-[#D1D1D6]"
                        }`}
                      >
                        <Flame className="h-3.5 w-3.5" />
                        标难
                      </button>
                      <button
                        type="button"
                        onClick={() => onManualMark("slashed")}
                        className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
                          progress?.manualOverride === "slashed"
                            ? "bg-[#34C759]/16 text-[#1B8A3A] ring-1 ring-[#34C759]/35 dark:bg-[#30D158]/22 dark:text-[#63E686]"
                            : "bg-black/[0.05] text-[#515154] hover:bg-black/[0.09] dark:bg-white/[0.09] dark:text-[#D1D1D6]"
                        }`}
                      >
                        {progress?.manualOverride === "slashed" ? (
                          <Check className="h-3.5 w-3.5" />
                        ) : (
                          <BookOpenCheck className="h-3.5 w-3.5" />
                        )}
                        斩词
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
