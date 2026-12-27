import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";
import { DecisionRaiseForm } from "../_components/DecisionForms";
import { decisionsAccess, loadDeciders } from "../_lib/data";

export const metadata: Metadata = { title: "Raise decision · Kiganto OS" };

/** /decisions/new (docs/02 F22): context, options, recommendation, needed-by date, impact if delayed. */
export default async function NewDecisionPage() {
  const me = await requireMe();
  if (decisionsAccess(me.role) === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Raise decision</h1>
        <NoAccess>The decision register is for Team Leads and above.</NoAccess>
      </div>
    );
  }
  const [deciders, options] = await Promise.all([
    loadDeciders(),
    loadFormOptions(),
  ]);
  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/decisions"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to decisions
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">Raise decision</h1>
      </div>
      {deciders === null || options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : deciders.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No Founder or Business Head is set up yet, so there is nobody to
          decide. Ask the Portal Admin.
        </p>
      ) : (
        <DecisionRaiseForm deciders={deciders} brands={options.brands} />
      )}
    </div>
  );
}
