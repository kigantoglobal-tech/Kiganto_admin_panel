import { CancelLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";
import { ErrorState } from "@/components/data/ErrorState";
import { FormCard } from "@/components/data/FormCard";
import { Page, PageHead } from "@/components/data/Page";
import { requireMe } from "@/lib/auth/require-me";
import { GoogleNotice } from "../_components/WeekAgenda";
import { MeetingForm } from "../_components/MeetingForm";
import { loadCalendarStatus, loadOpportunityOptions } from "../_lib/data";
import { UUID } from "../_lib/schema";

export const metadata: Metadata = { title: "New meeting · Kiganto OS" };

/** /calendar/new (docs/02 F16). ?brand= links it to a brand. */
export default async function NewMeetingPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const brand = one(params.brand) ?? "";
  const [options, opportunities, status] = await Promise.all([
    loadFormOptions(),
    loadOpportunityOptions(),
    loadCalendarStatus(),
  ]);
  return (
    <Page>
      <PageHead
        above={
          <CancelLink
            href="/calendar"
            className="text-link self-start text-sm underline-offset-4 hover:underline"
          >
            Cancel
          </CancelLink>
        }
        title="New meeting"
        lede="Who is busy at that time is shown before anything is saved. Everyone on the meeting is told."
      >
        <GoogleNotice status={status} />
      </PageHead>
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
        <FormCard title="The meeting" headingLevel={2} className="max-w-3xl">
          <MeetingForm
            me={{
              id: me.person.id,
              label: me.person.display_name || me.person.full_name,
            }}
            people={options.people}
            brands={options.brands}
            opportunities={opportunities}
            initial={{ brand_id: UUID.test(brand) ? brand : "" }}
            googleConnected={status?.connected === true}
          />
        </FormCard>
      )}
    </Page>
  );
}
