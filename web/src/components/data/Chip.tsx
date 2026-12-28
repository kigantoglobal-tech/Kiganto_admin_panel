import type { ComponentProps } from "react";
import type { Tone } from "@/lib/enums";
import { cn } from "@/lib/utils";

const DOT: Readonly<Record<Tone, string>> = {
  ok: "bg-status-ok",
  attention: "bg-status-attention",
  critical: "bg-status-critical",
  info: "bg-status-info",
  neutral: "bg-tertiary",
};

/** The coloured dot of a chip. The word beside it says the same. */
export function Dot({ tone, className }: { tone: Tone; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-dot={tone}
      className={cn("size-1.5 shrink-0 rounded-full", DOT[tone], className)}
    />
  );
}

/**
 * A word in a grey pill (docs/09 §5). Only the dot has the colour of the
 * status, so a page full of chips stays quiet. `tone` null: a plain label,
 * without a dot. `alarm`: the pill itself is red, for the word "Critical".
 * For a value of a database enum use StatusChip.
 */
export function Chip({
  tone = null,
  alarm = false,
  className,
  children,
  ...rest
}: ComponentProps<"span"> & { tone?: Tone | null; alarm?: boolean }) {
  return (
    <span
      data-tone={tone ?? undefined}
      {...rest}
      className={cn(
        "bg-accent text-soft inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-xs leading-[1.6] font-medium whitespace-nowrap",
        alarm &&
          "bg-status-critical/13 border-status-critical/40 text-status-critical-text",
        className,
      )}
    >
      {tone ? <Dot tone={tone} /> : null}
      {children}
    </span>
  );
}
