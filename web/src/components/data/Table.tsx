import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";
import { ScrollRegion } from "./ScrollRegion";

/**
 * A table in its own card, which scrolls sideways when it must (docs/09 §5).
 * The look comes from globals.css and is the same for a plain <table> in a
 * ScrollRegion. Inside a Card it has no second frame.
 *
 * `stack`: on a phone each row becomes a block with the name of the column
 * before each value; give every Td its `l`.
 */
export function Table({
  label,
  stack = false,
  className,
  children,
}: {
  /** What is in it, for the frame and the table. */
  label: string;
  stack?: boolean;
  /** Of the frame, e.g. "hidden md:block". */
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <ScrollRegion
      label={label}
      className={cn("bg-card rounded-xl border", className)}
    >
      <table aria-label={label} data-stack={stack ? "" : undefined}>
        {children}
      </table>
    </ScrollRegion>
  );
}

/** The head of a column. `num`: over numbers, so to the right. */
export function Th({
  num = false,
  ...rest
}: ComponentProps<"th"> & { num?: boolean }) {
  return <th scope="col" data-num={num ? "" : undefined} {...rest} />;
}

/** A cell. `num`: a number, to the right. `l`: the name of its column, shown on a phone in a `stack` table. */
export function Td({
  num = false,
  l,
  ...rest
}: ComponentProps<"td"> & { num?: boolean; l?: string }) {
  return <td data-num={num ? "" : undefined} data-l={l} {...rest} />;
}
