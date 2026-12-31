import Link from "next/link";
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The numbers on top of a page (docs/09 §5): one strip, a cell for each, as
 * many beside each other as fit, two on a phone. `label` names the strip for
 * a screen reader.
 */
export function Figures({
  label,
  className,
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="group"
      aria-label={label}
      className={cn(
        "bg-card grid grid-cols-[repeat(auto-fit,minmax(min(50%,136px),1fr))] overflow-hidden rounded-xl border",
        className,
      )}
    >
      {children}
    </div>
  );
}

export type FigureTone = "neutral" | "attention" | "critical" | "ok";

const TONE: Readonly<Record<FigureTone, string>> = {
  neutral: "",
  attention: "text-status-attention",
  critical: "text-status-critical",
  ok: "text-status-ok",
};

/**
 * One number with its label, a link to the list it counts wherever there is
 * one. The accessible name is the visible text ("3 Overdue"). A number that
 * could not be read is null and says "Not loaded"; one that does not exist
 * yet says why in `words`. Never 0 for either (G-10).
 */
export function Figure({
  value,
  words,
  label,
  href,
  tone = "neutral",
  note,
  more = false,
  countKey,
  ...rest
}: {
  /** A number, or one already written out ("₹4.2L", "71%"). */
  value?: number | string | null;
  /** Instead of a number: "Not measured yet", "2 failed in the last 24 hours". */
  words?: string;
  label: string;
  href?: string;
  /** The colour of the number. Not for 0: nothing overdue is not an alarm. */
  tone?: FigureTone;
  /** A line under the label: the money, the longest wait, what is missing. */
  note?: string | null;
  /** The rows read hit their limit: the real number is at least this. */
  more?: boolean;
  /** data-count, for tests and the QA SQL check. */
  countKey?: string;
} & { [data: `data-${string}`]: string | undefined }) {
  const missing = words === undefined && (value ?? null) === null;
  const text = missing ? "Not loaded" : (words ?? `${value}${more ? "+" : ""}`);
  const big = !missing && words === undefined;
  const className = cn(
    // Each cell draws its right and lower line; the outer ones fall under the frame.
    "@container -mr-px -mb-px flex min-w-0 flex-col border-r border-b px-[18px] py-4",
    href &&
      "hover:bg-surface-2 transition-colors focus-visible:-outline-offset-2!",
  );
  const data = {
    ...rest,
    ...(countKey === undefined
      ? {}
      : { "data-count": countKey, "data-value": value ?? "" }),
  };
  const body = (
    <>
      <span
        className={cn(
          "font-semibold",
          big
            ? "min-h-[33px] text-[30px] leading-[33px] tracking-[-1px] whitespace-nowrap tabular-nums"
            : "flex min-h-[33px] items-center text-base leading-snug font-medium",
          missing && "text-muted-foreground",
          !missing && value !== 0 && TONE[tone],
        )}
        // An amount stays on one line: a long one is smaller in a narrow cell.
        style={
          big && text.length > 5
            ? { fontSize: `min(30px, ${Math.floor(165 / text.length)}cqi)` }
            : undefined
        }
      >
        {text}
      </span>{" "}
      <span className="text-muted-foreground text-[13px]">{label}</span>
      {note ? (
        <>
          {" "}
          <span className="text-muted-foreground text-[12px]">{note}</span>
        </>
      ) : null}
    </>
  );
  return href ? (
    <Link href={href} className={className} {...data}>
      {body}
    </Link>
  ) : (
    <div className={className} {...data}>
      {body}
    </div>
  );
}
