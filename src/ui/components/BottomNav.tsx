import { motion } from "framer-motion";
import { Compass, Settings, Waves, Zap } from "lucide-react";
import type { AppTab } from "../../store/appStore";

interface BottomNavProps {
  activeTab: AppTab;
  dueCount: number;
  onSelect: (tab: AppTab) => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof Compass }> = [
  { id: "map", label: "剧场", icon: Compass },
  { id: "lexicon", label: "词海", icon: Waves },
  { id: "boss", label: "复盘", icon: Zap },
  { id: "settings", label: "设置", icon: Settings }
];

/**
 * Floating iOS 26 Liquid Glass Capsule Tab Bar (inspired by liquidglass.onemorethink.dev GlassTabBar).
 * Hovers cleanly above scrolling content with a sliding frosted active glass lens.
 */
export function BottomNav({ activeTab, dueCount, onSelect }: BottomNavProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-[460px] bg-gradient-to-t from-[#F2F2F7]/95 via-[#F2F2F7]/55 to-transparent px-5 pt-5 pb-[max(0.9rem,env(safe-area-inset-bottom))] dark:from-black/95 dark:via-black/55">
      <nav
        aria-label="主导航"
        className="lg-chrome pointer-events-auto mx-auto grid grid-cols-4 items-center gap-1 rounded-full p-1.5"
      >
        {ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelect(item.id)}
              className={`relative z-10 flex h-12 flex-col items-center justify-center gap-0.5 rounded-full transition-colors active:scale-95 ${
                active
                  ? "text-[#007AFF] dark:text-[#0A84FF]"
                  : "text-[rgba(60,60,67,0.68)] hover:text-black dark:text-[rgba(235,235,245,0.66)] dark:hover:text-white"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="lg-tabbar-lens"
                  transition={{ type: "spring", stiffness: 440, damping: 32 }}
                  className="absolute inset-0 -z-10 rounded-full bg-[rgba(118,118,128,0.12)] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:bg-[rgba(118,118,128,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                />
              )}
              <div className="relative">
                <Icon className={`h-[19px] w-[19px] ${active ? "stroke-[2.2]" : "stroke-[1.75]"}`} />
                {item.id === "boss" && dueCount > 0 && (
                  <span className="ios-num absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[10px] font-bold text-white shadow-sm dark:bg-[#FF453A]">
                    {dueCount > 9 ? "9+" : dueCount}
                  </span>
                )}
              </div>
              <span className={`text-[11px] leading-none ${active ? "font-semibold" : "font-medium"}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
