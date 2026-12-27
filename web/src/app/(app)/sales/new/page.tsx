import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { dealFields } from "../_components/fields";
import { RecordForm } from "../_components/RecordForm";
import { salesAccess } from "../_lib/access";
import { loadLeadOptions } from "../_lib/data";
import { createDeal } from "../actions";

export const metadata: Metadata = { title: "New lead · Sales · Kiganto OS" };

/** A lead added by hand (docs/02 F2). Leads from the website and Meta come through the edge function lead-intake. */
export default async function NewLeadPage() {
  const me = await requireMe();
  const access = salesAccess(me.role);
  const options = access.edit ? await loadLeadOptions() : null;
  return (
    <div className="flex flex-col gap-5">
      <Link
        href="/sales"
        className="text-link text-sm underline-offset-4 hover:underline"
      >
        Back to sales
      </Link>
      <h1 className="text-2xl font-semibold">New lead</h1>
      {!access.edit ? (
        <NoAccess>
          Your role reads the pipeline and does not add leads.
        </NoAccess>
      ) : options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <RecordForm
          title="New lead"
          fields={dealFields(access, options.services, options.people)}
          initial={{ qualification: "unqualified" }}
          adds
          action={createDeal}
          submitLabel="Add lead"
        />
      )}
    </div>
  );
}
