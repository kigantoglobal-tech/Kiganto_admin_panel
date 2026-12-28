import type { Metadata } from "next";
import Link from "next/link";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { ErrorState } from "@/components/data/ErrorState";
import { StatusChip } from "@/components/data/StatusChip";
import { Page, PageHead } from "@/components/data/Page";
import { Card, Section } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";
import {
  DisclosureForm,
  FeeForm,
  GoLiveForm,
  MoveForm,
  PlanForm,
  ResultsForm,
  RightsForm,
} from "../../../../_components/forms";
import {
  BackLink,
  brandAnchor,
  CampaignBadge,
  Facts,
  LINK,
  NotAvailable,
  OutLink,
  RightsText,
  RightsUnknown,
  TextChip,
} from "../../../../_components/parts";
import { EntryDue } from "../../../../_components/tables";
import {
  loadCampaign,
  loadCampaignRights,
  loadEntry,
} from "../../../../_lib/data";
import {
  campaignIsOpen,
  contentIsIn,
  countText,
  influencerAccess,
  isLive,
  movesFor,
  needsRights,
  NO_RIGHTS,
} from "../../../../_lib/model";
import {
  checkStart,
  feeStart,
  planStart,
  resultsStart,
  rightsStart,
} from "../../../../_lib/start";

export const metadata: Metadata = {
  title: "Creator in a campaign · Kiganto OS",
};

/**
 * One creator in one campaign, from the shortlist to paid (docs/02 F13): the
 * next step, deliverables, the fee, the live post with its disclosure and
 * results, and the usage rights.
 */
