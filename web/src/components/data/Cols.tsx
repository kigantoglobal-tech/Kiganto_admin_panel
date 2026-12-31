import { Children, type ReactNode } from "react";
import { cn } from "@/lib/utils";

const COLUMN = "flex min-w-0 flex-col gap-5";

/**
 * Two columns side by side, one under the other below 1024 px (the wide one
 * first). Without `side` (null, for example because the reader may not see
 * it) the main column takes the whole width.
 */
export function Cols({
  main,
  side,
  split = "3:2",
  equal = false,
  className,
}: {
  main: ReactNode;
  side?: ReactNode;
  /** 3:2 as on most pages, or two halves. */
  split?: "3:2" | "1:1";
  /** Both columns end at the same height: the last block of each one grows. */
  equal?: boolean;
  className?: string;
}) {
  const column = cn(COLUMN, equal && "[&>*:last-child]:grow");
  const alone = side === null || side === undefined || side === false;
  return (
    <div
      data-cols={alone ? undefined : ""}
      className={cn(
        "grid grid-cols-1 gap-5",
        !alone &&
          (split === "3:2"
            ? "lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
            : "lg:grid-cols-2"),
        !equal && "items-start",
        className,
      )}
    >
      <div className={column}>{main}</div>
      {alone ? null : <div className={column}>{side}</div>}
    </div>
  );
}

/**
 * Equal cards beside each other, as many as fit; one below the other on a
 * phone. It is a list, so a screen reader says how many there are: every
 * child is one entry, and cards of one row are equally high.
 */
export function CardGrid({
  label,
  size = "small",
  className,
  children,
}: {
  /** What the cards are, e.g. "Brands". */
  label: string;
  /** The least width of a card: 260 px (small) or 340 px (wide). */
  size?: "small" | "wide";
  className?: string;
  children: ReactNode;
}) {
  return (
    <ul
      role="list"
      aria-label={label}
      className={cn(
        "grid gap-4",
        size === "small"
          ? "grid-cols-[repeat(auto-fit,minmax(min(100%,260px),1fr))]"
          : "grid-cols-[repeat(auto-fit,minmax(min(100%,340px),1fr))]",
        className,
      )}
    >
      {Children.toArray(children).map((card, i) => (
        <li
          key={typeof card === "object" && "key" in card ? card.key : i}
          className="min-w-0 *:h-full"
        >
          {card}
        </li>
      ))}
    </ul>
  );
}
