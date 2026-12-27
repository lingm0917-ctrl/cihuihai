import { motion } from "framer-motion";
import { Award, BookOpenCheck, Check, Flame, Loader2, Volume2, Wand2, Zap } from "lucide-react";
import type { WordVisualPayload } from "../../adapters/apiClient";
import { speechSynthesizer, useAudioState } from "../../adapters/webSpeechTts";
import type { Accent, VoiceGender } from "../../domain/settings";
import type { EpisodeLootReport, ReadingMode } from "../../domain/story";
import type { UserWordProgress, VocabWord } from "../../domain/vocab";
import { GlassIconDroplet } from "../glass/LiquidGlass";
import { WordTokenText } from "./WordTokenText";
import { WordVisualFrame } from "./WordVisualFrame";

interface LootSummaryViewProps {
  report: EpisodeLootReport;
  readingMode: ReadingMode;
  accent: Accent;
  voiceGender?: VoiceGender;
  speechRate: number;
  wordMap: Record<string, VocabWord>;
  wordVisuals?: Record<string, WordVisualPayload>;
  progressMap: Record<string, UserWordProgress>;
  continuingNext?: boolean;
  continueError?: string | null;
  onContinueNextEpisode?: () => void;
  onManualMark: (wordId: string, override: "slashed" | "hard") => void;
  onStartBossReview: () => void;
  onReturnToMap: () => void;
}

const RANK_STYLE: Record<"S" | "A" | "B", { ring: string; text: string; label: string }> = {
  S: {
    ring: "border-[#007AFF]/35 bg-[#007AFF]/[0.08] dark:border-[#0A84FF]/45 dark:bg-[#0A84FF]/[0.16]",
    text: "text-[#007AFF] dark:text-[#64B5FF]",
    label: "完美通关"
  },
  A: {
    ring: "border-[#34C759]/35 bg-[#34C759]/[0.08] dark:border-[#30D158]/45 dark:bg-[#30D158]/[0.16]",
    text: "text-[#1B8A3A] dark:text-[#63E686]",
    label: "顺利破局"
  },
  B: {
    ring: "border-black/15 bg-black/[0.04] dark:border-white/20 dark:bg-white/[0.08]",
    text: "text-[#1D1D1F] dark:text-white",
    label: "完成阅读"
  }
};

