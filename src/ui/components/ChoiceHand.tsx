import { useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Compass } from "lucide-react";
import type { ChoiceNode, ReadingMode } from "../../domain/story";
import type { VocabWord } from "../../domain/vocab";
import { WordTokenText } from "./WordTokenText";

interface ChoiceHandProps {
  node: ChoiceNode;
  readingMode: ReadingMode;
  wordMap: Record<string, VocabWord>;
  turnIndex: number;
  totalTurns: number;
  onSubmit: (optionId: string) => void;
}

/**
 * Anti-spoiler Apple HIG thumb-zone choice sheet: cards display ONLY the choice
 * phrase and IELTS Band badge — never Chinese answers or XP giveaways.
 */
export function ChoiceHand({
  node,
  readingMode,
  wordMap,
  turnIndex,
  totalTurns,
  onSubmit
}: ChoiceHandProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      className="lg-chrome safe-bottom shrink-0 rounded-t-[28px] px-4 pt-3.5"
    >
      {/* Challenge header & synonym cue */}
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#6E6E73] dark:text-[#98989D]">
          <Compass className="h-3.5 w-3.5 text-[#007AFF] dark:text-[#0A84FF]" />
          抉择 {turnIndex}/{Math.max(1, totalTurns)} ·{" "}
          {node.challengeKind === "synonym_puzzle"
            ? "同义替换破局"
            : node.challengeKind === "context_cloze"
              ? "语境精准选词"
              : "剧情决策"}
        </span>
        {node.synonymTargetCue && (
          <span className="rounded-full bg-[#007AFF]/[0.1] px-2.5 py-0.5 text-[11px] font-medium text-[#0066CC] dark:bg-[#0A84FF]/[0.2] dark:text-[#64B5FF]">
            线索: {node.synonymTargetCue}
          </span>
        )}
      </div>

      {/* Concentric matte option cards */}
      <div className="space-y-2">
        {node.options.map((opt) => {
          const isSelected = selectedId === opt.id;
          const linkedWord = wordMap[opt.linkedWordId];

          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => setSelectedId(opt.id)}
              className={`w-full rounded-[18px] border px-3.5 py-3 text-left transition active:scale-[0.99] ${
                isSelected
                  ? "border-[#007AFF] bg-[#007AFF]/[0.08] text-[#1D1D1F] shadow-[0_2px_10px_rgba(0,122,255,0.12)] dark:border-[#0A84FF] dark:bg-[#0A84FF]/[0.16] dark:text-white"
                  : "border-black/[0.07] bg-white text-[#1D1D1F] hover:border-black/[0.15] dark:border-white/[0.09] dark:bg-[#242426] dark:text-[#F5F5F7] dark:hover:border-white/[0.18]"
              }`}
            >
              <div className="flex items-start justify-between gap-2.5">
                <div className="text-[14px] leading-snug">
                  <WordTokenText
                    text={opt.label}
                    readingMode={readingMode}
                    wordMap={wordMap}
                    interactive={false}
                  />
                </div>
                {linkedWord && (
                  <span className="shrink-0 rounded-full bg-black/[0.05] px-2 py-0.5 text-[10px] font-medium text-[#6E6E73] dark:bg-white/[0.1] dark:text-[#AEAEB2]">
                    Band {linkedWord.bandLevel.toFixed(1)}
                  </span>
                )}
              </div>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        disabled={!selectedId}
        onClick={() => selectedId && onSubmit(selectedId)}
        className="lg-btn-primary mt-3 flex h-12 w-full items-center justify-center gap-1.5 rounded-full text-sm font-semibold disabled:cursor-not-allowed disabled:opacity-40"
      >
        确认出牌 · Submit Choice
        <ArrowRight className="h-4 w-4" />
      </button>
    </motion.div>
  );
}
