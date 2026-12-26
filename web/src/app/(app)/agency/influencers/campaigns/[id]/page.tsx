import type { Metadata } from "next";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { brandText } from "@/app/(app)/tasks/_lib/access";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatRupees, toRupeesString } from "@/lib/format";
import { AddCreatorForm, CampaignForm } from "../../_components/forms";
import {
  BackLink,
  brandAnchor,
  CampaignBadge,
  CampaignChip,
  Facts,
  NotAvailable,
  Section,
} from "../../_components/parts";
import { EntryTable } from "../../_components/tables";
import {
  loadCampaign,
  loadCampaignOptions,
  loadCampaignRights,
  loadCreatorChoices,
  loadEntries,
} from "../../_lib/data";
import {
  campaignIsOpen,
  feeTotal,
  influencerAccess,
  withCurrent,
} from "../../_lib/model";

export const metadata: Metadata = { title: "Campaign · Kiganto OS" };

/** "₹40,000 for 2 creators, 1 without a fee yet": a missing fee is never counted as zero (G-10). */
function feesText(entries: Parameters<typeof feeTotal>[0]): string {
  const { total, without, counted } = feeTotal(entries);
  const people = (n: number) => (n === 1 ? "1 creator" : `${n} creators`);
  if (counted === 0 && without === 0) return "No creators yet";
  if (counted === 0) return `Not agreed for ${people(without)} yet`;
  return `${formatRupees(total)} for ${people(counted)}${without > 0 ? `, ${without} without a fee yet` : ""}`;
}

/** One campaign on one brand: its details and the creators in it (docs/02 F13). */
export default async function CampaignPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!influencerAccess(me.role) || !UUID.test(id))
    return <NotAvailable what="campaign" />;
  const campaign = await loadCampaign(id);
  if (campaign === "error")
    return (
      <ErrorState description="The campaign could not be loaded. Try again in a moment." />
    );
  if (!campaign) return <NotAvailable what="campaign" />;
  const [entries, rights] = await Promise.all([
    loadEntries(id),
    loadCampaignRights(id),
  ]);
  const open = campaignIsOpen(campaign.status);
  const [options, creators] = await Promise.all([
    rights.write ? loadCampaignOptions() : null,
    rights.write && open && entries
      ? loadCreatorChoices(entries.map((e) => e.creator_id))
      : null,
  ]);
  const today = istToday();

  return (
    <div
      className="flex flex-col gap-8"
      data-remark-anchor={brandAnchor(
        campaign.brand_id,
        `influencer_campaign:${id}`,
      )}
    >
      <div className="flex flex-col gap-4">
        <div>
          <BackLink href="/agency/influencers?tab=campaigns">
            Back to campaigns
          </BackLink>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold">{campaign.name}</h1>
            <CampaignChip status={campaign.status} />
            <CampaignBadge campaign={campaign} />
          </div>
        </div>
        <Facts
          rows={[
            [
              "Brand",
              brandText(campaign.brand_id, campaign.brand?.name ?? null),
            ],
            ["Objective", campaign.objective ?? "Not written yet"],
            ["Budget", formatRupees(campaign.budget, { missing: "Not set" })],
            [
              "Fees agreed",
              entries ? feesText(entries) : "Could not be loaded",
            ],
            ["Starts", formatDate(campaign.start_on, { missing: "Not set" })],
            ["Ends", formatDate(campaign.end_on, { missing: "Not set" })],
            [
              "Owner",
              campaign.owner?.name ??
                (campaign.owner_id ? "Owner hidden" : "No owner yet"),
            ],
          ]}
        />
      </div>

      <Section id="campaign-creators" title="Creators">
        {entries === null ? (
          <ErrorState description="The creators could not be loaded. Try again in a moment." />
        ) : entries.length === 0 ? (
          <EmptyState title="No creators in this campaign yet" headingLevel={3}>
            {rights.write
              ? "Add a creator below. Each one starts on the shortlist."
              : "The Influencer team adds them here."}
          </EmptyState>
        ) : (
          <EntryTable campaign={campaign} rows={entries} today={today} />
        )}
        {rights.write && open && creators ? (
          creators.length > 0 ? (
            <>
              <h3 className="text-base font-semibold">Add a creator</h3>
              <AddCreatorForm
                key={entries?.length}
                campaignId={id}
                creators={creators}
              />
            </>
          ) : (
            <p className="text-muted-foreground text-sm">
              There is no other creator you can add. The Influencer department
              adds creators to the database.
            </p>
          )
        ) : null}
        {rights.write && open && entries && creators === null ? (
          <p role="alert" className="text-sm">
            The creators to choose from could not be loaded. Reload the page to
            try again.
          </p>
        ) : null}
        {rights.write && !open ? (
          <p className="text-muted-foreground text-sm">
            This campaign is over. Set it back to planning or live to add
            creators.
          </p>
        ) : null}
      </Section>

      {rights.write ? (
        <Section id="campaign-details" title="Change the campaign">
          {options ? (
            <CampaignForm
              id={id}
              owners={withCurrent(
                options.owners,
                campaign.owner && {
                  id: campaign.owner.id,
                  label: campaign.owner.name,
                },
              )}
              start={{
                name: campaign.name,
                objective: campaign.objective ?? "",
                budget:
                  campaign.budget === null
                    ? ""
                    : toRupeesString(campaign.budget),
                start_on: campaign.start_on ?? "",
                end_on: campaign.end_on ?? "",
                owner_id: campaign.owner_id ?? "",
                status: campaign.status ?? "planning",
              }}
            />
          ) : (
            <ErrorState description="The form could not be loaded. Try again in a moment." />
          )}
        </Section>
      ) : null}
    </div>
  );
}
