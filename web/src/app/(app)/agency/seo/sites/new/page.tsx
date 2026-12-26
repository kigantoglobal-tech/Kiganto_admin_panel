import type { Metadata } from "next";
import { NoAccess } from "@/components/data/NoAccess";
import { ErrorState } from "@/components/data/ErrorState";
import { requireMe } from "@/lib/auth/require-me";
import { BackLink } from "../../../influencers/_components/parts";
import { loadCampaignOptions as loadBrandsAndOwners } from "../../../influencers/_lib/data";
import { NewSiteForm } from "../../_components/forms";
import { canAddSites } from "../../_lib/data";
import { BASE } from "../../_lib/model";

export const metadata: Metadata = { title: "Add website · Kiganto OS" };

/** A brand's website and its Google properties (docs/02 F13). */
export default async function NewSitePage() {
  await requireMe();
  const options = (await canAddSites())
    ? await loadBrandsAndOwners()
    : undefined;
  return (
    <div className="flex flex-col gap-5">
      <div>
        <BackLink href={BASE}>Back to SEO</BackLink>
        <h1 className="mt-1 text-2xl font-semibold">Add website</h1>
      </div>
      {options === undefined ? (
        <NoAccess>
          Team Leads and the Digital Marketing Head add websites. Ask one of
          them to add this one.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewSiteForm brands={options.brands} owners={options.owners} />
      )}
    </div>
  );
}
