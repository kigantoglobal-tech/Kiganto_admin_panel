import Link from "next/link";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { StatusChip } from "@/components/data/StatusChip";
import { Td } from "@/components/data/Table";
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
import { inCampaigns, rating } from "../_lib/rank";
import { LogOutreachButton } from "./OutreachWindow";
import {
  brandAnchor,
  CampaignBadge,
  CampaignChip,
  CreatorBadge,
  LINK,
  OutLink,
  pageAnchor,
  RightsText,
  TableFrame,
  TextChip,
} from "./parts";

const BASE = "/agency/influencers";

export function CreatorTable({
  rows,
  top,
  about,
  remarks,
}: {
  /** In their order (rank.ts). */
  rows: CreatorRow[];
  /** The best of each sector. */
  top: ReadonlySet<string>;
  /** What an outreach can be about; null: this person logs none. */
  about: Option[] | "failed" | null;
  /** The person reads the Creators page's remarks. */
  remarks: boolean;
}) {
  return (
    <TableFrame
      caption="Creators"
      head={[
        "Creator",
        "Sector",
        "#Followers",
        "#Average views",
        "#Engagement",
        "#Campaigns you see",
        "Brands",
        "#Review",
        "Outreach",
        ...(remarks ? ["[Remarks]"] : []),
      ]}
    >
      {rows.map((row) => {
        const campaigns = inCampaigns(row.campaigns);
        const brands = [
          ...new Set(
            campaigns
              .map((c) => c.campaign?.brand?.name)
              .filter((name): name is string => Boolean(name)),
          ),
        ];
        return (
          <tr
            key={row.id}
            data-creator={row.id}
            data-remark-anchor={pageAnchor(row.id)}
          >
            <Td>
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <Link
                  href={`${BASE}/creators/${row.id}`}
                  className={`font-medium wrap-anywhere ${LINK}`}
                >
                  {row.name}
                </Link>{" "}
                {row.status === "do_not_use" ? (
                  <TextChip tone="critical">Do not use</TextChip>
                ) : top.has(row.id) ? (
                  <TextChip tone="ok">Top in sector</TextChip>
                ) : rating(row) === null ? (
                  <TextChip tone="neutral">Not rated</TextChip>
                ) : null}
              </span>
              <span className="text-muted-foreground block text-xs">
                {row.handle} · {enumLabel("social_platform", row.platform)} ·{" "}
                {row.city ?? "City not recorded"}
              </span>
            </Td>
            <Td l="Sector">{row.sector?.name ?? "Not recorded"}</Td>
            <Td l="Followers" num>
              {countText(row.followers)}
            </Td>
            <Td l="Average views" num>
              {countText(row.avg_views)}
            </Td>
            <Td l="Engagement" num>
              {row.engagement_rate === null
                ? "Not recorded"
                : `${row.engagement_rate}%`}
            </Td>
            <Td l="Campaigns" num>
              {campaigns.length === 0 ? "None" : campaigns.length}
            </Td>
            <Td l="Brands">{brands.length > 0 ? brands.join(", ") : "None"}</Td>
            <Td l="Review" num className="whitespace-nowrap">
              {row.internal_score === null
                ? "Not scored"
                : `${row.internal_score} / 5`}
            </Td>
            <Td l="Outreach" className="whitespace-nowrap">
              <span className="text-muted-foreground block text-xs">
                {row.last_outreach_at
                  ? `Last contact ${formatDate(row.last_outreach_at)}`
                  : "Not contacted"}
              </span>
              {about ? (
                <LogOutreachButton
                  creatorId={row.id}
                  name={row.name}
                  about={about}
                />
              ) : null}
            </Td>
            {remarks ? (
              <Td>
                <CreatorBadge id={row.id} name={row.name} />
              </Td>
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
        <tr key={row.id} data-outreach={row.id}>
          <Td>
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
          </Td>
          <Td l="About">{aboutText(row)}</Td>
          <Td l="Contacted" className="whitespace-nowrap">
            {formatDate(row.at)}
            {row.channel
              ? `, ${enumLabel("contact_channel", row.channel).toLowerCase()}`
              : ""}
          </Td>
          <Td l="By">{row.by?.name ?? "Not recorded"}</Td>
          <Td l="Stage">
            <OutreachStageText row={row} today={today} />
          </Td>
          <Td l="Outcome">{row.outcome ?? "None yet"}</Td>
          {remarks ? (
            <Td>
              {row.creator ? (
                <CreatorBadge id={row.creator.id} name={row.creator.name} />
              ) : null}
            </Td>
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
          >
            <Td>
              <Link
                href={`${BASE}/campaigns/${row.id}`}
                className={`font-medium ${LINK}`}
              >
                {row.name}
              </Link>
            </Td>
            <Td l="Brand">
              {brandText(row.brand_id, row.brand?.name ?? null)}
            </Td>
            <Td l="Status">
              <CampaignChip status={row.status} />
            </Td>
            <Td l="Starts" className="whitespace-nowrap">
              {formatDate(row.start_on, { missing: "Not set" })}
            </Td>
            <Td l="Ends" className="whitespace-nowrap">
              {formatDate(row.end_on, { missing: "Not set" })}
            </Td>
            <Td l="Budget" num className="whitespace-nowrap">
              {formatRupees(row.budget, { missing: "Not set" })}
            </Td>
            <Td l="Creators" num className="whitespace-nowrap">
              {active === 0 ? "None" : active}
            </Td>
            <Td l="Owner">
              {row.owner?.name ?? (row.owner_id ? "Owner hidden" : "Not set")}
            </Td>
            <Td>
              <CampaignBadge campaign={row} />
            </Td>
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
          >
            <Td>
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
            </Td>
            <Td l="Status">
              <StatusChip enumName="creator_status" value={row.status} />
            </Td>
            <Td l="Deliverables">{row.deliverables ?? "Not written yet"}</Td>
            <Td l="Content due" className="whitespace-nowrap">
              <EntryDue entry={row} today={today} />
            </Td>
            <Td l="Fee" num className="whitespace-nowrap">
              {formatRupees(row.fee, { missing: "Not agreed" })}
            </Td>
            <Td l="Usage rights">
              {needsRights(row.status) ? (
                <RightsText until={row.usage_rights_until} today={today} />
              ) : (
                "Not contracted"
              )}
            </Td>
            <Td>
              <CampaignBadge campaign={campaign} entry={{ id: row.id, name }} />
            </Td>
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
          <tr key={row.id} data-entry={row.id}>
            {showCreator ? <Td>{open(name)}</Td> : null}
            <Td l="Campaign">
              {showCreator ? campaignName : open(campaignName)}
            </Td>
            <Td l="Brand">
              {campaign
                ? brandText(campaign.brand_id, campaign.brand?.name ?? null)
                : "Brand hidden"}
            </Td>
            <Td l="Status">
              <StatusChip enumName="creator_status" value={row.status} />
            </Td>
            <Td l="Usage rights">
              {needsRights(row.status) ? (
                <RightsText until={row.usage_rights_until} today={today} />
              ) : (
                "Not contracted"
              )}
            </Td>
            <Td l="Agreement">
              <OutLink url={row.rights_doc_url} missing="Not linked">
                Open the agreement
              </OutLink>
            </Td>
            <Td>
              {campaign ? (
                <CampaignBadge
                  campaign={campaign}
                  entry={{ id: row.id, name }}
                />
              ) : null}
            </Td>
          </tr>
        );
      })}
    </TableFrame>
  );
}
