import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronLeft, Clapperboard, Maximize2, Shuffle, Volume2 } from "lucide-react";
import type { ConstellationNode } from "../../engine/knowledgeGraph";
import type { VocabWord } from "../../domain/vocab";

interface WordConstellationGraphProps {
  center: VocabWord;
  nodes: ConstellationNode[];
  trail: VocabWord[];
  loadingNodeLabel?: string | null;
  onSelectNode: (node: ConstellationNode) => void;
  onStepBack: () => void;
  onShuffle: () => void;
  onSpeakCenter: () => void;
  onExpand?: () => void;
}

/**
 * Apple HIG 1-Hop Dynamic Knowledge Constellation Graph.
 * Renders 1 centered New York Serif anchor + up to 6 frosted-glass radial neighbors
 * (synonyms, episode backlinks, chapter peers) with static centering wrappers so
 * Framer Motion scale springs never override translate(-50%, -50%).
 */
export function WordConstellationGraph({
  center,
  nodes,
  trail,
  loadingNodeLabel,
  onSelectNode,
  onStepBack,
  onShuffle,
  onSpeakCenter,
  onExpand
}: WordConstellationGraphProps) {
  const visibleNodes = useMemo(() => nodes.slice(0, 6), [nodes]);

  const positioned = useMemo(() => {
    const count = Math.max(1, visibleNodes.length);
    return visibleNodes.map((node, i) => {
      const angle =
        -Math.PI / 2 +
        (i / count) * Math.PI * 2 +
        (count % 2 === 0 ? Math.PI / count : 0);
      const rx = 34;
      const ry = 30;
      const x = 50 + Math.cos(angle) * rx;
      const y = 54 + Math.sin(angle) * ry;
      return { node, x, y };
    });
  }, [visibleNodes]);

  return (
    <div className="lg-paper relative h-[284px] w-full overflow-hidden rounded-[24px] bg-gradient-to-b from-white to-[#F4F8FF] dark:from-[#1C1C1E] dark:to-[#131926]">
      {/* Subtle Concentric Orbital Rings & Radial Connectors */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <circle
          cx="50"
          cy="54"
          r="22"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.35"
          strokeDasharray="1.4 1.6"
          className="text-[#007AFF]/20 dark:text-[#0A84FF]/25"
        />
        <circle
          cx="50"
          cy="54"
          r="37"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.25"
          className="text-black/[0.06] dark:text-white/[0.07]"
        />

        {positioned.map(({ node, x, y }) => {
          const strokeCls =
            node.kind === "synonym"
              ? "text-[#007AFF]/32 dark:text-[#0A84FF]/40"
              : node.kind === "antonym"
                ? "text-[#FF9500]/40 dark:text-[#FF9F0A]/45"
                : node.kind === "word_family"
                  ? "text-[#00A6B8]/38 dark:text-[#32ADE6]/42"
                  : node.kind === "dk_scene"
                    ? "text-[#34C759]/38 dark:text-[#30D158]/42"
                    : node.kind === "episode"
                      ? "text-[#5856D6]/38 dark:text-[#7D7AFF]/42"
                      : "text-black/15 dark:text-white/15";
          return (
            <line
              key={node.id}
              x1="50"
              y1="54"
              x2={x}
              y2={y}
              stroke="currentColor"
              strokeWidth={node.kind === "chapter_peer" ? "0.4" : "0.52"}
              strokeDasharray={
                node.kind === "episode" || node.kind === "antonym" ? "1.5 1.2" : undefined
              }
              className={strokeCls}
            />
          );
        })}
      </svg>

      {/* Top Whisper Controls: Breadcrumb Back + Random Roam */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-4 pt-3.5">
        <div className="flex min-w-0 items-center gap-2">
          {trail.length > 0 ? (
            <button
              type="button"
              onClick={onStepBack}
              className="lg-chrome inline-flex h-7 shrink-0 items-center gap-0.5 rounded-full pl-1.5 pr-2.5 text-[12px] font-medium text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
              <span className="font-editorial max-w-[96px] truncate">
                {trail[trail.length - 1].lemma}
              </span>
            </button>
          ) : (
            <span className="text-[12px] font-medium text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.48)]">
              1 跳关联星图 · 轻点跃迁
            </span>
          )}
          {loadingNodeLabel && (
            <span className="truncate text-[12px] font-medium text-[#007AFF] dark:text-[#0A84FF]">
              航向 {loadingNodeLabel}...
            </span>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={onShuffle}
            aria-label="随机换一词"
            className="lg-chrome flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          {onExpand && (
            <button
              type="button"
              onClick={onExpand}
              className="lg-chrome inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[12px] font-semibold text-[#007AFF] transition active:scale-95 dark:text-[#0A84FF]"
            >
              <Maximize2 className="h-3 w-3" />
              展开画布
            </button>
          )}
        </div>
      </div>

      {/* Radial Frosted Neighbor Capsules */}
      <AnimatePresence mode="popLayout">
        {positioned.map(({ node, x, y }, idx) => {
          const isEp = node.kind === "episode";
          const dotColor =
            node.kind === "synonym"
              ? "bg-[#007AFF] dark:bg-[#0A84FF]"
              : node.kind === "antonym"
                ? "bg-[#FF9500] dark:bg-[#FF9F0A]"
                : node.kind === "word_family"
                  ? "bg-[#00A6B8] dark:bg-[#32ADE6]"
                  : node.kind === "dk_scene"
                    ? "bg-[#34C759] dark:bg-[#30D158]"
                    : isEp
                      ? "bg-[#5856D6] dark:bg-[#7D7AFF]"
                      : "bg-[rgba(60,60,67,0.35)] dark:bg-[rgba(235,235,245,0.35)]";

          return (
            <div
              key={`${center.id}:${node.id}`}
              style={{ left: `${x}%`, top: `${y}%` }}
              className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
            >
              <motion.button
                type="button"
                initial={{ opacity: 0, scale: 0.78 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.78 }}
                transition={{
                  type: "spring",
                  stiffness: 380,
                  damping: 26,
                  delay: idx * 0.025
                }}
                onClick={() => onSelectNode(node)}
                className="flex max-w-[116px] items-center gap-1.5 rounded-full border border-black/[0.05] bg-white/92 px-3 py-1.5 text-[13px] font-semibold text-black shadow-[0_4px_12px_rgba(0,0,0,0.06)] backdrop-blur-md transition hover:scale-[1.03] active:scale-95 dark:border-white/[0.1] dark:bg-[#2C2C2E]/92 dark:text-white"
              >
                {isEp ? (
                  <Clapperboard className="h-3 w-3 shrink-0 text-[#5856D6] dark:text-[#5E5CE6]" />
                ) : (
                  <span className={`h-[6px] w-[6px] shrink-0 rounded-full ${dotColor}`} />
                )}
                <span className={`${isEp ? "" : "font-editorial"} truncate leading-none`}>
                  {node.label}
                </span>
              </motion.button>
            </div>
          );
        })}
      </AnimatePresence>

      {/* Center Focus Anchor Capsule */}
      <div
        style={{ left: "50%", top: "54%" }}
        className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
      >
        <motion.div
          key={center.id}
          initial={{ scale: 0.88, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: "spring", stiffness: 420, damping: 28 }}
          className="relative flex flex-col items-center"
        >
          <span
            aria-hidden="true"
            className="ocean-sonar pointer-events-none absolute -inset-2.5 rounded-full bg-[#007AFF]/18 dark:bg-[#0A84FF]/24"
          />
          <button
            type="button"
            onClick={onSpeakCenter}
            aria-label={`朗读中心词 ${center.lemma}`}
            className="relative flex max-w-[154px] items-center gap-1.5 rounded-full bg-[#007AFF] px-4 py-2 text-white shadow-[0_8px_22px_rgba(0,122,255,0.34),inset_0_1px_0_rgba(255,255,255,0.3)] transition active:scale-95 dark:bg-[#0A84FF]"
          >
            <span className="font-editorial truncate text-[15px] font-bold leading-none">
              {center.lemma}
            </span>
            <Volume2 className="h-3.5 w-3.5 shrink-0 opacity-90" />
          </button>
        </motion.div>
      </div>

      {/* Subtle Bottom Legend */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2.5 z-10 flex items-center justify-center gap-3 text-[11px] text-[rgba(60,60,67,0.52)] dark:text-[rgba(235,235,245,0.45)]">
        <span className="inline-flex items-center gap-1">
          <span className="h-[6px] w-[6px] rounded-full bg-[#007AFF] dark:bg-[#0A84FF]" />
          同义
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-[6px] w-[6px] rounded-full bg-[#FF9500] dark:bg-[#FF9F0A]" />
          反义
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-[6px] w-[6px] rounded-full bg-[#00A6B8] dark:bg-[#32ADE6]" />
          词族
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-[6px] w-[6px] rounded-full bg-[#34C759] dark:bg-[#30D158]" />
          同实景
        </span>
      </div>
    </div>
  );
}
