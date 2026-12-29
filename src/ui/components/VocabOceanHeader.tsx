import { Compass, Layers, Sparkles } from "lucide-react";
import type { BookSource } from "../../domain/vocab";
import { GlassSegmentedControl } from "../glass/LiquidGlass";

export type OceanViewMode = "catalog" | "constellation";
export type OceanDepthFilter = "all" | "weak" | "learning" | "mastered" | "new";

interface VocabOceanHeaderProps {
  book: BookSource;
  viewMode: OceanViewMode;
  onChangeViewMode: (mode: OceanViewMode) => void;
  totalWords: number;
  weakCount: number;
  learningCount: number;
  masteredCount: number;
  activeFilter: OceanDepthFilter;
  onSelectFilter: (f: OceanDepthFilter) => void;
}

/**
 * Dynamic "词汇海" Tidal Water-Level Knowledge Base Header.
 * Dual-layer GPU-composited sine waves rise gently with vocabulary mastery progress
 * while keeping crisp Apple Daylight Paper / Quiet Charcoal legibility.
 */
export function VocabOceanHeader({
  book,
  viewMode,
  onChangeViewMode,
  totalWords,
  weakCount,
  learningCount,
  masteredCount,
  activeFilter,
  onSelectFilter
}: VocabOceanHeaderProps) {
  const unlocked = Math.min(totalWords, weakCount + learningCount + masteredCount);
  const ratio = totalWords > 0 ? unlocked / totalWords : 0;
  // Keep gentle visual water presence even at 0% (26%) up to 80% full ocean
  const tideHeightPct = Math.round(26 + Math.min(1, ratio) * 54);
  const pctDisplay = totalWords > 0 ? ((unlocked / totalWords) * 100).toFixed(1) : "0.0";

  const toggleZone = (target: OceanDepthFilter) => {
    onSelectFilter(activeFilter === target ? "all" : target);
  };

  return (
    <section className="relative overflow-hidden rounded-[26px] border border-[#007AFF]/[0.14] bg-gradient-to-b from-white via-[#F6FAFF] to-[#EBF4FF] p-4 shadow-[0_8px_28px_rgba(0,122,255,0.06),0_1px_2px_rgba(0,0,0,0.03)] dark:border-[#0A84FF]/[0.2] dark:from-[#1C1C1E] dark:via-[#172030] dark:to-[#101B2E]">
      {/* Animated GPU Dual-Layer Tidal Waves */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 bottom-0 overflow-hidden transition-[height] duration-700 ease-out"
        style={{ height: `${tideHeightPct}%` }}
      >
        <div className="ocean-wave-back absolute inset-x-0 top-0 h-full w-[200%]">
          <svg
            viewBox="0 0 800 120"
            preserveAspectRatio="none"
            className="h-full w-full text-[#007AFF]/[0.07] dark:text-[#0A84FF]/[0.14]"
          >
            <path
              d="M0,26 C100,4 200,48 300,26 C400,4 500,48 600,26 C700,4 750,38 800,26 L800,120 L0,120 Z"
              fill="currentColor"
            />
          </svg>
        </div>
        <div className="ocean-wave-front absolute inset-x-0 top-1.5 h-full w-[200%]">
          <svg
            viewBox="0 0 800 120"
            preserveAspectRatio="none"
            className="h-full w-full text-[#007AFF]/[0.11] dark:text-[#38BDF8]/[0.13]"
          >
            <path
              d="M0,30 C130,54 270,6 400,30 C530,54 670,6 800,30 L800,120 L0,120 Z"
              fill="currentColor"
            />
          </svg>
        </div>
      </div>

      {/* Foreground Content */}
      <div className="relative z-10">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#0066CC]/80 dark:text-[#64B5FF]/85">
              {book === "dk_10000" ? "DK VISUAL OCEAN" : "KNOWLEDGE OCEAN"}
            </p>
            <h1 className="font-editorial mt-0.5 text-[24px] font-bold leading-tight tracking-tight text-[#1D1D1F] dark:text-white">
              {book === "dk_10000" ? "DK 实景词海" : "雅思词汇海"}
            </h1>
            <p className="mt-1 text-[11.5px] text-[#515154] dark:text-[#AEAEB2]">
              收录 <span className="font-mono font-semibold text-[#1D1D1F] dark:text-white">{totalWords.toLocaleString()}</span> 词
              · 探索度 <span className="font-mono font-semibold text-[#0066CC] dark:text-[#64B5FF]">{pctDisplay}%</span>
            </p>
          </div>

          <GlassSegmentedControl
            layoutId="ocean-view-mode"
            size="sm"
            value={viewMode}
            onChange={onChangeViewMode}
            options={[
              { value: "catalog", label: "目录" },
              { value: "constellation", label: "星图" }
            ]}
          />
        </div>

        {/* Three Ocean Depth Water-Zone Pills (click to filter directly) */}
        <div className="mt-3.5 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={() => toggleZone("weak")}
            className={`flex flex-col items-start rounded-2xl px-3 py-2 text-left backdrop-blur-md transition active:scale-[0.97] ${
              activeFilter === "weak"
                ? "bg-[#FF3B30]/14 ring-1 ring-[#FF3B30]/40 dark:bg-[#FF453A]/24"
                : "bg-white/75 hover:bg-white/90 dark:bg-white/[0.08] dark:hover:bg-white/[0.12]"
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#6E6E73] dark:text-[#AEAEB2]">
              <span className="h-1.5 w-1.5 rounded-full bg-[#FF3B30]" />
              浅海待捞
            </span>
            <span className="mt-0.5 font-mono text-[15px] font-bold text-[#1D1D1F] dark:text-white">
              {weakCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleZone("learning")}
            className={`flex flex-col items-start rounded-2xl px-3 py-2 text-left backdrop-blur-md transition active:scale-[0.97] ${
              activeFilter === "learning"
                ? "bg-[#007AFF]/14 ring-1 ring-[#007AFF]/40 dark:bg-[#0A84FF]/24"
                : "bg-white/75 hover:bg-white/90 dark:bg-white/[0.08] dark:hover:bg-white/[0.12]"
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#6E6E73] dark:text-[#AEAEB2]">
              <Layers className="h-2.5 w-2.5 text-[#007AFF] dark:text-[#64B5FF]" />
              洋流在学
            </span>
            <span className="mt-0.5 font-mono text-[15px] font-bold text-[#1D1D1F] dark:text-white">
              {learningCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => toggleZone("mastered")}
            className={`flex flex-col items-start rounded-2xl px-3 py-2 text-left backdrop-blur-md transition active:scale-[0.97] ${
              activeFilter === "mastered"
                ? "bg-[#34C759]/16 ring-1 ring-[#34C759]/45 dark:bg-[#30D158]/24"
                : "bg-white/75 hover:bg-white/90 dark:bg-white/[0.08] dark:hover:bg-white/[0.12]"
            }`}
          >
            <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[#6E6E73] dark:text-[#AEAEB2]">
              <Sparkles className="h-2.5 w-2.5 text-[#34C759]" />
              深海珍珠
            </span>
            <span className="mt-0.5 font-mono text-[15px] font-bold text-[#1D1D1F] dark:text-white">
              {masteredCount}
            </span>
          </button>
        </div>

        {viewMode === "constellation" && (
          <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-[#0066CC]/90 dark:text-[#64B5FF]/90">
            <Compass className="h-3.5 w-3.5 shrink-0" />
            <span>轻点周边关联节点，即可在词海中以词跳词、直达剧场语境</span>
          </div>
        )}
      </div>
    </section>
  );
}
