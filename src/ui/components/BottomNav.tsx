import { motion } from "framer-motion";
import { BookMarked, Compass, Settings, Zap } from "lucide-react";
import type { AppTab } from "../../store/appStore";

interface BottomNavProps {
  activeTab: AppTab;
  dueCount: number;
  onSelect: (tab: AppTab) => void;
}

const ITEMS: Array<{ id: AppTab; label: string; icon: typeof Compass }> = [
  { id: "map", label: "剧场", icon: Compass },
  { id: "lexicon", label: "图鉴", icon: BookMarked },
  { id: "boss", label: "复盘", icon: Zap },
  { id: "settings", label: "设置", icon: Settings }
];

/**
 * Floating iOS 26 Liquid Glass Capsule Tab Bar (inspired by liquidglass.onemorethink.dev GlassTabBar).
 * Hovers cleanly above scrolling content with a sliding frosted active glass lens.
 */
export function BottomNav({ activeTab, dueCount, onSelect }: BottomNavProps) {
  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 mx-auto w-full max-w-[460px] bg-gradient-to-t from-[#F5F5F7]/90 via-[#F5F5F7]/45 to-transparent px-4 pt-5 pb-[max(0.9rem,env(safe-area-inset-bottom))] dark:from-[#141416]/90 dark:via-[#141416]/45">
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
                  : "text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#98989D] dark:hover:text-white"
              }`}
            >
              {active && (
                <motion.span
                  layoutId="lg-tabbar-lens"
                  transition={{ type: "spring", stiffness: 440, damping: 32 }}
                  className="absolute inset-0 -z-10 rounded-full bg-black/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] dark:bg-white/[0.12] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                />
              )}
              <div className="relative">
                <Icon className={`h-[20px] w-[20px] ${active ? "stroke-[2.25]" : "stroke-[1.75]"}`} />
                {item.id === "boss" && dueCount > 0 && (
                  <span className="absolute -right-2.5 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#FF3B30] px-1 text-[9px] font-bold text-white shadow-sm">
                    {dueCount > 9 ? "9+" : dueCount}
                  </span>
                )}
              </div>
              <span className={`text-[10px] leading-none ${active ? "font-semibold" : "font-medium"}`}>
                {item.label}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
