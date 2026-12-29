import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { NoAccess } from "@/components/data/NoAccess";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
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
    <Page>
      <PageHead
        above={
          <CancelLink
            href={BASE}
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="Add website"
        lede="A brand's website and its Google properties. Its numbers are read every night from then on."
      />
      {options === undefined ? (
        <NoAccess>
          Team Leads and the Digital Marketing Head add websites. Ask one of
          them to add this one.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <NewSiteForm brands={options.brands} owners={options.owners} />
        </Card>
      )}
    </Page>
  );
}
