import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const FILL = {
  accent: "bg-primary",
  ok: "bg-status-ok",
  attention: "bg-[var(--yel)]",
  critical: "bg-status-critical",
} as const;

/**
 * How much of the whole: 6 px high. Decoration, so the number must stand
 * beside it in words. `percent` null keeps the space empty: not known is not 0.
 */
export function Bar({
  percent,
  tone = "accent",
  className,
}: {
  percent: number | null;
  tone?: keyof typeof FILL;
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "bg-surface-4 block h-1.5 min-w-[60px] overflow-hidden rounded-[3px]",
        percent === null && "invisible",
        className,
      )}
    >
      <span
        className={cn("block h-full", FILL[tone])}
        style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }}
      />
    </span>
  );
}

/** Name, bar and number on one line. Put several in a list. */
export function BarLine({
  label,
  percent,
  text,
  tone,
  words = false,
}: {
  label: ReactNode;
  percent: number | null;
  /** The number in words: "₹4.2L", "12 of 18", "Not measured yet". */
  text: string;
  tone?: keyof typeof FILL;
  /** Some lines of the list say more than a number ("12 of 18, behind"): then all bars end at one place. */
  words?: boolean;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,11em)_minmax(60px,1fr)_auto] items-center gap-2.5 py-[5px] text-sm">
      <span className="min-w-0">{label}</span>
      <Bar percent={percent} tone={tone} className="h-2.5" />
      <span
        className={cn(
          "min-w-[2.5em] text-right font-medium tabular-nums",
          words && "min-w-[7.75em]",
        )}
      >
        {text}
      </span>
    </div>
  );
}
