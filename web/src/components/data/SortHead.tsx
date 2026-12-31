import { ArrowDown, ArrowUp, ChevronsUpDown } from "lucide-react";
import Link from "next/link";
import { pressed, type Sort, sortText } from "@/lib/sort";
import { cn } from "@/lib/utils";

/** A column head that sorts (docs/09 §5 DataTable): a link, so the order is in the address. */
export function SortHead<K extends string>({
  label,
  column,
  sort,
  href,
  num = false,
}: {
  label: string;
  column: K;
  sort: Sort<K> | null;
  /** The page's own address with this order. */
  href: (sort: string) => string;
  /** Over numbers, so to the right. */
  num?: boolean;
}) {
  const on = sort?.key === column;
  const Icon = !on ? ChevronsUpDown : sort.down ? ArrowDown : ArrowUp;
  return (
    <th
      scope="col"
      data-num={num ? "" : undefined}
      aria-sort={!on ? undefined : sort.down ? "descending" : "ascending"}
      className="px-3 py-2 font-medium"
    >
      <Link
        href={href(sortText(pressed(column, sort)))}
        scroll={false}
        className={cn(
          "hover:text-foreground inline-flex items-center gap-1 whitespace-nowrap",
          on && "text-foreground",
        )}
      >
        {label}
        <Icon aria-hidden="true" className="size-3.5 shrink-0" />
      </Link>
    </th>
  );
}
