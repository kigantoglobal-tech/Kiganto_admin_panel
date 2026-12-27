import { CalendarDays, ChevronLeft, ChevronRight, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { keyId } from "@/components/threads/model";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { formatDate, formatDateTime, MISSING_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { DailyUpdateForm } from "./_components/DailyUpdateForm";
import { TeamBoard, updateLabel } from "./_components/TeamBoard";
import { UpdateView } from "./_components/UpdateView";
import { pickView, updatesViews, type UpdatesView } from "./_lib/access";
import { cellText, groupBoard, STATUS_WORDS, summarise } from "./_lib/board";
import {
  hasReports,
  loadBoard,
  loadDepartments,
  loadDeptFields,
  loadMyUpdate,
  loadUpdate,
  updateRequired,
} from "./_lib/data";
import {
  addDays,
  dayRange,
  istToday,
  pickBoardStart,
  pickWorkDate,
} from "./_lib/dates";

export const metadata: Metadata = { title: "Daily updates · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const VIEW_LABELS: Readonly<Record<UpdatesView, string>> = {
  mine: "My update",
  team: "Team",
  status: "Submitted or missing",
};

const TAB =
  "h-8 rounded-full border px-3 text-sm leading-8 focus-visible:ring-3 focus-visible:ring-ring/50 outline-none";

/**
 * /updates (docs/09 §4, docs/02 F10): my daily update, the team view
 * (submitted, late or missing per person per working day) and HR's
 * status-only view. Every row comes from the database as the person (RLS);
 * working days, holidays and the cut-off are decided in SQL (G-09), and a
 * missing update reads "Update not submitted" (G-10).
 */
export default async function UpdatesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const [reports, required] = await Promise.all([
    hasReports(me.person.id),
    updateRequired(me.person.id),
  ]);
  const views = updatesViews(me.role, reports);
  const asked = one(params.update);
  const updateId = isUuid(asked) ? asked : null;
  // An update's link (Go to, ?update=) opens on the team view for its readers.
  const view = pickView(
    one(params.view) ??
      (updateId && views.includes("team") ? "team" : undefined),
    views,
    !required,
  );
  if (view === null) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Daily updates</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Daily updates are for the people who deliver the work. The Portal
          Admin looks after integrations, imports and access instead.
        </NoAccess>
      </div>
    );
  }

  const today = istToday();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-2">
        <h1 className="text-2xl font-semibold">Daily updates</h1>
        <p className="text-muted-foreground max-w-2xl text-sm">
          A few minutes at the end of each working day. Your update goes to your
          Team Lead and your managers. A missing update shows as missing, never
          as no work.
        </p>
        <PageRemarksBar pageKey="updates" />
        {me.role !== "hr" ? (
          <p className="text-muted-foreground text-xs" data-steer="updates">
            Page remarks are read by everyone who opens Updates. To talk about
            one person&apos;s update, use the remark button on that update.
          </p>
        ) : null}
      </div>

      {views.length > 1 ? (
        <nav aria-label="Update views" className="flex flex-wrap gap-2">
          {views.map((item) => (
            <Link
              key={item}
              href={`/updates?view=${item}`}
              aria-current={item === view ? "page" : undefined}
              className={cn(
                TAB,
                item === view
                  ? "bg-selected text-link border-transparent font-medium"
                  : "hover:bg-muted",
              )}
            >
              {VIEW_LABELS[item]}
            </Link>
          ))}
        </nav>
      ) : null}

      {updateId && view !== "status" ? (
        <UpdateDetailPanel id={updateId} />
      ) : null}

      {view === "mine" ? (
        <MineView
          me={{
            id: me.person.id,
            departmentId: me.department?.id ?? null,
            name: me.person.display_name || me.person.full_name,
          }}
          required={required}
          workDate={pickWorkDate(one(params.date), today)}
          today={today}
        />
      ) : (
        <TeamView
          meId={me.person.id}
          statusOnly={view === "status"}
          from={pickBoardStart(one(params.from), today)}
          today={today}
          department={
            isUuid(one(params.dept)) ? (one(params.dept) ?? null) : null
          }
        />
      )}
    </div>
  );
}

