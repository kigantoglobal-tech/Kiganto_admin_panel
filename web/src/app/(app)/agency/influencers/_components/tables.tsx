import Link from "next/link";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import type {
  CampaignRow,
  CreatorRow,
  Entry,
  EntryOfCampaign,
  OutreachRow,
} from "../_lib/data";
import {
  contentIsIn,
  countText,
  followUpDue,
  needsRights,
  OUTREACH_LABELS,
  outreachStage,
} from "../_lib/model";
import {
  brandAnchor,
  CampaignBadge,
  CampaignChip,
  CreatorBadge,
  LINK,
  NUM,
  OutLink,
  pageAnchor,
  RightsText,
  ROW,
  TableFrame,
  TD,
  TextChip,
} from "./parts";

const BASE = "/agency/influencers";

export function CreatorTable({
  rows,
  remarks,
}: {
  rows: CreatorRow[];
  /** The person reads the Creators page's remarks. */
  remarks: boolean;
}) {
  return (
    <TableFrame
      caption="Creators"
      head={[
        "Creator",
        "Sector",
        "Platform",
        "#Followers",
        "#Average views",
        "#Engagement",
        "#Campaigns you see",
        "Brands",
        "#Score",
        "Last contact",
        ...(remarks ? ["[Remarks]"] : []),
      ]}
    >
      {rows.map((row) => {
        const brands = [
          ...new Set(
            row.campaigns
              .map((c) => c.campaign?.brand?.name)
              .filter((name): name is string => Boolean(name)),
          ),
        ];
        return (
          <tr
            key={row.id}
            data-creator={row.id}
            data-remark-anchor={pageAnchor(row.id)}
            className={ROW}
          >
            <td className={TD}>
              <Link
                href={`${BASE}/creators/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {row.name}
              </Link>{" "}
              {row.status === "do_not_use" ? (
                <TextChip tone="critical">Do not use</TextChip>
              ) : null}
              <span className="text-muted-foreground block text-xs">
                {row.handle} · {row.city ?? "City not recorded"}
              </span>
            </td>
            <td className={TD}>{row.sector?.name ?? "Not recorded"}</td>
            <td className={TD}>{enumLabel("social_platform", row.platform)}</td>
            <td className={`${TD} ${NUM}`}>{countText(row.followers)}</td>
            <td className={`${TD} ${NUM}`}>{countText(row.avg_views)}</td>
            <td className={`${TD} ${NUM}`}>
              {row.engagement_rate === null
                ? "Not recorded"
                : `${row.engagement_rate}%`}
            </td>
            <td className={`${TD} ${NUM}`}>
              {row.campaigns.length === 0 ? "None" : row.campaigns.length}
            </td>
            <td className={TD}>
              {brands.length > 0 ? brands.join(", ") : "None"}
            </td>
            <td className={`${TD} ${NUM}`}>
              {row.internal_score === null
                ? "Not scored"
                : `${row.internal_score} / 5`}
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              {formatDate(row.last_outreach_at, { missing: "Not contacted" })}
            </td>
            {remarks ? (
              <td className={TD}>
                <CreatorBadge id={row.id} name={row.name} />
              </td>
            ) : null}
          </tr>
        );
      })}
    </TableFrame>
  );
}

export function OutreachStageText({
  row,
  today,
}: {
  row: OutreachRow;
  today: string;
}) {
  const stage = outreachStage(row);
  const due = followUpDue(row, today);
  return (
    <span className="flex flex-col items-start gap-1">
      <TextChip
        tone={
          stage === "replied"
            ? "info"
            : stage === "closed"
              ? "neutral"
              : "attention"
        }
      >
        {OUTREACH_LABELS[stage]}
      </TextChip>
      {stage === "closed" ? null : (
        <span
          className={
            due
              ? "text-status-critical text-xs font-medium"
              : "text-muted-foreground text-xs"
          }
        >
          {row.follow_up_on
            ? `Follow up ${formatDate(row.follow_up_on)}${due ? ", due" : ""}`
            : "No follow-up planned"}
        </span>
      )}
    </span>
  );
}

/** What the contact was about; a campaign or brand the reader cannot open is named as hidden (G-10). */
export function aboutText(row: OutreachRow): string {
  if (row.campaign_id) return row.campaign?.name ?? "Campaign hidden";
  if (row.brand_id) return brandText(row.brand_id, row.brand?.name ?? null);
  return "No brand yet";
}

export function OutreachTable({
  rows,
  today,
  remarks,
}: {
  rows: OutreachRow[];
  today: string;
  /** The person reads the Creators page's remarks. */
  remarks: boolean;
}) {
  return (
    <TableFrame
      caption="Outreach"
      head={[
        "Creator",
        "About",
        "Contacted",
        "By",
        "Stage",
        "Outcome",
        ...(remarks ? ["[Remarks]"] : []),
      ]}
    >
      {rows.map((row) => (
        <tr key={row.id} data-outreach={row.id} className={ROW}>
          <td className={TD}>
            {row.creator ? (
              <Link
                href={`${BASE}/creators/${row.creator.id}#creator-outreach`}
                className={`font-medium ${LINK}`}
              >
                {row.creator.name}
              </Link>
            ) : (
              "Creator hidden"
            )}
          </td>
          <td className={TD}>{aboutText(row)}</td>
          <td className={`${TD} whitespace-nowrap`}>
            {formatDate(row.at)}
            {row.channel
              ? `, ${enumLabel("contact_channel", row.channel).toLowerCase()}`
              : ""}
          </td>
          <td className={TD}>{row.by?.name ?? "Not recorded"}</td>
          <td className={TD}>
            <OutreachStageText row={row} today={today} />
          </td>
          <td className={TD}>{row.outcome ?? "None yet"}</td>
          {remarks ? (
            <td className={TD}>
              {row.creator ? (
                <CreatorBadge id={row.creator.id} name={row.creator.name} />
              ) : null}
            </td>
          ) : null}
        </tr>
      ))}
    </TableFrame>
  );
}

