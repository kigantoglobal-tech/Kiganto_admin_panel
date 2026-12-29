import { BackLink } from "@/components/layout/BackLink";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import {
  brandAnchor,
  LINK,
  TextChip,
} from "@/app/(app)/agency/influencers/_components/parts";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { BrandRef } from "../_lib/data";
import {
  atTarget,
  BASE,
  type Better,
  change,
  DAYS,
  type KeywordState,
  noPosition,
  percentText,
  SOURCE_TEXT,
  type SourceState,
  WEB_LINK,
} from "../_lib/model";

export const LEDE =
  "Every website of the brands on one screen, read from Search Console and Google Analytics. Either tool opens in one click.";

export function SeoNoAccess() {
  return (
    <Page>
      <PageHead title="SEO" lede={LEDE} />
      <NoAccess />
    </Page>
  );
}

/** The same words whether the record is missing or not shared, so nothing is told about it. */
export function NotAvailable({ what }: { what: string }) {
  return (
    <Page>
      <PageHead
        title={what.charAt(0).toUpperCase() + what.slice(1)}
        lede="One record of the SEO pages."
      />
      <NoAccess
        title={`This ${what} is not available`}
        actions={
          <BackLink
            href={BASE}
            className={buttonVariants({ variant: "outline" })}
          >
            Back to SEO
          </BackLink>
        }
      >
        It does not exist, or it is not shared with you. Ask your team lead if
        you need it.
      </NoAccess>
    </Page>
  );
}

const CHANGES = {
  better: { icon: ArrowUp, tone: "text-status-ok", word: "Better" },
  worse: { icon: ArrowDown, tone: "text-status-critical", word: "Worse" },
  same: { icon: Minus, tone: "text-muted-foreground", word: "The same" },
} as const;

/**
 * A number of the last 28 days, and what it was in the 28 before. The arrow
 * goes up when it got better: for a position that is a lower number. No
 * number is "No data yet", never 0 (G-10).
 */
export function Figure({
  now,
  before,
  better = "higher",
  percent = false,
  text,
}: {
  now: number | null | undefined;
  before: number | null | undefined;
  better?: Better;
  /** Say the change in percent too; not for a position. */
  percent?: boolean;
  text: (n: number) => string;
}) {
  if (now === null || now === undefined)
    return <span className="text-muted-foreground">No data yet</span>;
  const move = change(now, before ?? null, better);
  const moved = percent ? percentText(now, before ?? null) : null;
  const { icon: Icon, tone, word } = CHANGES[move ?? "same"];
  return (
    <span className="inline-flex flex-col">
      <span>{text(now)}</span>
      {move ? (
        <span
          data-change={move}
          className={cn("text-xs whitespace-nowrap", tone)}
        >
          <Icon
            aria-hidden="true"
            className="mr-0.5 inline size-3 align-[-1.5px]"
          />
          <span className="sr-only">{word}, </span>
          {moved ? `${moved}, ` : ""}was {text(before!)}
        </span>
      ) : null}
    </span>
  );
}

/** What the numbers are, said once above the table. */
export function NumbersNote() {
  return (
    <p className="text-muted-foreground max-w-prose text-sm">
      Each number is for the {DAYS} days up to its date, compared with the{" "}
      {DAYS} days before. Search Console is 2 to 3 days behind, and Google
      Analytics still corrects its last 2 days. Google may leave out or estimate
      small numbers. For the position, 1 is the top.
    </p>
  );
}

/** The last day the numbers are for, and how many of the 28 days have any. */
export function DataUntil({
  day,
  days,
  property,
}: {
  day: string | null | undefined;
  days: number | undefined;
  /** Without one the source is not set up: there will be no data. */
  property: string | null;
}) {
  if (!property) return <>Not set up</>;
  if (!day) return <>No data yet</>;
  return (
    <>
      {formatDate(day)}
      {days !== undefined && days < DAYS ? (
        <span className="text-muted-foreground block text-xs">
          {days} of {DAYS} days have data
        </span>
      ) : null}
    </>
  );
}

const SOURCE_TONE = {
  not_set: "neutral",
  waiting: "info",
  no_access: "attention",
  lost: "critical",
  failing: "attention",
  read: "ok",
} as const;

export function SourceChip({ state }: { state: SourceState }) {
  return (
    <TextChip tone={SOURCE_TONE[state]} wrap>
      {SOURCE_TEXT[state]}
    </TextChip>
  );
}

export function TargetChip({
  keyword,
}: {
  keyword: KeywordState & { last_checked_on: string | null };
}) {
  const at = atTarget(keyword);
  return at === null ? (
    <TextChip tone={keyword.last_checked_on ? "attention" : "neutral"}>
      {noPosition(keyword.last_checked_on)}
    </TextChip>
  ) : at ? (
    <TextChip tone="ok">At target</TextChip>
  ) : (
    <TextChip tone="attention">Below target</TextChip>
  );
}

/** A page of the client's website; anything but a plain web address is shown as missing. */
export function PageLink({ url }: { url: string | null }) {
  if (!url || !WEB_LINK.test(url)) return <>Not set</>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className={`${LINK} break-all`}
    >
      {url.replace(/^https?:\/\//i, "")}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

type Kind = "site" | "keyword" | "issue";
interface OnBrand {
  brand_id: string;
  brand: BrandRef | null;
}

/**
 * Websites, keywords and issues are not remark record types (spec
 * threads.record_type), so as with campaigns their remarks sit on the brand,
 * anchored to the row.
 */
export function SeoBadge({
  kind,
  id,
  label,
  on,
}: {
  kind: Kind;
  id: string;
  label: string;
  on: OnBrand;
}) {
  return (
    <span className="group/badge inline-flex">
      <ThreadBadge
        recordType="brand"
        recordId={on.brand_id}
        anchor={`seo_${kind}:${id}`}
        label={label}
        startPageKey={on.brand ? `brand:${on.brand.slug}` : "seo"}
        goTo={`${BASE}/${kind}s/${id}`}
        place="SEO"
      />
    </span>
  );
}
/** Go to on a remark outlines the element with this value. */
export const seoAnchor = (kind: Kind, id: string, on: OnBrand): string =>
  brandAnchor(on.brand_id, `seo_${kind}:${id}`);
