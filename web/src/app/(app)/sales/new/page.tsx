import type { Metadata } from "next";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { requireMe } from "@/lib/auth/require-me";
import { dealFields } from "../_components/fields";
import { RecordForm } from "../_components/RecordForm";
import { salesAccess } from "../_lib/access";
import { loadLeadOptions } from "../_lib/data";
import { createDeal } from "../actions";

export const metadata: Metadata = {
  title: "New lead · Sales pipeline · Kiganto OS",
};

/** A lead added by hand (docs/02 F2). Leads from the website and Meta come through the edge function lead-intake. */
export default async function NewLeadPage() {
  const me = await requireMe();
  const access = salesAccess(me.role);
  const options = access.edit ? await loadLeadOptions() : null;
  return (
    <Page>
      <PageHead
        title="New lead"
        lede="A lead you add by hand. Leads from the website and from Meta come in by themselves."
      />
      {!access.edit ? (
        <NoAccess>
          Your role reads the pipeline and does not add leads.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <Card>
          <RecordForm
            title="New lead"
            fields={dealFields(access, options.services, options.people)}
            initial={{ qualification: "unqualified" }}
            adds
            action={createDeal}
            submitLabel="Add lead"
          />
        </Card>
      )}
    </Page>
  );
}
