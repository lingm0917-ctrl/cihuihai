import { useMemo } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Clapperboard, Shuffle, Volume2 } from "lucide-react";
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
}

/**
 * Local 1-Hop Dynamic Knowledge Constellation Graph (60fps mobile-safe).
 * Renders ONLY 1 center anchor + up to 8 radial neighbors (synonyms, episode backlinks,
 * same-chapter visual peers) so every node stays legible and tappable on 390px screens.
 */
export function WordConstellationGraph({
  center,
  nodes,
  trail,
  loadingNodeLabel,
  onSelectNode,
  onStepBack,
  onShuffle,
  onSpeakCenter
}: WordConstellationGraphProps) {
  // Compute balanced elliptical coordinates around center (50%, 51%) with generous margin for top controls & bottom legend
  const positioned = useMemo(() => {
    const count = Math.max(1, nodes.length);
    return nodes.map((node, i) => {
      const angle =
        -Math.PI / 2 +
        (i / count) * Math.PI * 2 +
        (count % 2 === 0 ? Math.PI / count : 0);
      const rx = 35;
      const ry = 31;
      const x = 50 + Math.cos(angle) * rx;
      const y = 51 + Math.sin(angle) * ry;
      return { node, x, y };
    });
  }, [nodes]);

  const shortCenterZh =
    center.coreMeaningZh.split(/[；;，,。]/)[0]?.trim().slice(0, 10) || center.coreMeaningZh;

  return (
    <div className="relative h-[328px] w-full overflow-hidden rounded-[26px] border border-[#007AFF]/[0.14] bg-gradient-to-b from-[#F9FBFF] via-white to-[#EEF5FF] shadow-[0_8px_28px_rgba(0,122,255,0.06)] dark:border-white/[0.1] dark:from-[#161B26] dark:via-[#191E2A] dark:to-[#121824]">
      {/* Subtle Concentric Sonar Rings */}
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="pointer-events-none absolute inset-0 h-full w-full"
      >
        <circle
          cx="50"
          cy="51"
          r="20"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.35"
          strokeDasharray="1.5 1.5"
          className="text-[#007AFF]/20 dark:text-[#64B5FF]/20"
        />
        <circle
          cx="50"
          cy="51"
          r="34"
          fill="none"
          stroke="currentColor"
          strokeWidth="0.35"
          strokeDasharray="1.5 2"
          className="text-[#007AFF]/14 dark:text-[#64B5FF]/14"
        />

        {/* Dynamic Spoke Connections */}
        {positioned.map(({ node, x, y }) => {
          const strokeCls =
            node.kind === "synonym"
              ? "text-[#007AFF]/40 dark:text-[#64B5FF]/45"
              : node.kind === "episode"
                ? "text-[#AF52DE]/45 dark:text-[#DA8FFF]/45"
                : "text-black/15 dark:text-white/15";
          return (
            <line
              key={node.id}
              x1="50"
              y1="51"
              x2={x}
              y2={y}
              stroke="currentColor"
              strokeWidth={node.kind === "chapter_peer" ? "0.45" : "0.6"}
              strokeDasharray={node.kind === "episode" ? "1.6 1.2" : undefined}
              className={strokeCls}
            />
          );
        })}
      </svg>

      {/* Top Controls: Breadcrumb Back + Random Island Roam */}
      <div className="relative z-20 flex items-center justify-between gap-2 px-3 pt-2.5">
        <div className="flex min-w-0 items-center gap-1.5">
          {trail.length > 0 ? (
            <button
              type="button"
              onClick={onStepBack}
              className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white/85 px-2.5 text-[11px] font-medium text-[#1D1D1F] shadow-sm ring-1 ring-black/[0.06] backdrop-blur-md transition active:scale-95 dark:bg-[#2C2C2E]/90 dark:text-white dark:ring-white/[0.1]"
            >
              <ArrowLeft className="h-3 w-3 text-[#007AFF] dark:text-[#64B5FF]" />
              {trail[trail.length - 1].lemma}
            </button>
          ) : (
            <span className="rounded-full bg-white/75 px-2.5 py-1 text-[10.5px] font-medium text-[#6E6E73] ring-1 ring-black/[0.05] backdrop-blur-sm dark:bg-white/[0.07] dark:text-[#AEAEB2] dark:ring-white/[0.08]">
              1 跳关联星图 · {nodes.length} 节点
            </span>
          )}
          {loadingNodeLabel && (
            <span className="truncate text-[10.5px] font-medium text-[#007AFF] dark:text-[#64B5FF]">
              航向 {loadingNodeLabel}...
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={onShuffle}
          className="inline-flex h-7 shrink-0 items-center gap-1 rounded-full bg-white/85 px-2.5 text-[11px] font-medium text-[#515154] shadow-sm ring-1 ring-black/[0.06] backdrop-blur-md transition hover:text-[#007AFF] active:scale-95 dark:bg-[#2C2C2E]/90 dark:text-[#D1D1D6] dark:ring-white/[0.1]"
        >
          <Shuffle className="h-3 w-3" />
          换一词
        </button>
      </div>

      {/* Radial 1-Hop Neighbor Pills (static outer centering wrapper prevents Framer Motion transform override) */}
      <AnimatePresence mode="popLayout">
        {positioned.map(({ node, x, y }, idx) => {
          const isSyn = node.kind === "synonym";
          const isEp = node.kind === "episode";
          const pillStyle = isSyn
            ? "border-[#007AFF]/25 bg-[#007AFF]/[0.09] text-[#0055B8] hover:bg-[#007AFF]/[0.16] dark:border-[#0A84FF]/35 dark:bg-[#0A84FF]/[0.2] dark:text-[#7AC0FF]"
            : isEp
              ? "border-[#AF52DE]/28 bg-[#AF52DE]/[0.1] text-[#7B2FA3] hover:bg-[#AF52DE]/[0.17] dark:border-[#BF5AF2]/35 dark:bg-[#BF5AF2]/[0.2] dark:text-[#E2A8FF]"
              : "border-black/[0.08] bg-white/92 text-[#1D1D1F] hover:border-[#007AFF]/35 dark:border-white/[0.12] dark:bg-[#242426]/92 dark:text-[#F5F5F7]";

          return (
            <div
              key={`${center.id}:${node.id}`}
              style={{ left: `${x}%`, top: `${y}%` }}
              className="absolute z-10 -translate-x-1/2 -translate-y-1/2"
            >
              <motion.button
                type="button"
                initial={{ opacity: 0, scale: 0.72 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 0.72 }}
                transition={{
                  type: "spring",
                  stiffness: 380,
                  damping: 26,
                  delay: idx * 0.025
                }}
                onClick={() => onSelectNode(node)}
                className={`flex max-w-[100px] flex-col items-center rounded-2xl border px-2.5 py-1 text-center shadow-[0_3px_10px_rgba(0,0,0,0.05)] backdrop-blur-md transition active:scale-92 ${pillStyle}`}
              >
                <span className="flex max-w-full items-center gap-1 truncate text-[11px] font-semibold leading-tight">
                  {isEp && <Clapperboard className="h-2.5 w-2.5 shrink-0" />}
                  <span className="truncate">{node.label}</span>
                </span>
                {node.sublabel && (
                  <span className="mt-0.5 max-w-full truncate text-[9px] opacity-75">
                    {node.sublabel}
                  </span>
                )}
              </motion.button>
            </div>
          );
        })}
      </AnimatePresence>

      {/* Center Focus Anchor Node (static outer centering wrapper) */}
      <div
        style={{ left: "50%", top: "51%" }}
        className="absolute z-20 -translate-x-1/2 -translate-y-1/2"
      >
        <motion.div
          key={center.id}
          initial={{ scale: 0.86, opacity: 0 }}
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
            className="relative flex max-w-[138px] flex-col items-center rounded-[22px] border border-white/90 bg-[#007AFF] px-4 py-2 text-white shadow-[0_10px_28px_rgba(0,122,255,0.34),inset_0_1px_0_rgba(255,255,255,0.35)] transition active:scale-95 dark:border-white/20 dark:bg-[#0A84FF]"
          >
            <span className="flex max-w-full items-center gap-1 font-editorial text-[15px] font-bold leading-tight">
              <span className="truncate">{center.lemma}</span>
              <Volume2 className="h-3 w-3 shrink-0 opacity-90" />
            </span>
            <span className="mt-0.5 max-w-full truncate text-[10px] text-white/85">
              {shortCenterZh}
            </span>
          </button>
        </motion.div>
      </div>

      {/* Subtle Bottom Legend */}
      <div className="pointer-events-none absolute inset-x-0 bottom-2 z-10 flex items-center justify-center gap-3 text-[9.5px] text-[#86868B] dark:text-[#8E8E93]">
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#007AFF]" />
          同义替换
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#AF52DE]" />
          剧场出处
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-1.5 w-1.5 rounded-full bg-[#86868B]" />
          同海域近邻
        </span>
      </div>
    </div>
  );
}
