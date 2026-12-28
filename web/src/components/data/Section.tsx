import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** A white card. `tight` for a list of rows that have their own height. A table brings its own card (Table.tsx). */
export function Card({
  tight = false,
  className,
  children,
}: {
  tight?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      data-card=""
      className={cn(
        "bg-card flex min-w-0 flex-col gap-3 rounded-xl border",
        tight ? "px-[18px] pt-1.5 pb-2.5" : "p-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * One part of a page (docs/09 §1): the heading stands above the card, not in
 * it, with at most one small button or link to the right. The section is
 * named by its heading, so it can be found by a screen reader and by a test.
 */
export function Section({
  id,
  title,
  lede,
  action,
  card = true,
  headingLevel = 2,
  headingId = `${id}-heading`,
  className,
  children,
  ...rest
}: {
  id: string;
  title: ReactNode;
  /** A line under the heading, only where the title does not say enough. */
  lede?: ReactNode;
  action?: ReactNode;
  /** false: what is inside brings its own card: Table, Figures, CardGrid, EmptyState. */
  card?: boolean | "tight";
  headingLevel?: 2 | 3;
  headingId?: string;
  className?: string;
  children: ReactNode;
} & { [data: `data-${string}`]: string | undefined }) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  return (
    <section
      id={id}
      aria-labelledby={headingId}
      data-section=""
      {...rest}
      className={cn("flex min-w-0 flex-col gap-3", className)}
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <Heading
          id={headingId}
          className="max-w-full min-w-0 text-lg font-semibold wrap-anywhere"
        >
          {title}
        </Heading>
        {action}
      </div>
      {lede ? (
        <div className="text-muted-foreground -mt-1.5 max-w-[72ch] text-[13px]">
          {lede}
        </div>
      ) : null}
      {card ? <Card tight={card === "tight"}>{children}</Card> : children}
    </section>
  );
}
