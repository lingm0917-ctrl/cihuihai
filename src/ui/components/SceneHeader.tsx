import { ChevronLeft, Loader2, Volume2 } from "lucide-react";
import type { ReadingMode, StoryMood } from "../../domain/story";
import { GlassIconDroplet, GlassSegmentedControl } from "../glass/LiquidGlass";

interface SceneHeaderProps {
  title: string;
  subtitle: string;
  chapterId: string;
  sceneKey?: string;
  mood: StoryMood;
  readingMode: ReadingMode;
  progressPercent: number;
  audioPlaying?: boolean;
  audioLoading?: boolean;
  onSetReadingMode: (mode: ReadingMode) => void;
  onSpeakLatest?: () => void;
  onExit: () => void;
}

const MOOD_TAG: Partial<Record<StoryMood, { label: string; dotCls: string }>> = {
  tense: { label: "危机时刻", dotCls: "bg-[#FF3B30]" },
  clue: { label: "关键线索", dotCls: "bg-[#007AFF]" },
  relief: { label: "局势缓和", dotCls: "bg-[#34C759]" }
};

/**
 * Pure Stage-Play (话剧台本) Liquid Glass Top Bar:
 * Zero decorative banner clutter — maximizes vertical reading space for dialogue
 * while keeping crisp floating Liquid Glass controls & whisper-thin progress line.
 */
export function SceneHeader({
  title,
  subtitle,
  mood,
  readingMode,
  progressPercent,
  audioPlaying = false,
  audioLoading = false,
  onSetReadingMode,
  onSpeakLatest,
  onExit
}: SceneHeaderProps) {
  const moodBadge = MOOD_TAG[mood];

  return (
    <header className="lg-chrome relative z-20 shrink-0 border-x-0 border-t-0">
      {/* Row 1: Floating Liquid Glass navigation controls */}
      <div className="flex items-center justify-between gap-2 px-3.5 pb-2 pt-[max(0.75rem,env(safe-area-inset-top))]">
        <GlassIconDroplet onClick={onExit} ariaLabel="返回剧场首页" size="sm">
          <ChevronLeft className="h-5 w-5 stroke-[2.2]" />
        </GlassIconDroplet>

        <GlassSegmentedControl
          layoutId="stage-reading-mode"
          size="sm"
          value={readingMode}
          onChange={onSetReadingMode}
          options={[
            { value: "english_full", label: "EN" },
            { value: "bilingual_mixed", label: "双语" }
          ]}
        />

        <GlassIconDroplet
          onClick={() => onSpeakLatest?.()}
          ariaLabel="朗读当前台词"
          active={audioPlaying}
          size="sm"
        >
          {audioLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Volume2 className={`h-4 w-4 ${audioPlaying ? "animate-pulse" : ""}`} />
          )}
        </GlassIconDroplet>
      </div>

      {/* Row 2: Compact editorial playbill title & progress */}
      <div className="flex items-center justify-between gap-3 px-4 pb-2.5">
        <div className="min-w-0">
          <h1 className="font-editorial truncate text-[16px] font-bold leading-snug tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
            {title}
          </h1>
          {subtitle && (
            <p className="truncate text-[10.5px] font-medium tracking-wide text-[#86868B] dark:text-[#8E8E93]">
              {subtitle}
            </p>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {moodBadge && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/[0.045] px-2.5 py-0.5 text-[10px] font-semibold text-[#515154] dark:bg-white/[0.08] dark:text-[#D1D1D6]">
              <span className={`h-1.5 w-1.5 rounded-full ${moodBadge.dotCls}`} />
              {moodBadge.label}
            </span>
          )}
          <span className="rounded-full bg-black/[0.05] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#6E6E73] dark:bg-white/[0.09] dark:text-[#AEAEB2]">
            {Math.round(progressPercent)}%
          </span>
        </div>
      </div>

      {/* Whisper-thin Apple progress hairline */}
      <div className="h-[2px] w-full bg-black/[0.05] dark:bg-white/[0.07]">
        <div
          className="h-full bg-[#007AFF] transition-all duration-500 dark:bg-[#0A84FF]"
          style={{ width: `${Math.max(6, Math.min(100, progressPercent))}%` }}
        />
      </div>
    </header>
  );
}