export default async function CampaignCreatorPage({
  params,
}: {
  params: Promise<{ id: string; entry: string }>;
}) {
  const me = await requireMe();
  const { id, entry: entryId } = await params;
  if (!influencerAccess(me.role) || !UUID.test(id) || !UUID.test(entryId))
    return <NotAvailable what="campaign" />;
  const [campaign, entry] = await Promise.all([
    loadCampaign(id),
    loadEntry(id, entryId),
  ]);
  if (campaign === "error" || entry === "error")
    return (
      <ErrorState description="This creator could not be loaded. Try again in a moment." />
    );
  if (!campaign || !entry) return <NotAvailable what="campaign" />;
  const known = await loadCampaignRights(id);
  const rights = known ?? NO_RIGHTS;
  const today = istToday();
  const name = entry.creator?.name ?? "Creator hidden";
  const contentIn = contentIsIn(entry.status);
  const live = isLive(entry.status);
  const { moves, needs } = movesFor(
    {
      ...entry,
      open: campaignIsOpen(campaign.status),
      blocked: entry.creator?.status === "do_not_use",
    },
    rights,
  );

  return (
    <Page
      data-entry={entry.id}
      data-remark-anchor={brandAnchor(
        campaign.brand_id,
        `campaign_creator:${entry.id}`,
      )}
    >
      <PageHead
        above={
          <BackLink href={`/agency/influencers/campaigns/${id}`}>
            Back to the campaign
          </BackLink>
        }
        title={name}
        lede={`In ${campaign.name}, for ${brandText(campaign.brand_id, campaign.brand?.name ?? null)}.`}
      >
        <div className="flex flex-wrap items-center gap-2">
          <StatusChip enumName="creator_status" value={entry.status} />
          {entry.creator?.status === "do_not_use" ? (
            <TextChip tone="critical">Do not use</TextChip>
          ) : null}
          <CampaignBadge campaign={campaign} entry={{ id: entry.id, name }} />
        </div>
      </PageHead>
      {known ? null : <RightsUnknown />}
      <Card>
        <Facts
          rows={[
            ["Campaign", campaign.name],
            [
              "Brand",
              brandText(campaign.brand_id, campaign.brand?.name ?? null),
            ],
            [
              "Creator",
              entry.creator ? (
                <Link
                  key="creator"
                  href={`/agency/influencers/creators/${entry.creator_id}`}
                  className={LINK}
                >
                  {entry.creator.handle},{" "}
                  {enumLabel("social_platform", entry.creator.platform)}
                </Link>
              ) : (
                "Hidden from you"
              ),
            ],
            ["Deliverables", entry.deliverables ?? "Not written yet"],
            ["Content due", <EntryDue key="due" entry={entry} today={today} />],
            [
              "Received",
              formatDate(entry.received_on, { missing: "Not received" }),
            ],
            ["Fee", formatRupees(entry.fee, { missing: "Not agreed" })],
            [
              "Content check",
              entry.approved ? "Approved against the brief" : "Not approved",
            ],
            [
              "Live post",
              <OutLink key="live" url={entry.live_url} missing="Not live">
                Open the post
              </OutLink>,
            ],
            [
              "Ad disclosure",
              entry.disclosure_ok === null
                ? live
                  ? "Not checked"
                  : "Checked once the post is live"
                : entry.disclosure_ok
                  ? "Present"
                  : "Missing on the post",
            ],
            [
              "Usage rights",
              needsRights(entry.status) || entry.usage_rights_until ? (
                <RightsText
                  key="rights"
                  wrap
                  until={entry.usage_rights_until}
                  today={today}
                />
              ) : (
                "Not contracted"
              ),
            ],
            [
              "Agreement",
              <OutLink
                key="agreement"
                url={entry.rights_doc_url}
                missing="Not linked"
              >
                Open the agreement
              </OutLink>,
            ],
            ...(live
              ? ([
                  ["Reach", countText(entry.reach)],
                  ["Engagements", countText(entry.engagements)],
                  ["Clicks", countText(entry.clicks)],
                  ["Leads or sales", countText(entry.leads)],
                ] as [string, string][])
              : []),
          ]}
        />
      </Card>

      {rights.write || moves.length > 0 || needs.length > 0 ? (
        <Section
          id="entry-step"
          title={rights.write ? "Next step" : "The client's answer"}
        >
          {moves.length > 0 ? (
            <MoveForm
              id={entry.id}
              from={entry.status}
              deliverables={entry.deliverables ?? ""}
              moves={moves}
            />
          ) : null}
          {needs.length > 0 ? (
            <ul
              aria-label="Needed first"
              className="text-muted-foreground flex list-disc flex-col gap-1 pl-5 text-sm"
            >
              {needs.map((need) => (
                <li key={need}>{need}</li>
              ))}
            </ul>
          ) : null}
          {rights.write && entry.status === "approved" ? (
            <GoLiveForm id={entry.id} />
          ) : null}
        </Section>
      ) : null}

      {rights.write && entry.status !== "cancelled" ? (
        <Section id="entry-plan" title="Deliverables and dates">
          {live ? (
            <p className="text-muted-foreground text-sm">
              The post is live, so what they post stays as approved.
            </p>
          ) : null}
          {live && !rights.lead ? null : (
            <PlanForm
              id={entry.id}
              days={contentIn ? (rights.lead ? "both" : "none") : "due"}
              stage={
                live
                  ? "live"
                  : entry.status === "approved"
                    ? "approved"
                    : "open"
              }
              start={planStart(entry)}
            />
          )}
          {contentIn && !rights.lead ? (
            <p className="text-muted-foreground text-sm">
              The content is in. The Team Lead corrects the due and received
              days.
            </p>
          ) : null}
        </Section>
      ) : null}

      {rights.teamLead && entry.status !== "cancelled" ? (
        <Section id="entry-fee" title="Agreed fee">
          {entry.status === "paid" ? (
            <p className="text-muted-foreground text-sm">
              The fee is paid. Choose Not paid yet to correct it.
            </p>
          ) : (
            <FeeForm id={entry.id} start={feeStart(entry)} />
          )}
        </Section>
      ) : null}

      {rights.write && live ? (
        <Section id="entry-results" title="Live post and results">
          <ResultsForm id={entry.id} start={resultsStart(entry)} />
          {rights.teamLead && entry.live_url ? (
            <DisclosureForm
              key={entry.live_url}
              id={entry.id}
              liveUrl={entry.live_url}
              start={checkStart(entry)}
            />
          ) : null}
        </Section>
      ) : null}

      {rights.write &&
      (needsRights(entry.status) || entry.status === "accepted") ? (
        <Section id="entry-rights" title="Usage rights">
          <RightsForm id={entry.id} start={rightsStart(entry)} />
        </Section>
      ) : null}
    </Page>
  );
}