export function CampaignTable({ rows }: { rows: CampaignRow[] }) {
  return (
    <TableFrame
      caption="Campaigns"
      head={[
        "Campaign",
        "Brand",
        "Status",
        "Starts",
        "Ends",
        "#Budget",
        "#Creators",
        "Owner",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => {
        const active = row.creators.filter(
          (c) => c.status !== "cancelled" && c.status !== "rejected",
        ).length;
        return (
          <tr
            key={row.id}
            data-campaign={row.id}
            data-remark-anchor={brandAnchor(
              row.brand_id,
              `influencer_campaign:${row.id}`,
            )}
            className={ROW}
          >
            <td className={TD}>
              <Link
                href={`${BASE}/campaigns/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {row.name}
              </Link>
            </td>
            <td className={TD}>
              {brandText(row.brand_id, row.brand?.name ?? null)}
            </td>
            <td className={TD}>
              <CampaignChip status={row.status} />
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              {formatDate(row.start_on, { missing: "Not set" })}
            </td>
            <td className={`${TD} whitespace-nowrap`}>
              {formatDate(row.end_on, { missing: "Not set" })}
            </td>
            <td className={`${TD} ${NUM}`}>
              {formatRupees(row.budget, { missing: "Not set" })}
            </td>
            <td className={`${TD} ${NUM}`}>{active === 0 ? "None" : active}</td>
            <td className={TD}>
              {row.owner?.name ?? (row.owner_id ? "Owner hidden" : "Not set")}
            </td>
            <td className={TD}>
              <CampaignBadge campaign={row} />
            </td>
          </tr>
        );
      })}
    </TableFrame>
  );
}

export function EntryDue({
  entry,
  today,
}: {
  entry: Pick<Entry, "status" | "due_on" | "received_on">;
  today: string;
}) {
  if (!entry.due_on) return <>Not set</>;
  const cameLate =
    contentIsIn(entry.status) &&
    entry.received_on !== null &&
    entry.received_on > entry.due_on;
  const late = entry.status === "content_due" && entry.due_on < today;
  return (
    <span
      className={
        late || cameLate ? "text-status-critical font-medium" : undefined
      }
    >
      {formatDate(entry.due_on)}
      {cameLate ? ", came late" : late ? ", late" : ""}
    </span>
  );
}

/** The creators of one campaign: pipeline, days, fee and rights. */
export function EntryTable({
  campaign,
  rows,
  today,
}: {
  campaign: Parameters<typeof CampaignBadge>[0]["campaign"];
  rows: Entry[];
  today: string;
}) {
  return (
    <TableFrame
      caption="Creators in this campaign"
      head={[
        "Creator",
        "Status",
        "Deliverables",
        "Content due",
        "#Fee",
        "Usage rights",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => {
        const name = row.creator?.name ?? "Creator hidden";
        return (
          <tr
            key={row.id}
            data-entry={row.id}
            data-remark-anchor={brandAnchor(
              campaign.brand_id,
              `campaign_creator:${row.id}`,
            )}
            className={ROW}
          >
            <td className={TD}>
              <Link
                href={`${BASE}/campaigns/${campaign.id}/creators/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {name}
              </Link>
              {row.creator ? (
                <span className="text-muted-foreground block text-xs">
                  {row.creator.handle} ·{" "}
                  {enumLabel("social_platform", row.creator.platform)}
                </span>
              ) : null}
            </td>
            <td className={TD}>
              <StatusChip enumName="creator_status" value={row.status} />
            </td>
            <td className={TD}>{row.deliverables ?? "Not written yet"}</td>
            <td className={`${TD} whitespace-nowrap`}>
              <EntryDue entry={row} today={today} />
            </td>
            <td className={`${TD} ${NUM}`}>
              {formatRupees(row.fee, { missing: "Not agreed" })}
            </td>
            <td className={TD}>
              {needsRights(row.status) ? (
                <RightsText until={row.usage_rights_until} today={today} />
              ) : (
                "Not contracted"
              )}
            </td>
            <td className={TD}>
              <CampaignBadge campaign={campaign} entry={{ id: row.id, name }} />
            </td>
          </tr>
        );
      })}
    </TableFrame>
  );
}

/** Usage rights across campaigns, or one creator's campaigns: who, where, until when, on what paper. */
export function RightsTable({
  rows,
  today,
  caption,
  showCreator = true,
}: {
  rows: EntryOfCampaign[];
  today: string;
  caption: string;
  showCreator?: boolean;
}) {
  return (
    <TableFrame
      caption={caption}
      head={[
        ...(showCreator ? ["Creator"] : []),
        "Campaign",
        "Brand",
        "Status",
        "Usage rights",
        "Agreement",
        "[Remarks]",
      ]}
    >
      {rows.map((row) => {
        const name = row.creator?.name ?? "Creator hidden";
        const campaign = row.campaign;
        const campaignName = campaign?.name ?? "Campaign hidden";
        const open = (text: string) => (
          <Link
            href={`${BASE}/campaigns/${row.campaign_id}/creators/${row.id}`}
            className={`font-medium ${LINK}`}
          >
            {text}
          </Link>
        );
        return (
          <tr key={row.id} data-entry={row.id} className={ROW}>
            {showCreator ? <td className={TD}>{open(name)}</td> : null}
            <td className={TD}>
              {showCreator ? campaignName : open(campaignName)}
            </td>
            <td className={TD}>
              {campaign
                ? brandText(campaign.brand_id, campaign.brand?.name ?? null)
                : "Brand hidden"}
            </td>
            <td className={TD}>
              <StatusChip enumName="creator_status" value={row.status} />
            </td>
            <td className={TD}>
              {needsRights(row.status) ? (
                <RightsText until={row.usage_rights_until} today={today} />
              ) : (
                "Not contracted"
              )}
            </td>
            <td className={TD}>
              <OutLink url={row.rights_doc_url} missing="Not linked">
                Open the agreement
              </OutLink>
            </td>
            <td className={TD}>
              {campaign ? (
                <CampaignBadge
                  campaign={campaign}
                  entry={{ id: row.id, name }}
                />
              ) : null}
            </td>
          </tr>
        );
      })}
    </TableFrame>
  );
}
