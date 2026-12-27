import type { Metadata } from "next";
import Link from "next/link";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { loadFormOptions } from "@/app/(app)/tasks/_lib/data";
import { ErrorState } from "@/components/data/ErrorState";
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
    <div className="flex flex-col gap-5">
      <div>
        <Link
          href="/calendar"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to calendar
        </Link>
        <h1 className="mt-1 text-2xl font-semibold">New meeting</h1>
      </div>
      <GoogleNotice status={status} />
      {options === null ? (
        <ErrorState description="The form could not be loaded. Try again in a moment." />
      ) : (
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
      )}
    </div>
  );
}
