import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";
import { DecisionRaiseForm } from "../_components/DecisionForms";
import { decisionsAccess, loadDeciders } from "../_lib/data";

export const metadata: Metadata = { title: "Raise decision · Kiganto OS" };

const LEDE =
  "Ask the Founder or the Business Head to decide. Say what it is about, by when, and what a delay costs.";

/** /decisions/new (docs/02 F22): context, options, recommendation, needed-by date, impact if delayed. */
export default async function NewDecisionPage() {
  const me = await requireMe();
  if (decisionsAccess(me.role) === "none") {
    return (
      <Page>
        <PageHead title="Raise decision" lede={LEDE} />
        <NoAccess>The decision register is for Team Leads and above.</NoAccess>
      </Page>
    );
  }
  const [deciders, options] = await Promise.all([
    loadDeciders(),
    loadFormOptions(),
  ]);
  return (
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/decisions"
            className="text-link w-fit text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="Raise decision"
        lede={LEDE}
      />
      {deciders === null || options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : deciders.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No Founder or Business Head is set up yet, so there is nobody to
          decide. Ask the Portal Admin.
        </p>
      ) : (
        <Card>
          <DecisionRaiseForm deciders={deciders} brands={options.brands} />
        </Card>
      )}
    </Page>
  );
}
