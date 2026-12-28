import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { one, type SearchParams } from "@/app/(app)/decisions/_lib/registers";
import { FilterLink } from "@/app/(app)/tasks/_components/BlockerHandoffNav";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import {
  addDays,
  isIsoDay,
  istToday,
  mondayOf,
} from "@/app/(app)/updates/_lib/dates";
import { ErrorState } from "@/components/data/ErrorState";
import { Page, PageHead } from "@/components/data/Page";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { isTop } from "@/lib/top";
import { GoogleNotice, WeekAgenda } from "./_components/WeekAgenda";
import { loadBusy } from "./_lib/clashes";
import {
  type CalendarView,
  loadCalendarStatus,
  loadTeamAway,
  loadWeek,
  MEETING_LIMIT,
  VIEW_LABEL,
  viewsFor,
} from "./_lib/data";

export const metadata: Metadata = { title: "Calendar · Kiganto OS" };

function href(
  view: CalendarView,
  start: CalendarView,
  week: string,
  thisWeek: string,
) {
  const params = new URLSearchParams();
  if (view !== start) params.set("view", view);
  if (week !== thisWeek) params.set("week", week);
  const q = params.toString();
  return q ? `/calendar?${q}` : "/calendar";
}

/** Whose meetings somebody finds here, as can_see_meeting_row has it. */
function whoseMeetings(role: AppRole, team: boolean): string {
  if (isTop(role)) return "You see every meeting.";
  return role === "sales_head"
    ? "You see every client call, and the meetings of you and your team."
    : `You see the meetings you are invited to${team ? ", and those of the people who report to you" : ""}.`;
}

/** /calendar (docs/02 F16, docs/09 §4): one week of meetings, in India time. RLS decides every row. */
export default async function CalendarPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const views = viewsFor(me);
  // The Founder and the Business Head start on every meeting (P:1483), everybody else on their own.
  const start = isTop(me.role) ? "team" : "mine";
  const view = views.find((v) => v === one(params.view)) ?? start;
  const today = istToday();
  const thisWeek = mondayOf(today);
  const asked = one(params.week);
  const week = isIsoDay(asked) ? mondayOf(asked) : thisWeek;
  // public.team_away reaches back to this Monday, about a month.
  const tooOld = week < mondayOf(addDays(today, -31));
  const [rows, status, away] = await Promise.all([
    loadWeek(view, week),
    loadCalendarStatus(),
    tooOld ? [] : loadTeamAway(week),
  ]);
  const [alerts, busy] = await Promise.all([
    loadAlertBadges(
      "meeting",
      (rows ?? []).map((r) => r.id),
    ),
    loadBusy(week, today, rows ?? []),
  ]);
  const day = (value: string) => formatDate(`${value}T12:00:00+05:30`);

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="calendar" />}
        title="Calendar"
        lede={
          <>
            One company calendar: client calls, shoots, reviews and interviews.{" "}
            {whoseMeetings(me.role, views.includes("team"))} Two meetings booked
            over the same person raise a clash alert.
          </>
        }
        actions={
          <Link href="/calendar/new" className={buttonVariants()}>
            <Plus aria-hidden="true" />
            New meeting
          </Link>
        }
      >
        <GoogleNotice status={status} line />
      </PageHead>
      <div className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Week" className="flex flex-wrap items-center gap-2">
            <Link
              href={href(view, start, addDays(week, -7), thisWeek)}
              aria-label="Previous week"
              className={buttonVariants({ variant: "outline", size: "icon" })}
            >
              <ChevronLeft aria-hidden="true" />
            </Link>
            <Link
              href={href(view, start, addDays(week, 7), thisWeek)}
              aria-label="Next week"
              className={buttonVariants({ variant: "outline", size: "icon" })}
            >
              <ChevronRight aria-hidden="true" />
            </Link>
            <span className="text-sm font-medium">
              {day(week)} to {day(addDays(week, 6))}
            </span>
            {week !== thisWeek ? (
              <Link
                href={href(view, start, thisWeek, thisWeek)}
                className="text-link text-sm underline-offset-4 hover:underline"
              >
                This week
              </Link>
            ) : null}
          </nav>
          {views.length > 1 ? (
            <nav aria-label="Which meetings" className="flex flex-wrap gap-1">
              {views.map((v) => (
                <FilterLink
                  key={v}
                  href={href(v, start, week, thisWeek)}
                  active={v === view}
                >
                  {v === "team" && isTop(me.role)
                    ? "Every meeting"
                    : VIEW_LABEL[v]}
                </FilterLink>
              ))}
            </nav>
          ) : null}
        </div>
        {rows === null ? (
          <ErrorState description="The meetings could not be loaded. Try again in a moment." />
        ) : (
          <>
            {rows.length >= MEETING_LIMIT ? (
              <p role="status" className="text-muted-foreground text-sm">
                Not every meeting of this week fits here: only the first{" "}
                {MEETING_LIMIT} are shown.
              </p>
            ) : null}
            {tooOld ? (
              <p role="status" className="text-muted-foreground text-sm">
                Who was away is shown for about the last month only.
              </p>
            ) : null}
            {away === null ? (
              <p role="status" className="text-muted-foreground text-sm">
                Who is away this week could not be loaded.
              </p>
            ) : null}
            {busy === null ? (
              <p role="status" className="text-muted-foreground text-sm">
                Whether these meetings clash with others could not be checked.
              </p>
            ) : null}
            <WeekAgenda
              week={week}
              today={today}
              rows={rows}
              alerts={alerts}
              status={status}
              away={away ?? []}
              busy={busy ?? []}
            />
          </>
        )}
      </div>
    </Page>
  );
}