export function LootSummaryView({
  report,
  readingMode,
  accent,
  voiceGender = "female",
  speechRate,
  wordMap,
  wordVisuals = {},
  progressMap,
  continuingNext = false,
  continueError = null,
  onContinueNextEpisode,
  onManualMark,
  onStartBossReview,
  onReturnToMap
}: LootSummaryViewProps) {
  const rankMeta = RANK_STYLE[report.endingRank];
  const audioState = useAudioState();

  return (
    <div className="flex min-h-dvh flex-col bg-[#F5F5F7] dark:bg-[#141416]">
      <div className="flex-1 overflow-y-auto px-4 pb-44 pt-8">
        {/* Editorial Rank Crest */}
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          className="flex flex-col items-center text-center"
        >
          <span className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#86868B] dark:text-[#8E8E93]">
            ACT COMPLETE
          </span>

          <div
            className={`mt-4 flex h-24 w-24 flex-col items-center justify-center rounded-full border-2 ${rankMeta.ring}`}
          >
            <span className="text-[10px] font-semibold uppercase tracking-widest text-[#6E6E73] dark:text-[#98989D]">
              RANK
            </span>
            <span className={`font-editorial text-4xl font-bold leading-none ${rankMeta.text}`}>
              {report.endingRank}
            </span>
          </div>

          <h2 className="font-editorial mt-3.5 text-2xl font-bold tracking-tight text-[#1D1D1F] dark:text-white">
            {report.endingTitle}
          </h2>
          <p className="mt-1 text-xs font-medium text-[#6E6E73] dark:text-[#98989D]">
            {rankMeta.label}
          </p>

          {/* 3-metric matte paper bar */}
          <div className="mt-5 grid w-full grid-cols-3 gap-2.5">
            <div className="lg-paper rounded-2xl py-3 text-center">
              <div className="text-lg font-bold text-[#007AFF] dark:text-[#64B5FF]">
                +{report.xpEarned}
              </div>
              <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">经验 XP</div>
            </div>
            <div className="lg-paper rounded-2xl py-3 text-center">
              <div className="text-lg font-bold text-[#1B8A3A] dark:text-[#63E686]">
                {report.accuracyPercent}%
              </div>
              <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">抉择准确率</div>
            </div>
            <div className="lg-paper rounded-2xl py-3 text-center">
              <div className="text-lg font-bold text-[#1D1D1F] dark:text-white">
                +{report.newlyUnlockedCount}
              </div>
              <div className="text-[11px] text-[#6E6E73] dark:text-[#98989D]">新点亮词卡</div>
            </div>
          </div>

          {/* Epilogue quote */}
          <div className="lg-paper font-editorial mt-4 w-full rounded-[22px] p-4 text-left text-[15px] leading-[1.75] text-[#1D1D1F] dark:text-[#F5F5F7]">
            <WordTokenText
              text={report.epilogue}
              readingMode={readingMode}
              wordMap={wordMap}
              interactive={false}
            />
          </div>
        </motion.div>

        {/* Loot Vocab Cards */}
        <div className="mt-6">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.08em] text-[#6E6E73] dark:text-[#98989D]">
              <Award className="h-4 w-4 text-[#007AFF] dark:text-[#0A84FF]" />
              本幕收获词卡 ({report.wordsEncountered.length})
            </h3>
            <span className="text-[11px] text-[#86868B] dark:text-[#8E8E93]">
              已自动加入 FSRS 曲线
            </span>
          </div>

          <div className="space-y-2.5">
            {report.wordsEncountered.map((item) => {
              const word = wordMap[item.wordId];
              if (!word) return null;
              const prog = progressMap[item.wordId];
              const visual = wordVisuals[word.id];
              const audioKey = `loot:${word.id}`;
              const isPlaying =
                audioState.status === "playing" && audioState.activeKey === audioKey;
              const isLoading =
                audioState.status === "loading" && audioState.activeKey === audioKey;

              return (
                <div key={item.wordId} className="lg-paper rounded-[22px] p-4">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-editorial text-lg font-bold text-[#1D1D1F] dark:text-white">
                          {word.lemma}
                        </span>
                        <span className="rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#AEAEB2]">
                          Band {word.bandLevel.toFixed(1)}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                            item.weakSpot
                              ? "bg-[#FF3B30]/12 text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]"
                              : item.derivedRating === 4
                                ? "bg-[#34C759]/14 text-[#1B8A3A] dark:bg-[#30D158]/20 dark:text-[#63E686]"
                                : "bg-[#007AFF]/10 text-[#0066CC] dark:bg-[#0A84FF]/20 dark:text-[#64B5FF]"
                          }`}
                        >
                          {item.weakSpot
                            ? "优先复盘"
                            : item.derivedRating === 4
                              ? "轻松掌握"
                              : "稳步巩固"}
                        </span>
                      </div>
                      <p className="mt-1 text-sm text-[#515154] dark:text-[#D1D1D6]">
                        <span className="mr-1 font-medium text-[#0066CC] dark:text-[#64B5FF]">
                          {word.pos}
                        </span>
                        {word.coreMeaningZh}
                      </p>
                    </div>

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
                      ariaLabel={`朗读 ${word.lemma}`}
                      active={isPlaying}
                      size="sm"
                    >
                      {isLoading ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Volume2 className={`h-3.5 w-3.5 ${isPlaying ? "animate-pulse" : ""}`} />
                      )}
                    </GlassIconDroplet>
                  </div>

                  {visual?.status === "ready" && (
                    <div className="mt-2.5">
                      <WordVisualFrame visual={visual} stage={2} compact />
                    </div>
                  )}

                  {word.ieltsSynonyms.length > 0 && (
                    <div className="mt-2.5 flex flex-wrap gap-1.5">
                      {word.ieltsSynonyms.map((syn) => (
                        <span
                          key={syn}
                          className="rounded-full bg-[#007AFF]/[0.08] px-2.5 py-0.5 text-[11px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.18] dark:text-[#64B5FF]"
                        >
                          {syn}
                        </span>
                      ))}
                    </div>
                  )}

                  <div className="mt-3 flex items-center justify-end gap-1.5 border-t border-black/[0.06] pt-2.5 dark:border-white/[0.08]">
                    <button
                      type="button"
                      onClick={() => onManualMark(word.id, "hard")}
                      className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-medium transition ${
                        prog?.manualOverride === "hard"
                          ? "bg-[#FF3B30]/14 text-[#D70015] ring-1 ring-[#FF3B30]/35 dark:bg-[#FF453A]/22 dark:text-[#FF6961]"
                          : "bg-black/[0.045] text-[#515154] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
                      }`}
                    >
                      <Flame className="h-3 w-3" />
                      标难返场
                    </button>
                    <button
                      type="button"
                      onClick={() => onManualMark(word.id, "slashed")}
                      className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-[11px] font-medium transition ${
                        prog?.manualOverride === "slashed"
                          ? "bg-[#34C759]/16 text-[#1B8A3A] ring-1 ring-[#34C759]/35 dark:bg-[#30D158]/22 dark:text-[#63E686]"
                          : "bg-black/[0.045] text-[#515154] hover:bg-black/[0.08] dark:bg-white/[0.08] dark:text-[#D1D1D6]"
                      }`}
                    >
                      {prog?.manualOverride === "slashed" ? (
                        <Check className="h-3 w-3" />
                      ) : (
                        <BookOpenCheck className="h-3 w-3" />
                      )}
                      已会·斩词
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Floating Liquid Glass binge-continuation footer */}
      <div className="lg-chrome safe-bottom fixed inset-x-0 bottom-0 mx-auto w-full max-w-[460px] rounded-t-[28px] px-4 pt-3.5">
        {continueError && (
          <p className="mb-2 rounded-xl bg-[#FF3B30]/10 px-3 py-1.5 text-center text-[11px] text-[#D70015] dark:bg-[#FF453A]/20 dark:text-[#FF6961]">
            {continueError}
          </p>
        )}

        {onContinueNextEpisode && (
          <button
            type="button"
            disabled={continuingNext}
            onClick={onContinueNextEpisode}
            className="lg-btn-primary flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-semibold disabled:opacity-60"
          >
            {continuingNext ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                正在为本章续写下一集（约 45 秒）...
              </>
            ) : (
              <>
                <Wand2 className="h-4 w-4" />
                续写下一集 · 本章未学新词
              </>
            )}
          </button>
        )}

        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onStartBossReview}
            className="flex h-10 items-center justify-center gap-1.5 rounded-full bg-black/[0.055] text-xs font-semibold text-[#1D1D1F] transition hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-white"
          >
            <Zap className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#64B5FF]" />
            60秒同义复盘
          </button>
          <button
            type="button"
            onClick={onReturnToMap}
            className="flex h-10 items-center justify-center rounded-full bg-black/[0.055] text-xs font-semibold text-[#6E6E73] transition hover:text-[#1D1D1F] dark:bg-white/[0.1] dark:text-[#AEAEB2] dark:hover:text-white"
          >
            返回剧场首页
          </button>
        </div>
      </div>
    </div>
  );
}
