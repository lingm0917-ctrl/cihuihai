import { AnimatePresence, motion } from "framer-motion";
import { Check, Loader2, Plus, Volume2, X } from "lucide-react";
import type { QuickGlossResult } from "../../adapters/quickGlossLookup";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { Accent, VoiceGender } from "../../domain/settings";
import { GlassIconDroplet } from "../glass/LiquidGlass";
import { WordVisualFrame } from "./WordVisualFrame";

interface QuickGlossPopoverProps {
  surface: string | null;
  result: QuickGlossResult | null;
  loading: boolean;
  addedToLexicon: boolean;
  accent: Accent;
  voiceGender?: VoiceGender;
  speechRate: number;
  onAddToLexicon: () => void;
  onClose: () => void;
}

/**
 * Lightweight concentric Liquid Glass quick-annotation sheet for non-target English words.
 * Never pollutes the user's FSRS queue unless explicitly added.
 */
export function QuickGlossPopover({
  surface,
  result,
  loading,
  addedToLexicon,
  accent,
  voiceGender = "female",
  speechRate,
  onAddToLexicon,
  onClose
}: QuickGlossPopoverProps) {
  const displayWord = result?.lemma || surface || "";
  const audioState = useAudioState();
  const audioKey = `gloss:${displayWord.toLowerCase()}`;
  const isAudioLoading = audioState.status === "loading" && audioState.activeKey === audioKey;
  const isAudioPlaying = audioState.status === "playing" && audioState.activeKey === audioKey;

  return (
    <AnimatePresence>
      {surface && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-40 bg-black/22 backdrop-blur-[1.5px] dark:bg-black/45"
          />
          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 20, scale: 0.98 }}
            transition={{ type: "spring", damping: 30, stiffness: 400 }}
            className="fixed inset-x-0 bottom-0 z-50 mx-auto w-full max-w-[460px] px-3 pb-[max(1rem,env(safe-area-inset-bottom))]"
          >
            <div className="lg-sheet relative overflow-hidden rounded-[30px] p-4">
              <div className="mx-auto mb-2.5 h-1 w-8 rounded-full bg-black/[0.14] dark:bg-white/[0.2]" />

              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2">
                    <span className="font-editorial text-xl font-bold text-[#1D1D1F] dark:text-white">
                      {displayWord}
                    </span>
                    {surface.toLowerCase() !== displayWord.toLowerCase() && (
                      <span className="rounded-full bg-black/[0.06] px-2 py-0.5 text-[11px] text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#AEAEB2]">
                        {surface}
                      </span>
                    )}
                    {result?.pos && (
                      <span className="rounded-full bg-[#007AFF]/[0.1] px-2 py-0.5 text-[11px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]">
                        {result.pos}
                      </span>
                    )}
                  </div>
                  {result?.phonetic && (
                    <div className="mt-0.5 font-mono text-xs text-[#6E6E73] dark:text-[#98989D]">
                      {result.phonetic}
                    </div>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <GlassIconDroplet
                    onClick={() =>
                      speechSynthesizer.speakWord(
                        displayWord,
                        accent,
                        speechRate,
                        voiceGender,
                        audioKey
                      )
                    }
                    ariaLabel="朗读单词"
                    active={isAudioPlaying}
                    size="sm"
                  >
                    {isAudioLoading ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Volume2 className={`h-3.5 w-3.5 ${isAudioPlaying ? "animate-pulse" : ""}`} />
                    )}
                  </GlassIconDroplet>
                  <GlassIconDroplet onClick={onClose} ariaLabel="关闭简明注释" size="sm">
                    <X className="h-3.5 w-3.5" />
                  </GlassIconDroplet>
                </div>
              </div>

              <div className="mt-3">
                {loading ? (
                  <div className="flex items-center gap-2 py-2 text-xs text-[#6E6E73] dark:text-[#98989D]">
                    <Loader2 className="h-3.5 w-3.5 animate-spin text-[#007AFF]" />
                    正在查询简明注释...
                  </div>
                ) : result && result.source !== "not_found" ? (
                  <div className="space-y-1.5">
                    {result.zh && (
                      <p className="text-[15px] font-semibold text-[#1D1D1F] dark:text-white">
                        {result.zh}
                      </p>
                    )}
                    {result.en && (
                      <p className="text-xs leading-relaxed text-[#515154] dark:text-[#C7C7CC]">
                        {result.en}
                      </p>
                    )}
                    {result.visual?.status === "ready" && (
                      <div className="pt-1.5">
                        <WordVisualFrame visual={result.visual} stage={2} compact />
                      </div>
                    )}
                    {result.ieltsWord && result.ieltsWord.ieltsSynonyms.length > 0 && (
                      <div className="flex flex-wrap gap-1.5 pt-1">
                        {result.ieltsWord.ieltsSynonyms.map((s) => (
                          <span
                            key={s}
                            className="rounded-full bg-[#007AFF]/[0.09] px-2 py-0.5 text-[11px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]"
                          >
                            {s}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-xs text-[#6E6E73] dark:text-[#98989D]">
                    未在离线简明词典中找到该词，可点击上方喇叭听读，或稍后收入个人词本。
                  </p>
                )}
              </div>

              {/* Footer */}
              <div className="mt-3.5 flex items-center justify-between border-t border-black/[0.06] pt-2.5 dark:border-white/[0.08]">
                <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
                  {result?.source === "dk_bank"
                    ? "DK 实景图解词库 · 不计入雅思复习负担"
                    : "随查简注 · 不计入本幕复习负担"}
                </span>
                {result &&
                  result.source !== "ielts_bank" &&
                  result.source !== "dk_bank" &&
                  result.source !== "not_found" && (
                  <button
                    type="button"
                    disabled={addedToLexicon}
                    onClick={onAddToLexicon}
                    className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-medium transition ${
                      addedToLexicon
                        ? "bg-[#34C759]/16 text-[#1B8A3A] dark:bg-[#30D158]/22 dark:text-[#63E686]"
                        : "bg-[#007AFF]/[0.1] text-[#0066CC] hover:bg-[#007AFF]/[0.16] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]"
                    }`}
                  >
                    {addedToLexicon ? (
                      <>
                        <Check className="h-3.5 w-3.5" />
                        已收进词本
                      </>
                    ) : (
                      <>
                        <Plus className="h-3.5 w-3.5" />
                        收入词本
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
