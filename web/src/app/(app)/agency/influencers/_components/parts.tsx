import { BackLink as BackToList } from "@/components/layout/BackLink";
import { Chip } from "@/components/data/Chip";
import type { Tone } from "@/lib/enums";
import type { ReactNode } from "react";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Table, Th } from "@/components/data/Table";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import {
  campaignStatusLabel,
  HTTPS_LINK,
  rightsState,
  type RightsState,
} from "../_lib/model";

export const LINK = "text-link underline-offset-4 hover:underline";
const BASE = "/agency/influencers";

export function BackLink({
  href,
  children,
}: {
  href: string;
  children: string;
}) {
  return (
    <BackToList href={href} className={`text-sm ${LINK}`}>
      {children}
    </BackToList>
  );
}

/** The line under the title of the lists (prototype P:1386, without its numbers). */
export const LEDE =
  "The creator database: each creator's sector, campaigns with Kiganto, views, engagement and the review score after each campaign. Pick from the top of a sector instead of starting cold.";

export function InfluencerNoAccess() {
  return (
    <Page>
      <PageHead title="Influencers" lede={LEDE} />
      <NoAccess />
    </Page>
  );
}

/** The same words whether the record is missing or not shared, so nothing is told about it. */
export function NotAvailable({ what }: { what: "creator" | "campaign" }) {
  return (
    <Page>
      <PageHead
        title={what === "creator" ? "Creator" : "Campaign"}
        lede={
          what === "creator"
            ? "One creator of the database."
            : "One influencer campaign of a brand."
        }
      />
      <NoAccess
        title={`This ${what} is not available`}
        actions={
          <BackToList
            href={BASE}
            className={buttonVariants({ variant: "outline" })}
          >
            Back to influencers
          </BackToList>
        }
      >
        It does not exist, or it is not shared with you. Ask your team lead if
        you need it.
      </NoAccess>
    </Page>
  );
}

export function Facts({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="grid max-w-2xl grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm">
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

/** A chip for a status that is text in the database, not an enum: the word is always there. */
export function TextChip({
  tone,
  wrap = false,
  children,
}: {
  tone: Tone;
  /** Outside a table: a long text takes a second line instead of widening a phone's page. */
  wrap?: boolean;
  children: ReactNode;
}) {
  return (
    <Chip
      tone={tone}
      className={wrap ? "max-w-full shrink whitespace-normal" : undefined}
    >
      <span>{children}</span>
    </Chip>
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

const RIGHTS_TONE: Readonly<Record<RightsState, Tone>> = {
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
    <Table label={caption} stack>
      <thead>
        <tr>
          {head.map((name) => (
            <Th key={name} num={name.startsWith("#")}>
              {name.startsWith("[") ? (
                <span className="sr-only">{name.slice(1, -1)}</span>
              ) : (
                name.replace(/^#/, "")
              )}
            </Th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </Table>
  );
}
