import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { NewCampaignForm } from "../../_components/forms";
import { canFileCampaigns, loadCampaignOptions } from "../../_lib/data";

export const metadata: Metadata = { title: "New campaign · Kiganto OS" };

/** A campaign on one brand (docs/02 F13). */
export default async function NewCampaignPage() {
  await requireMe();
  const options = (await canFileCampaigns())
    ? await loadCampaignOptions()
    : undefined;
  return (
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/agency/influencers?tab=campaigns"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="New campaign"
        lede="One campaign for one brand. The creators are added on its own page."
      />
      {options === undefined ? (
        <NoAccess>
          Team Leads, the Digital Marketing Head and the people on the brand add
          campaigns. Ask one of them to add this one.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <NewCampaignForm brands={options.brands} owners={options.owners} />
        </Card>
      )}
    </Page>
  );
}
