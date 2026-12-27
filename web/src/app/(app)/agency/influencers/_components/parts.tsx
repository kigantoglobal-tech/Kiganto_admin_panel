import Link from "next/link";
import type { ReactNode } from "react";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  campaignStatusLabel,
  HTTPS_LINK,
  rightsState,
  type RightsState,
} from "../_lib/model";

export const TD = "px-3 py-1.5";
export const NUM = "text-right tabular-nums whitespace-nowrap";
export const LINK = "text-link underline-offset-4 hover:underline";
export const ROW = "h-9 border-t align-top";
const BASE = "/agency/influencers";

export function BackLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <Link href={href} className={`text-sm ${LINK}`}>
      {children}
    </Link>
  );
}

export function InfluencerNoAccess() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Influencers</h1>
      <NoAccess />
    </div>
  );
}

/** The same words whether the record is missing or not shared, so nothing is told about it. */
export function NotAvailable({ what }: { what: "creator" | "campaign" }) {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">
        {what === "creator" ? "Creator" : "Campaign"}
      </h1>
      <NoAccess
        title={`This ${what} is not available`}
        actions={
          <Link href={BASE} className={buttonVariants({ variant: "outline" })}>
            Back to influencers
          </Link>
        }
      >
        It does not exist, or it is not shared with you. Ask your team lead if
        you need it.
      </NoAccess>
    </div>
  );
}

/** The page's heading: a name without spaces breaks instead of widening the page. */
export function PageTitle({ children }: { children: string }) {
  return (
    <h1 className="min-w-0 text-2xl font-semibold wrap-anywhere">{children}</h1>
  );
}

export function Section({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="text-lg font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid max-w-2xl grid-cols-[8rem_1fr] gap-x-4 gap-y-2 text-sm">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="min-w-0 break-words">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** An outside link; anything but a plain https address is shown as missing. */
export function OutLink({
  url,
  missing,
  children,
}: {
  url: string | null;
  missing: string;
  children: string;
}) {
  if (!url || !HTTPS_LINK.test(url)) return <>{missing}</>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" className={LINK}>
      {children}
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  );
}

const TONES = {
  neutral: "text-muted-foreground border-border",
  info: "text-status-info border-status-info/40",
  ok: "text-status-ok border-status-ok/40",
  attention: "text-status-attention border-status-attention/40",
  critical: "text-status-critical border-status-critical/40",
} as const;

/** A chip for a status that is text in the database, not an enum: the word is always there. */
export function TextChip({
  tone,
  wrap = false,
  children,
}: {
  tone: keyof typeof TONES;
  /** Outside a table: a long text takes a second line instead of widening a phone's page. */
  wrap?: boolean;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "bg-card inline-flex items-center gap-1.5 rounded-full border px-2 text-xs font-medium",
        wrap
          ? "min-h-5 max-w-full py-0.5 leading-tight"
          : "h-5 shrink-0 leading-none whitespace-nowrap",
        TONES[tone],
      )}
    >
      <span
        aria-hidden="true"
        className="size-1.5 shrink-0 rounded-full bg-current"
      />
      <span>{children}</span>
    </span>
  );
}

export function CampaignChip({ status }: { status: string | null }) {
  return (
    <TextChip
      tone={
        status === "live" ? "ok" : status === "planning" ? "info" : "neutral"
      }
    >
      {campaignStatusLabel(status)}
    </TextChip>
  );
}

const RIGHTS_TONE: Readonly<Record<RightsState, keyof typeof TONES>> = {
  missing: "attention",
  ended: "critical",
  soon: "attention",
  running: "ok",
};

export function RightsText({
  until,
  today,
  wrap,
}: {
  until: string | null;
  today: string;
  wrap?: boolean;
}) {
  const state = rightsState(until, today);
  const words = !until
    ? "End date not recorded"
    : `${state === "ended" ? "Ended" : "Until"} ${formatDate(until)}${state === "soon" ? ", ending soon" : ""}`;
  return (
    <TextChip tone={RIGHTS_TONE[state]} wrap={wrap}>
      {words}
    </TextChip>
  );
}

/** Shown when the database could not say what the person may do: not the same as "nothing". */
export function RightsUnknown() {
  return (
    <p role="alert" className="text-sm">
      What you may do here could not be checked, so the forms are not shown.
      Reload the page to try again.
    </p>
  );
}

type BrandRef = { id: string; slug: string; name: string } | null;

/**
 * Where these remarks live. Creators and campaigns are not remark record
 * types (spec threads.record_type), so as with handoffs and blockers
 * (registers.ts remarkKey): a creator's sit on the Creators page, a
 * campaign's and its creators' on the brand, anchored to the row.
 */
export function CreatorBadge({ id, name }: { id: string; name: string }) {
  return (
    <span className="group/badge inline-flex">
      <ThreadBadge
        recordType="page"
        recordId={null}
        pageKey="creators"
        anchor={`creator:${id}`}
        label={name}
        startPageKey="creators"
        goTo={`${BASE}/creators/${id}`}
        place="Influencers"
      />
    </span>
  );
}

export function CampaignBadge({
  campaign,
  entry,
}: {
  campaign: { id: string; name: string; brand_id: string; brand: BrandRef };
  /** A creator in the campaign: the badge is theirs. */
  entry?: { id: string; name: string };
}) {
  const path = `${BASE}/campaigns/${campaign.id}`;
  return (
    <span className="group/badge inline-flex">
      <ThreadBadge
        recordType="brand"
        recordId={campaign.brand_id}
        anchor={
          entry
            ? `campaign_creator:${entry.id}`
            : `influencer_campaign:${campaign.id}`
        }
        label={entry ? `${entry.name}, ${campaign.name}` : campaign.name}
        startPageKey={
          campaign.brand ? `brand:${campaign.brand.slug}` : "creators"
        }
        goTo={entry ? `${path}/creators/${entry.id}` : path}
        place="Influencers"
      />
    </span>
  );
}

/** Go to on a remark outlines the element with this value. */
export function pageAnchor(creatorId: string): string {
  return keyId({
    recordType: "page",
    recordId: null,
    pageKey: "creators",
    anchor: `creator:${creatorId}`,
  });
}
export function brandAnchor(brandId: string, anchor: string): string {
  return keyId({
    recordType: "brand",
    recordId: brandId,
    pageKey: null,
    anchor,
  });
}

export function CutNote({ limit }: { limit: number }) {
  return (
    <p className="text-muted-foreground text-sm" role="status">
      Showing the first {limit}. Use the filters to see the rest.
    </p>
  );
}

export function TableFrame({
  caption,
  head,
  children,
}: {
  caption: string;
  /** Column names; one that starts with # holds numbers, one in brackets is only read out. */
  head: string[];
  children: ReactNode;
}) {
  return (
    // relative: the text that is only read out must stay inside the scrolling frame,
    // or it widens the page on a phone.
    <ScrollRegion label={caption} className="rounded-xl border">
      <table className="w-full text-[13px]" aria-label={caption}>
        <thead className="bg-muted/40 text-muted-foreground text-left">
          <tr>
            {head.map((name) => (
              <th
                key={name}
                scope="col"
                className={cn(
                  "px-3 py-2 font-medium",
                  name.startsWith("#") && "text-right",
                )}
              >
                {name.startsWith("[") ? (
                  <span className="sr-only">{name.slice(1, -1)}</span>
                ) : (
                  name.replace(/^#/, "")
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </ScrollRegion>
  );
}
