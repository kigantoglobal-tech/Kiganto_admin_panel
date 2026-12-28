import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { NewCreatorForm } from "../../_components/forms";
import { BackLink } from "../../_components/parts";
import { loadPoolRights, loadSectors } from "../../_lib/data";

export const metadata: Metadata = { title: "New creator · Kiganto OS" };

/** A creator for the database (docs/02 F13): typed in by a person, never collected from a site (G-12). */
export default async function NewCreatorPage() {
  await requireMe();
  const rights = await loadPoolRights();
  const sectors =
    rights && !rights.edit ? undefined : rights ? await loadSectors() : null;
  return (
    <Page>
      <PageHead
        above={
          <BackLink href="/agency/influencers?tab=creators">
            Back to creators
          </BackLink>
        }
        title="New creator"
        lede="What you know about the creator now. Outreach, campaigns and the review score follow on their own page."
      />
      {sectors === undefined ? (
        <NoAccess>
          The Influencer department and the Digital Marketing Head add creators.
          Ask one of them to add this one.
        </NoAccess>
      ) : sectors === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <NewCreatorForm sectors={sectors} />
        </Card>
      )}
    </Page>
  );
}
