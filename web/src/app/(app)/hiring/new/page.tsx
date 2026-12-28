import type { Metadata } from "next";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { Card } from "@/app/(app)/people/_components/PeopleParts";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { requireMe } from "@/lib/auth/require-me";
import { RaiseRequisitionForm } from "../_components/HiringForms";
import { NoHiring, Note } from "../_components/HiringParts";
import { loadCapacityGaps, loadDepartments } from "../_lib/data";
import { fromCapacity, raisesRequisitions } from "../_lib/model";

export const metadata: Metadata = { title: "New requisition · Kiganto OS" };

/**
 * /hiring/new (docs/02 F21 step 1). ?capacity=<department id> fills it from the
 * open capacity alerts of that department, as the reader sees them; nothing
 * about the overloaded people is in the address or the form.
 */
export default async function NewRequisitionPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  if (!raisesRequisitions(me.role)) return <NoHiring />;
  const asked = one((await searchParams).capacity);
  const [departments, gaps] = await Promise.all([
    loadDepartments(),
    asked ? loadCapacityGaps() : [],
  ]);
  const gap = gaps?.find((g) => g.department_id === asked);
  const only = departments?.length === 1 ? departments[0]?.id : undefined;
  return (
    <Page>
      <PageHead
        title="Raise a requisition"
        lede="Say who is needed and why. The Founder or the Business Head approves it, then Talent starts looking."
      />
      {gap ? (
        <Note>
          Filled in from the capacity alert. Check it before you send.
        </Note>
      ) : asked ? (
        <Note>
          There is no open capacity alert for that department now, so nothing
          was filled in.
        </Note>
      ) : null}
      {departments === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : departments.length === 0 ? (
        <Note>You do not lead a department you could hire for.</Note>
      ) : (
        <Card id="requisition-new" title="The request">
          <RaiseRequisitionForm
            departments={departments}
            start={{
              skills: null,
              urgency: gap ? "high" : "normal",
              ...(gap
                ? fromCapacity(gap)
                : { department_id: only ?? "", role_title: "", reason: null }),
            }}
          />
        </Card>
      )}
    </Page>
  );
}
