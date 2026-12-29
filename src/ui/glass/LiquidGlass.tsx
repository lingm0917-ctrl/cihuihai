import type { ReactNode } from "react";
import { motion } from "framer-motion";

interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

interface GlassSegmentedControlProps<T extends string> {
  options: Array<SegmentedOption<T>>;
  value: T;
  onChange: (value: T) => void;
  layoutId: string;
  size?: "sm" | "md";
  overMedia?: boolean;
  fullWidth?: boolean;
}

/**
 * Authentic Apple HIG Segmented Control (iOS 18 / iOS 26):
 * Crisp rounded track with elevated sliding thumb; keeps pill shape when floating over media.
 */
export function GlassSegmentedControl<T extends string>({
  options,
  value,
  onChange,
  layoutId,
  size = "sm",
  overMedia = false,
  fullWidth = false
}: GlassSegmentedControlProps<T>) {
  const heightCls = size === "md" ? "h-8 text-[13px]" : "h-7 text-[12.5px]";
  const outerRadius = overMedia ? "rounded-full p-0.5" : "rounded-[10px] p-[2.5px]";
  const thumbRadius = overMedia ? "rounded-full" : "rounded-[8px]";

  return (
    <div
      className={`relative items-center ${
        fullWidth ? "grid w-full" : "inline-flex"
      } ${outerRadius} ${
        overMedia
          ? "lg-over-media"
          : "bg-[rgba(118,118,128,0.12)] dark:bg-[rgba(118,118,128,0.28)]"
      }`}
      style={
        fullWidth
          ? { gridTemplateColumns: `repeat(${options.length}, minmax(0, 1fr))` }
          : undefined
      }
    >
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onChange(opt.value);
            }}
            className={`relative z-10 inline-flex items-center justify-center whitespace-nowrap px-3 font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#007AFF]/40 ${thumbRadius} ${heightCls} ${
              active
                ? "text-black dark:text-white"
                : overMedia
                  ? "text-black/70 hover:text-black dark:text-white/80 dark:hover:text-white"
                  : "text-[rgba(60,60,67,0.68)] hover:text-black dark:text-[rgba(235,235,245,0.66)] dark:hover:text-white"
            }`}
          >
            {active && (
              <motion.span
                layoutId={layoutId}
                transition={{ type: "spring", stiffness: 460, damping: 34 }}
                className={`absolute inset-0 -z-10 ${thumbRadius} bg-white shadow-[0_1px_3px_rgba(0,0,0,0.1),0_1px_1px_rgba(0,0,0,0.05)] dark:bg-[#3A3A3C] dark:shadow-[0_1px_4px_rgba(0,0,0,0.45)]`}
              />
            )}
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

interface GlassSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
}

/** Authentic Apple HIG toggle switch with tactile spring knob */
export function GlassSwitch({ checked, onChange, ariaLabel }: GlassSwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[30px] w-[50px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 ${
        checked
          ? "bg-[#34C759]"
          : "bg-black/[0.14] dark:bg-white/[0.18]"
      }`}
    >
      <motion.span
        layout
        transition={{ type: "spring", stiffness: 520, damping: 32 }}
        className={`block h-[26px] w-[26px] rounded-full bg-white shadow-[0_2px_5px_rgba(0,0,0,0.18),0_0.5px_1px_rgba(0,0,0,0.1)] ${
          checked ? "ml-auto" : "ml-0"
        }`}
      />
    </button>
  );
}

interface GlassIconDropletProps {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  ariaLabel: string;
  children: ReactNode;
  active?: boolean;
  overMedia?: boolean;
  size?: "sm" | "md";
  className?: string;
}

/** Circular tactile Liquid Glass icon button (36px or 40px touch target) */
export function GlassIconDroplet({
  onClick,
  ariaLabel,
  children,
  active = false,
  overMedia = false,
  size = "md",
  className = ""
}: GlassIconDropletProps) {
  const dim = size === "sm" ? "h-8 w-8" : "h-10 w-10";
  const surface = overMedia
    ? "lg-over-media text-[#1D1D1F] dark:text-white"
    : active
      ? "bg-[#007AFF]/14 text-[#007AFF] ring-1 ring-[#007AFF]/30 dark:bg-[#0A84FF]/22 dark:text-[#64B5FF]"
      : "bg-black/[0.05] text-[#1D1D1F] hover:bg-black/[0.09] dark:bg-white/[0.1] dark:text-[#F5F5F7] dark:hover:bg-white/[0.15]";

  return (
    <button
      type="button"
      aria-label={ariaLabel}
      onClick={onClick}
      className={`inline-flex shrink-0 items-center justify-center rounded-full transition-transform active:scale-92 ${dim} ${surface} ${className}`}
    >
      {children}
    </button>
  );
}
