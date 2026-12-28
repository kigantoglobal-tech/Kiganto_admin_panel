import { Chip } from "@/components/data/Chip";
import Link from "next/link";
import type { ReactNode } from "react";
import { pillClass } from "@/components/data/pill";
import { Card } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import type { EnumValue } from "@/lib/enums";
import { MISSING_LABEL } from "@/lib/format";
import { type BrandTab, isHealthStale, isInternal } from "../_lib/brand";
import { AnnounceArea } from "./Filled";

/** Kiganto's own brand (docs/02, Q-14). Client brands show nothing. */
export function InternalTag({ kind }: { kind: string }) {
  return isInternal(kind) ? <Chip data-brand-internal="">Internal</Chip> : null;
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
        <Chip data-health-stale="">{MISSING_LABEL.notReviewed}</Chip>
      ) : null}
    </>
  );
}

const tabHref = (slug: string, id: string) =>
  `/brands/${encodeURIComponent(slug)}?tab=${id}`;

/** The brand's tabs as links, so each has its own address (docs/09 §3). */
export function BrandTabs({
  slug,
  tabs,
  current,
  deeper = false,
}: {
  slug: string;
  tabs: BrandTab[];
  current: string;
  /** A part under the tab is on screen, not the tab's own first page. */
  deeper?: boolean;
}) {
  return (
    <nav aria-label="Brand pages">
      <Pills
        slug={slug}
        tabs={tabs}
        current={current}
        mark={deeper ? "true" : "page"}
      />
    </nav>
  );
}

/** The parts of one tab, a row under the tabs. Nothing when the tab has one part. */
export function BrandPartTabs({
  slug,
  tab,
  parts,
  others,
  current,
}: {
  slug: string;
  /** The name of the tab. */
  tab: string;
  parts: BrandTab[];
  /** Of teams the brand buys nothing from: still there, but apart. */
  others: BrandTab[];
  current: string;
}) {
  if (parts.length === 0) return null;
  return (
    <nav
      aria-label={`Parts of ${tab}`}
      className="flex flex-wrap items-center gap-x-4 gap-y-2"
    >
      <Pills slug={slug} tabs={parts} current={current} mark="page" />
      {others.length > 0 ? (
        <p className="text-muted-foreground flex flex-wrap items-center gap-x-2 text-[13px]">
          Not in the contract:
          {others.map((part) => (
            <Link
              key={part.id}
              href={tabHref(slug, part.id)}
              className="inline-flex min-h-6 items-center underline underline-offset-4 pointer-coarse:min-h-11"
            >
              {part.label}
            </Link>
          ))}
        </p>
      ) : null}
    </nav>
  );
}

function Pills({
  slug,
  tabs,
  current,
  mark,
}: {
  slug: string;
  tabs: BrandTab[];
  current: string;
  mark: "page" | "true";
}) {
  return (
    <ul className="flex flex-wrap gap-1">
      {tabs.map((tab) => (
        <li key={tab.id}>
          <Link
            href={tabHref(slug, tab.id)}
            aria-current={tab.id === current ? mark : undefined}
            className={pillClass(tab.id === current)}
          >
            {tab.label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

/**
 * One part of a page: the heading, and below it a white card when `card`
 * says so (what is inside has none of its own). The form results of a panel
 * with `announces` are said under its heading.
 */
export function Panel({
  id,
  title,
  lede,
  action,
  card = false,
  headingLevel = 2,
  announces = false,
  children,
}: {
  id: string;
  title: string;
  lede?: ReactNode;
  /** One small button or link beside the heading. */
  action?: ReactNode;
  card?: boolean;
  headingLevel?: 2 | 3;
  /**
   * May have forms that go with their row (archive, bring back): their result
   * is said here. Never by the rights of the reader: when that check fails after
   * a save, the confirmation would go too.
   */
  announces?: boolean;
  children: ReactNode;
}) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const body = card ? <Card>{children}</Card> : children;
  return (
    <section
      id={id}
      aria-labelledby={`${id}-heading`}
      data-section=""
      className="flex min-w-0 flex-col gap-3"
    >
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <Heading
          id={`${id}-heading`}
          tabIndex={announces ? -1 : undefined}
          className="focus-visible:ring-ring/50 w-fit max-w-full min-w-0 rounded text-lg font-semibold wrap-anywhere outline-none focus-visible:ring-3"
        >
          {title}
        </Heading>
        {action}
      </div>
      {lede ? (
        <p className="text-muted-foreground -mt-1.5 max-w-[72ch] text-[13px]">
          {lede}
        </p>
      ) : null}
      {announces ? (
        <AnnounceArea headingId={`${id}-heading`}>{body}</AnnounceArea>
      ) : (
        body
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
