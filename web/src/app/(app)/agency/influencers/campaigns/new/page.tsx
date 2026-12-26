import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { NewCampaignForm } from "../../_components/forms";
import { BackLink } from "../../_components/parts";
import { canFileCampaigns, loadCampaignOptions } from "../../_lib/data";

export const metadata: Metadata = { title: "New campaign · Kiganto OS" };

/** A campaign on one brand (docs/02 F13). */
export default async function NewCampaignPage() {
  await requireMe();
  const options = (await canFileCampaigns())
    ? await loadCampaignOptions()
    : undefined;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <BackLink href="/agency/influencers?tab=campaigns">
          Back to campaigns
        </BackLink>
        <h1 className="mt-1 text-2xl font-semibold">New campaign</h1>
      </div>
      {options === undefined ? (
        <NoAccess>
          Team Leads, the Digital Marketing Head and the people on the brand add
          campaigns. Ask one of them to add this one.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewCampaignForm brands={options.brands} owners={options.owners} />
      )}
    </div>
  );
}
