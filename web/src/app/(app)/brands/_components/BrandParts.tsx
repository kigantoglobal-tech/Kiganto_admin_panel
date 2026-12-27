import Link from "next/link";
import type { ReactNode } from "react";
import { StatusChip } from "@/components/data/StatusChip";
import type { EnumValue } from "@/lib/enums";
import { MISSING_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type BrandTab, isHealthStale, isInternal } from "../_lib/brand";
import { AnnounceArea } from "./Filled";

const TAG =
  "bg-card text-muted-foreground inline-flex h-5 shrink-0 items-center rounded-full border px-2 text-xs leading-none font-medium whitespace-nowrap";

/** Kiganto's own brand (docs/02, TODO(Q-14)). Client brands show nothing. */
export function InternalTag({ kind }: { kind: string }) {
  return isInternal(kind) ? (
    <span className={TAG} data-brand-internal="">
      Internal
    </span>
  ) : null;
}

/** The health colour, and "not reviewed" when the call is over 8 days old or was never made (F7). */
export function HealthChips({
  health,
  updatedAt,
}: {
  health: EnumValue<"health"> | null;
  updatedAt: string | null;
}) {
  return (
    <>
      {health ? <StatusChip enumName="health" value={health} /> : null}
      {!health || isHealthStale(updatedAt) ? (
        <span className={TAG} data-health-stale="">
          {MISSING_LABEL.notReviewed}
        </span>
      ) : null}
    </>
  );
}

/** The brand's tabs as links, so each has its own address (docs/09 §3). */
export function BrandTabs({
  slug,
  tabs,
  current,
}: {
  slug: string;
  tabs: BrandTab[];
  current: string;
}) {
  return (
    <nav aria-label="Brand pages" className="overflow-x-auto border-b">
      <ul className="flex gap-1">
        {tabs.map((tab) => (
          <li key={tab.id}>
            <Link
              href={`/brands/${encodeURIComponent(slug)}?tab=${tab.id}`}
              aria-current={tab.id === current ? "page" : undefined}
              className={cn(
                "focus-visible:ring-ring/50 inline-flex h-9 items-center border-b-2 px-3 text-sm font-medium whitespace-nowrap outline-none focus-visible:ring-3 focus-visible:ring-inset",
                tab.id === current
                  ? "border-link text-link"
                  : "text-muted-foreground hover:text-foreground border-transparent",
              )}
            >
              {tab.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export function Panel({
  id,
  title,
  announces = false,
  children,
}: {
  id: string;
  title: string;
  /**
   * May have forms that go with their row (archive, bring back): their result
   * is said here. Never by the rights of the reader: when that check fails after
   * a save, the confirmation would go too.
   */
  announces?: boolean;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      className="flex flex-col gap-3"
    >
      <h2
        id={`${id}-heading`}
        tabIndex={announces ? -1 : undefined}
        className="focus-visible:ring-ring/50 w-fit rounded text-lg font-semibold outline-none focus-visible:ring-3"
      >
        {title}
      </h2>
      {announces ? (
        <AnnounceArea headingId={`${id}-heading`}>{children}</AnnounceArea>
      ) : (
        children
      )}
    </section>
  );
}

/** Label and value pairs. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="grid max-w-2xl grid-cols-[9rem_1fr] gap-x-4 gap-y-2 text-sm">
      {items.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}
