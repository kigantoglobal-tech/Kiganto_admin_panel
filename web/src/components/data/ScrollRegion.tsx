import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The one frame for what is wider than a phone: a table or a board scrolls
 * inside it, so the page never scrolls sideways (docs/09 §3, §7).
 *
 * - role="region" with a name and tabIndex={0}: the keyboard can reach the
 *   frame and scroll it (axe: scrollable-region-focusable).
 * - relative: text that is only read out is absolutely positioned; without a
 *   positioned frame around it, it widens the page.
 *
 * Every place that scrolls sideways uses this: scroll-region.test.ts finds the
 * ones that do not. A row of links (a <nav>) is no region: its links can be
 * reached with the keyboard already, and it keeps its own name.
 */
export function ScrollRegion({
  label,
  className,
  children,
}: {
  /** What is in the frame, usually the name of the table. */
  label: string;
  /** The look: border, corners, background, or the layout of a board. */
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(
        "focus-visible:ring-ring/50 relative overflow-x-auto outline-none focus-visible:ring-3",
        className,
      )}
    >
      {children}
    </div>
  );
}