async function UpdateDetailPanel({ id }: { id: string }) {
  await requireMe();
  const loaded = await loadUpdate(id);
  if (!loaded.ok) {
    return (
      <ErrorState description="This update could not be loaded. Try again in a moment." />
    );
  }
  if (!loaded.value) {
    return (
      <NoAccess title="This update is not available">
        It does not exist, or it belongs to someone outside your line. Updates
        are read by their author, their managers, the Founder and the Business
        Head.
      </NoAccess>
    );
  }
  return (
    <UpdateView
      update={loaded.value}
      goTo={`/updates?update=${loaded.value.id}`}
    />
  );
}

async function MineView({
  me,
  required,
  workDate,
  today,
}: {
  me: { id: string; departmentId: string | null; name: string };
  required: boolean;
  workDate: string;
  today: string;
}) {
  await requireMe();
  const from = addDays(today, -6);
  const [mine, deptFields, board] = await Promise.all([
    loadMyUpdate(workDate),
    loadDeptFields(me.departmentId),
    loadBoard(from, today),
  ]);
  if (!mine.ok) {
    return (
      <ErrorState description="Your update could not be loaded. Nothing was lost. Try again in a moment." />
    );
  }
  const { update, version, lines, choices } = mine.value;
  const myDays = groupBoard((board ?? []).filter((r) => r.person_id === me.id))
    .people[0];
  const thisDay = myDays?.cells.find((c) => c.day === workDate);
  const statusLine = update?.submitted_at
    ? `${update.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(update.submitted_at)}.`
    : thisDay?.status === "due"
      ? "Not submitted yet. It is due today."
      : thisDay && thisDay.status !== "missing"
        ? `${cellText(thisDay).main}. Not submitted.`
        : `${MISSING_LABEL.update}.`;

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
      <section aria-labelledby="mine-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="mine-heading" className="text-lg font-semibold">
              {workDate === today ? "Today" : formatDate(workDate)}
            </h2>
            <p
              className="text-muted-foreground text-sm"
              data-my-status={
                update?.submitted_at
                  ? update.is_late
                    ? "late"
                    : "submitted"
                  : "not_submitted"
              }
            >
              {statusLine}
            </p>
            {!required ? (
              <p className="text-muted-foreground text-sm">
                You do not need to submit daily updates. You can still write
                one.
              </p>
            ) : null}
          </div>
          <form method="get" action="/updates" className="flex items-end gap-2">
            <input type="hidden" name="view" value="mine" />
            <label className="flex flex-col gap-1 text-sm font-medium">
              Day
              <input
                type="date"
                name="date"
                defaultValue={workDate}
                max={today}
                min={addDays(today, -60)}
                className="bg-background h-8 rounded-lg border px-2 text-sm"
              />
            </label>
            <button
              type="submit"
              className={buttonVariants({ variant: "outline" })}
            >
              <CalendarDays aria-hidden="true" />
              Open day
            </button>
          </form>
        </div>
        {update ? (
          <div
            className="group/badge flex items-center gap-2"
            data-remark-anchor={keyId({
              recordType: "daily_update",
              recordId: update.id,
              pageKey: null,
              anchor: null,
            })}
          >
            <span className="text-muted-foreground text-sm">
              Remarks on this update
            </span>
            <ThreadBadge
              recordType="daily_update"
              recordId={update.id}
              label={updateLabel(me.name, workDate)}
              startPageKey="updates"
              goTo={`/updates?view=mine&date=${workDate}`}
              place="Daily update · Updates"
              className="opacity-100"
            />
          </div>
        ) : null}
        <DailyUpdateForm
          key={workDate}
          workDate={workDate}
          submitted={Boolean(update?.submitted_at)}
          deptFields={deptFields}
          choices={choices}
          initial={{
            version,
            lines,
            completed: update?.completed ?? "",
            in_progress: update?.in_progress ?? "",
            pending: update?.pending ?? "",
            blocker: update?.blocker ?? "",
            no_blocker: update?.no_blocker ?? false,
            next_step: update?.next_step ?? "",
            dept: Object.fromEntries(
              Object.entries(update?.dept_fields ?? {}).map(([k, v]) => [
                k,
                v === null || v === undefined ? "" : String(v),
              ]),
            ),
          }}
        />
      </section>

      <aside aria-labelledby="my-days-heading" className="flex flex-col gap-2">
        <h2 id="my-days-heading" className="text-base font-semibold">
          Your last 7 days
        </h2>
        {board === null ? (
          <p className="text-muted-foreground text-sm" role="alert">
            Your recent days could not be loaded.
          </p>
        ) : !myDays ? (
          <p className="text-muted-foreground text-sm">
            Nothing is due from you in these days.
          </p>
        ) : (
          <ul className="bg-card divide-y rounded-xl border" data-my-days="">
            {[...myDays.cells].reverse().map((cell) => {
              const { main, detail } = cellText(cell);
              return (
                <li
                  key={cell.day}
                  data-day={cell.day}
                  data-status={cell.status}
                >
                  <Link
                    href={`/updates?view=mine&date=${cell.day}`}
                    aria-current={cell.day === workDate ? "date" : undefined}
                    className="hover:bg-muted flex items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span>{formatDate(cell.day)}</span>
                    <span className="text-muted-foreground text-right text-xs">
                      {main}
                      {detail ? `, ${detail}` : ""}
                    </span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </aside>
    </div>
  );
}

async function TeamView({
  meId,
  statusOnly,
  from,
  today,
  department,
}: {
  meId: string;
  statusOnly: boolean;
  from: string;
  today: string;
  department: string | null;
}) {
  await requireMe();
  const to = addDays(from, 6) > today ? today : addDays(from, 6);
  const [rows, departments] = await Promise.all([
    loadBoard(from, to, department),
    loadDepartments(),
  ]);
  const view = statusOnly ? "status" : "team";
  const base = (params: Record<string, string>) => {
    const query = new URLSearchParams({ view, ...params });
    if (department && !("dept" in params)) query.set("dept", department);
    return `/updates?${query.toString()}`;
  };
  const prev = addDays(from, -7);
  const next = addDays(from, 7) > today ? null : addDays(from, 7);
  const { people } = groupBoard(
    (rows ?? []).filter((r) => r.person_id !== meId),
  );
  const days = dayRange(from, to);
  const caption = `${statusOnly ? "Submitted or missing" : "Team updates"}, ${formatDate(from)} to ${formatDate(to)}`;

  return (
    <section aria-labelledby="team-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="team-heading" className="text-lg font-semibold">
            {statusOnly ? "Submitted or missing" : "Team updates"}
          </h2>
          <p className="text-muted-foreground text-sm">
            {formatDate(from)} to {formatDate(to)}.{" "}
            {statusOnly
              ? "You see whether each update was submitted, and when. What it says stays with the person and their managers."
              : "Open a submitted update to read it and to remark on it."}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <Link
            href={base({ from: prev })}
            className={buttonVariants({ variant: "outline" })}
          >
            <ChevronLeft aria-hidden="true" />
            Earlier week
          </Link>
          {next ? (
            <Link
              href={base({ from: next })}
              className={buttonVariants({ variant: "outline" })}
            >
              Later week
              <ChevronRight aria-hidden="true" />
            </Link>
          ) : null}
          <form method="get" action="/updates" className="flex items-end gap-2">
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="from" value={from} />
            <label className="flex flex-col gap-1 text-sm font-medium">
              Department
              <select
                name="dept"
                defaultValue={department ?? ""}
                className="bg-background h-8 rounded-lg border px-2 text-sm"
              >
                <option value="">All I can see</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="submit"
              className={buttonVariants({ variant: "outline" })}
            >
              Show
            </button>
          </form>
        </div>
      </div>

      {rows === null ? (
        <ErrorState description="The team view could not be loaded. Try again in a moment." />
      ) : people.length === 0 ? (
        <EmptyState title="Nobody to show for these days" icon={Users}>
          {statusOnly
            ? "People who must submit daily updates show here."
            : "People in your line who must submit daily updates show here. Exempt people (Founder, Business Head) are not listed."}
        </EmptyState>
      ) : (
        <>
          <p className="text-sm" data-board-summary="">
            {summarise(people)}.
          </p>
          <TeamBoard
            days={days}
            people={people}
            caption={caption}
            statusOnly={statusOnly}
            hrefFor={(id) => base({ from, update: id })}
          />
          <p className="text-muted-foreground text-xs">
            {STATUS_WORDS.missing} means a working day passed its cut-off with
            nothing submitted. Holidays, weekly offs and approved leave are not
            counted.
          </p>
        </>
      )}
    </section>
  );
}
