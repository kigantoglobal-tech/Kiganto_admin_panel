import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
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
    <div className="flex flex-col gap-5">
      <div>
        <BackLink href="/agency/influencers?tab=creators">
          Back to creators
        </BackLink>
        <h1 className="mt-1 text-2xl font-semibold">New creator</h1>
      </div>
      {sectors === undefined ? (
        <NoAccess>
          The Influencer department and the Digital Marketing Head add creators.
          Ask one of them to add this one.
        </NoAccess>
      ) : sectors === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <NewCreatorForm sectors={sectors} />
      )}
    </div>
  );
}
