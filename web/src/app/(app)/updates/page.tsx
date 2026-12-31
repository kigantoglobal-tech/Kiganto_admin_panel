import { CalendarDays, ChevronLeft, ChevronRight, Users } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { loadTaskList } from "@/app/(app)/tasks/_lib/data";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { Section } from "@/components/data/Section";
import { PageBar } from "@/components/layout/PageBar";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { formatDate, formatDateTime, MISSING_LABEL } from "@/lib/format";
import { MyDays, OpenTasks, TeamFreshness } from "./_components/Beside";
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
  loadTimes,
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

export const metadata: Metadata = { title: "Daily update · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const VIEW_LABELS: Readonly<Record<UpdatesView, string>> = {
  mine: "My update",
  team: "Team",
  status: "Submitted or missing",
};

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
  const today = istToday();
  // Only "My update" shows it; the view is not known yet, so it is left out where the address says another one.
  const early =
    ["team", "status"].includes(one(params.view) ?? "") || one(params.update)
      ? null
      : loadMyUpdate(today);
  const [reports, required, times] = await Promise.all([
    hasReports(me.person.id),
    updateRequired(me.person.id),
    loadTimes(),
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
      <Page>
        <PageHead
          title="Daily update"
          lede="What was done, what is next and what is in the way, once each working day."
        />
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
      </Page>
    );
  }

  const mineToday =
    view === "mine" ? await (early ?? loadMyUpdate(today)) : null;
  const sentToday =
    mineToday?.ok === true && Boolean(mineToday.value.update?.submitted_at);

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="updates" />}
        title="Daily update"
        lede={
          <>
            A few minutes, once each working day, linked to your tasks and
            clients. It goes to your Team Lead and your managers, up to the
            Business Head and the Founder.
            {required && times
              ? ` The reminder comes at ${times.reminder}; the update is due by ${times.due}.`
              : ""}
            {sentToday ? (
              <>
                {" "}
                <strong
                  data-sent-today=""
                  className="text-status-ok font-semibold"
                >
                  Submitted today.
                </strong>
              </>
            ) : null}
          </>
        }
      >
        {me.role !== "hr" ? (
          <p className="text-muted-foreground text-[13px]" data-steer="updates">
            Remarks on this page are read by everyone who opens it. To talk
            about one person&apos;s update, use the remark button on that
            update.
          </p>
        ) : null}
        {views.length > 1 ? (
          <nav aria-label="Update views" className="mt-1 flex flex-wrap gap-1">
            {views.map((item) => (
              <Link
                key={item}
                href={`/updates?view=${item}`}
                aria-current={item === view ? "page" : undefined}
                className={pillClass(item === view)}
              >
                {VIEW_LABELS[item]}
              </Link>
            ))}
          </nav>
        ) : null}
      </PageHead>

      {updateId && view !== "status" ? (
        <UpdateDetailPanel id={updateId} />
      ) : null}

      {mineToday ? (
        <MineView
          me={{
            id: me.person.id,
            departmentId: me.department?.id ?? null,
            name: me.person.display_name || me.person.full_name,
          }}
          required={required}
          workDate={pickWorkDate(one(params.date), today)}
          today={today}
          ofToday={mineToday}
          leads={me.role === "team_lead"}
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
    </Page>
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
  ofToday,
  leads,
}: {
  me: { id: string; departmentId: string | null; name: string };
  required: boolean;
  workDate: string;
  today: string;
  /** Today's update, which the page has read already. */
  ofToday: Awaited<ReturnType<typeof loadMyUpdate>>;
  /** A Team Lead also sees who of the team has handed in today's. */
  leads: boolean;
}) {
  await requireMe();
  const from = addDays(today, -6);
  const [mine, deptFields, board, tasks] = await Promise.all([
    workDate === today ? ofToday : loadMyUpdate(workDate),
    loadDeptFields(me.departmentId),
    loadBoard(from, today),
    loadTaskList("mine", "open"),
  ]);
  if (!mine.ok) {
    return (
      <ErrorState description="Your update could not be loaded. Nothing was lost. Try again in a moment." />
    );
  }
  const { update, version, lines, choices } = mine.value;
  const { people } = groupBoard(board ?? []);
  const myDays = people.find((person) => person.id === me.id);
  const thisDay = myDays?.cells.find((c) => c.day === workDate);
  const statusLine = update?.submitted_at
    ? `${update.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(update.submitted_at)}.`
    : thisDay?.status === "due"
      ? "Not submitted yet. It is due today."
      : thisDay && thisDay.status !== "missing"
        ? `${cellText(thisDay).main}. Not submitted.`
        : `${MISSING_LABEL.update}.`;

  return (
    <Cols
      className="gap-9 lg:gap-x-5"
      main={
        <Section
          id="mine"
          title={workDate === today ? "Today" : formatDate(workDate)}
          lede={
            <>
              <span
                data-my-status={
                  update?.submitted_at
                    ? update.is_late
                      ? "late"
                      : "submitted"
                    : "not_submitted"
                }
              >
                {statusLine}
              </span>
              {required
                ? null
                : " You do not need to submit daily updates. You can still write one."}
            </>
          }
          action={
            <form
              method="get"
              action="/updates"
              className="flex flex-wrap items-center gap-2"
            >
              <input type="hidden" name="view" value="mine" />
              <label className="flex items-center gap-2 text-[13px] font-medium">
                Day
                <input
                  type="date"
                  name="date"
                  defaultValue={workDate}
                  max={today}
                  min={addDays(today, -60)}
                  className={INPUT}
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
          }
        >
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
        </Section>
      }
      side={
        <>
          <OpenTasks tasks={tasks} />
          <MyDays person={myDays} failed={board === null} workDate={workDate} />
          {leads ? (
            <TeamFreshness
              people={
                board === null
                  ? null
                  : people.filter((person) => person.id !== me.id)
              }
              today={today}
            />
          ) : null}
        </>
      }
    />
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
    <Section
      id="team"
      card={false}
      title={statusOnly ? "Submitted or missing" : "Team updates"}
      lede={
        <>
          {formatDate(from)} to {formatDate(to)}.{" "}
          {statusOnly
            ? "You see whether each update was submitted, and when. What it says stays with the person and their managers."
            : "Open a submitted update to read it and to remark on it."}
        </>
      }
      action={
        <div className="flex flex-wrap items-center gap-2">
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
          <form
            method="get"
            action="/updates"
            className="flex max-w-full flex-wrap items-center gap-2"
          >
            <input type="hidden" name="view" value={view} />
            <input type="hidden" name="from" value={from} />
            <label className="flex max-w-full min-w-0 items-center gap-2 text-[13px] font-medium">
              Department
              <select
                name="dept"
                defaultValue={department ?? ""}
                className={`${INPUT} min-w-0`}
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
      }
    >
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
    </Section>
  );
}
