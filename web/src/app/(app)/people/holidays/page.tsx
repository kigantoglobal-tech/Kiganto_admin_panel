import type { Metadata } from "next";
import Link from "next/link";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { Card, TabLinks } from "../_components/PeopleParts";
import { seesLeavers } from "../_lib/model";
import { PEOPLE_TABS } from "../_lib/tabs";
import { AddHolidayForm, HolidayList } from "./_components/HolidayForms";
import { loadHolidays } from "./_lib/data";
import { holidayYears, keepsHolidays } from "./_lib/model";

export const metadata: Metadata = { title: "Holidays · Kiganto OS" };

/**
 * /people/holidays (docs/05 holidays, docs/02 F21): the company's holidays by
 * year. Everyone who is signed in reads them; HR keeps the list (RLS decides,
 * G-04). requireMe() first: whoever has left gets no page at all.
 */
export default async function HolidaysPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const asked = (await searchParams).year;
  const now = new Date();
  const today = istDateKey(now);
  const canChange = keepsHolidays(me.role);
  const holidays = await loadHolidays();
  const years = holidayYears(holidays ?? [], today);
  const year =
    typeof asked === "string" && years.includes(asked)
      ? asked
      : today.slice(0, 4);
  const rows = (holidays ?? []).filter((row) => row.day.startsWith(year));

  return (
    <Page>
      <PageHead
        title="Holidays"
        lede="The company's days off, by year. Due times and daily updates skip them."
      >
        <TabLinks
          label="People tabs"
          tabs={PEOPLE_TABS.filter(
            (tab) => tab.id !== "joiners" || seesLeavers(me.role),
          )}
          current="holidays"
        />
      </PageHead>
      <Card id="holidays-year" title={`Holidays in ${year}`}>
        {holidays === null ? (
          <ErrorState description="The holidays could not be loaded. Nothing was changed. Try again in a moment." />
        ) : (
          <>
            <nav aria-label="Year" className="flex flex-wrap gap-2">
              {years.map((y) => (
                <FilterLink
                  key={y}
                  href={`/people/holidays?year=${y}`}
                  active={y === year}
                >
                  {y}
                </FilterLink>
              ))}
            </nav>
            {rows.length === 0 ? (
              <p className="text-sm">
                No holiday is recorded for {year}. Until HR adds the list, due
                times count holidays as working days.
              </p>
            ) : null}
            <HolidayList
              key={year}
              rows={rows}
              today={today}
              now={now.getTime()}
              canChange={canChange}
            />
          </>
        )}
      </Card>
      {canChange ? (
        <Card id="holidays-add" title="Add a holiday">
          <AddHolidayForm from={`${today.slice(0, 4)}-01-01`} />
          <p className="text-sm">
            For a whole year at once, load holidays.csv in{" "}
            <Link
              href="/admin/imports"
              className="text-link underline underline-offset-4"
            >
              Imports
            </Link>
            .
          </p>
        </Card>
      ) : null}
      <Card id="holidays-meaning" title="What a holiday changes">
        <ul className="flex max-w-3xl list-disc flex-col gap-1 pl-5 text-sm">
          <li>
            It is not a working day for anyone: no daily update is asked for,
            and KPIs that count working days leave it out.
          </li>
          <li>
            Due times that are counted in working days or hours skip it: reply
            times of remarks, client issues, leads and HR requests, the time for
            a review, and the next steps of alerts.
          </li>
          <li>
            Due times that are already set do not move when the list changes.
            Change those on the task, the issue or the request itself.
          </li>
          <li>
            A holiday that has passed stays as it is. HR can take one off the
            list for 7 days after adding it, if it was added by mistake. The day
            then counts as a working day again, for daily updates and for the
            KPIs of the current period and the one before it.
          </li>
        </ul>
      </Card>
    </Page>
  );
}
