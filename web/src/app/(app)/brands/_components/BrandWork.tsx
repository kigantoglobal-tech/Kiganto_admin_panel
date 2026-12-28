import { CalendarDays, ClipboardList, Users } from "lucide-react";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { BEHIND_TEXT } from "@/components/threads/behind-text";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { enumLabel, isEnumValue } from "@/lib/enums";
import { formatDate, formatDateTime, MISSING } from "@/lib/format";
import { cn } from "@/lib/utils";
import { addDays, istToday } from "../../updates/_lib/dates";
import {
  DAY_TEXT,
  groupWork,
  hoursText,
  MAX_RANGE_DAYS,
  pickRange,
  totalText,
  type PersonWork,
} from "../_lib/work";
import {
  loadBrandTasks,
  loadBrandWork,
  TASK_LIMIT,
  type BrandMemberRow,
  type BrandTaskEvent,
  type BrandTaskRow,
} from "../_lib/work-data";

/**
 * "Work on this brand" (P1-T26, user decision 2026-12-24 "brand lines
 * only"; docs/04 §3 note 5). For the brand's Account Manager, the Founder and
 * the Business Head: who is assigned (current and past), per person and day
 * the daily update lines logged to the brand (date, task, hours) with a
 * total, and every task's status and history on the brand. Never the rest
 * of a daily update. The database decides: public.brand_work_lines answers
 * 42501 to anyone else, which shows the no-access panel here (G-04).
 *
 * Roles that can never be given the lines (everyone but these three) do not
 * see the section at all; this is only a convenience, not the control. They
 * get the brand's tasks that RLS already shows them (P2-T01).
 */
const MAY_ASK: readonly AppRole[] = [
  "founder",
  "business_head",
  "account_manager",
];

export function showsBrandWork(role: AppRole): boolean {
  return MAY_ASK.includes(role);
}

export async function BrandWork({
  brand,
  fromParam,
  toParam,
}: {
  brand: { id: string; slug: string; name: string };
  fromParam?: string;
  toParam?: string;
}) {
  const me = await requireMe();
  if (!showsBrandWork(me.role)) return brandTasksOnly(brand.id);
  const today = istToday();
  const range = pickRange(fromParam, toParam, today);
  const load = await loadBrandWork(brand.id, range.from, range.to);

  return (
    <section
      id="brand-work"
      aria-labelledby="brand-work-heading"
      className="flex flex-col gap-4"
      data-brand-work={load.state}
    >
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="brand-work-heading" className="text-lg font-semibold">
            Work on this brand
          </h2>
          <p className="text-muted-foreground max-w-2xl text-sm">
            Who works on {brand.name}, the hours and tasks they log to it in
            their daily updates, and every task on the brand. The rest of their
            daily updates stays with them and their managers.
          </p>
        </div>
        {load.state === "no_access" ? null : (
          <RangeForm
            slug={brand.slug}
            from={range.from}
            to={range.to}
            today={today}
          />
        )}
      </div>

      {load.state === "no_access" ? (
        <NoAccess title="You do not have access to the work on this brand">
          The work on a brand is shown to its Account Manager, the Founder and
          the Business Head.
        </NoAccess>
      ) : load.state === "error" ? (
        <ErrorState description="The work on this brand could not be loaded. Try again in a moment." />
      ) : (
        <>
          {range.shortened ? (
            <p className="text-muted-foreground text-sm" role="status">
              At most {MAX_RANGE_DAYS} days at a time: showing{" "}
              {formatDate(range.from)} to {formatDate(range.to)}.
            </p>
          ) : null}
          <WorkLines
            people={groupWork(load.lines)}
            from={range.from}
            to={range.to}
          />
          <Members members={load.members} />
          <Tasks tasks={load.tasks} cut={load.tasksCut} names={load.names} />
        </>
      )}
    </section>
  );
}

/** The Work tab for everyone else: the brand's tasks RLS shows them, no update lines. */
async function brandTasksOnly(brandId: string) {
  await requireMe();
  const work = await loadBrandTasks(brandId);
  return (
    <section aria-labelledby="brand-tasks-heading">
      <h2 id="brand-tasks-heading" className="sr-only">
        Work
      </h2>
      {work === null ? (
        <ErrorState description="The tasks on this brand could not be loaded. Try again in a moment." />
      ) : (
        <Tasks tasks={work.tasks} cut={work.tasksCut} names={work.names} />
      )}
    </section>
  );
}

function RangeForm({
  slug,
  from,
  to,
  today,
}: {
  slug: string;
  from: string;
  to: string;
  today: string;
}) {
  return (
    <form
      method="get"
      action={`/brands/${encodeURIComponent(slug)}`}
      className="flex flex-wrap items-end gap-2"
      aria-label="Dates for the work on this brand"
    >
      <input type="hidden" name="tab" value="work" />
      <label className="flex flex-col gap-1 text-sm font-medium">
        From
        <input
          type="date"
          name="from"
          defaultValue={from}
          max={today}
          min={addDays(today, -365)}
          className="bg-background h-8 rounded-lg border px-2 text-sm"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm font-medium">
        To
        <input
          type="date"
          name="to"
          defaultValue={to}
          max={today}
          min={addDays(today, -365)}
          className="bg-background h-8 rounded-lg border px-2 text-sm"
        />
      </label>
      <button type="submit" className={buttonVariants({ variant: "outline" })}>
        <CalendarDays aria-hidden="true" />
        Show dates
      </button>
    </form>
  );
}

export function WorkLines({
  people,
  from,
  to,
}: {
  people: PersonWork[];
  from: string;
  to: string;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">
        Daily update lines, {formatDate(from)} to {formatDate(to)}
      </h3>
      {people.length === 0 ? (
        <EmptyState
          title="No one on this brand in these dates"
          headingLevel={3}
          icon={Users}
        >
          Lines show here for the people assigned to the brand, and for anyone
          who logs time to it in a daily update.
        </EmptyState>
      ) : (
        <ul className="flex flex-col gap-3" aria-label="Lines by person">
          {people.map((person) => (
            <li
              key={person.id}
              className="bg-card rounded-xl border"
              data-work-person={person.name}
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b px-4 py-2">
                <h4 className="font-medium">{person.name}</h4>
                <p className="text-muted-foreground text-sm" data-work-total="">
                  {totalText(person)}
                </p>
              </div>
              <div className="px-4 pb-1.5">
                <table className="w-full text-sm">
                  <caption className="sr-only">
                    {person.name}: lines for this brand by day
                  </caption>
                  <thead>
                    <tr className="text-muted-foreground text-left text-xs">
                      <th scope="col" className="px-4 py-1.5 font-medium">
                        Date
                      </th>
                      <th scope="col" className="px-4 py-1.5 font-medium">
                        Task
                      </th>
                      <th
                        scope="col"
                        className="px-4 py-1.5 text-right font-medium"
                      >
                        Hours
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {person.days.flatMap((day) =>
                      day.lines.length === 0
                        ? [
                            <tr key={day.day} data-work-day={day.status}>
                              <td className="px-4 py-1.5 tabular-nums">
                                {formatDate(day.day)}
                              </td>
                              <td
                                colSpan={2}
                                className={cn(
                                  "px-4 py-1.5",
                                  day.status === "missing"
                                    ? "text-status-attention font-medium"
                                    : "text-muted-foreground",
                                )}
                              >
                                {DAY_TEXT[day.status]}
                              </td>
                            </tr>,
                          ]
                        : day.lines.map((line) => (
                            <tr key={line.id} data-work-line="">
                              <td className="px-4 py-1.5 tabular-nums">
                                {formatDate(day.day)}
                              </td>
                              <td className="px-4 py-1.5">
                                {line.task ? (
                                  <Link
                                    href={`/tasks/${encodeURIComponent(line.task.key)}`}
                                    className="hover:underline"
                                  >
                                    {line.task.key} · {line.task.title}
                                  </Link>
                                ) : line.taskHidden ? (
                                  <span className="text-muted-foreground">
                                    A task not shared with you
                                  </span>
                                ) : (
                                  <span className="text-muted-foreground">
                                    No task linked
                                  </span>
                                )}
                              </td>
                              <td className="px-4 py-1.5 text-right tabular-nums">
                                {line.hundredths === null ? (
                                  <span className="text-muted-foreground">
                                    Not given
                                  </span>
                                ) : (
                                  hoursText(line.hundredths)
                                )}
                              </td>
                            </tr>
                          )),
                    )}
                  </tbody>
                </table>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function Members({ members }: { members: BrandMemberRow[] }) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">Assigned to the brand</h3>
      {members.length === 0 ? (
        <EmptyState
          title="No one is assigned yet"
          headingLevel={3}
          icon={Users}
        >
          People appear here when they are added to the brand.
        </EmptyState>
      ) : (
        <ScrollRegion
          label="People assigned to the brand, scrolls sideways"
          className="bg-card rounded-xl border"
        >
          <table className="w-full text-sm">
            <caption className="sr-only">
              People assigned to the brand, current and past
            </caption>
            <thead>
              <tr className="text-muted-foreground border-b text-left text-xs">
                <th scope="col" className="px-4 py-2 font-medium">
                  Person
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Role on the brand
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  Department
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  From
                </th>
                <th scope="col" className="px-4 py-2 font-medium">
                  To
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {members.map((m) => (
                <tr
                  key={m.id}
                  data-member-current={m.to_date ? "false" : "true"}
                >
                  <td className="px-4 py-2 font-medium">{m.person}</td>
                  <td className="px-4 py-2">
                    {enumLabel("member_role", m.role)}
                  </td>
                  <td className="px-4 py-2">{m.department ?? MISSING}</td>
                  <td className="px-4 py-2 tabular-nums">
                    {formatDate(m.from_date)}
                  </td>
                  <td className="px-4 py-2 tabular-nums">
                    {m.to_date ? formatDate(m.to_date) : "Current"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </ScrollRegion>
      )}
    </div>
  );
}

const KIND_LABEL: Readonly<Record<string, string>> = {
  status: "Status",
  assignee: "Assignee",
  reviewer: "Reviewer",
  due_at: "Due date",
  priority: "Priority",
  comment_link: "Note",
  note: "Note",
};

function eventValue(
  kind: string,
  value: string | null,
  names: Map<string, string>,
): string {
  if (value === null || value === "") return MISSING;
  if (kind === "status" && isEnumValue("task_status", value))
    return enumLabel("task_status", value);
  if (kind === "priority" && isEnumValue("priority", value))
    return enumLabel("priority", value);
  if (kind === "assignee" || kind === "reviewer")
    return names.get(value) ?? "Someone you cannot see";
  if (kind === "due_at") {
    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? value : formatDateTime(at);
  }
  return value;
}

export function eventText(
  event: BrandTaskEvent,
  names: Map<string, string>,
): string {
  const label = KIND_LABEL[event.kind] ?? event.kind;
  const change =
    event.kind === "comment_link" || event.kind === "note"
      ? ""
      : ` ${eventValue(event.kind, event.from_value, names)} to ${eventValue(event.kind, event.to_value, names)}`;
  return `${label}${change} by ${event.actor ?? "the system"}`;
}

export function Tasks({
  tasks,
  cut,
  names,
}: {
  tasks: BrandTaskRow[];
  cut: boolean;
  names: Map<string, string>;
}) {
  return (
    <div className="flex flex-col gap-3">
      <h3 className="text-base font-semibold">Tasks on the brand</h3>
      {tasks.length === 0 ? (
        <EmptyState
          title="No tasks on this brand yet"
          headingLevel={3}
          icon={ClipboardList}
        >
          Tasks filed for the brand show here with their status and history.
        </EmptyState>
      ) : (
        <ul
          className="bg-card divide-y rounded-xl border"
          aria-label="Tasks on the brand"
        >
          {tasks.map((task) => (
            <li
              key={task.id}
              className="group/badge flex flex-col gap-1 px-4 py-3"
              data-brand-task={task.key}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="min-w-0 flex-1 basis-56">
                  <Link
                    href={`/tasks/${encodeURIComponent(task.key)}`}
                    className="font-medium hover:underline"
                  >
                    {task.key} · {task.title}
                  </Link>{" "}
                  <span className={BEHIND_TEXT}>
                    <ThreadBadge
                      recordType="task"
                      recordId={task.id}
                      label={`${task.key} · ${task.title}`}
                      startPageKey="brands"
                      goTo={`/tasks/${encodeURIComponent(task.key)}`}
                      follows
                    />
                  </span>
                </span>
                <StatusChip enumName="task_status" value={task.status} />
              </div>
              <p className="text-muted-foreground text-xs">
                {task.assignee ?? "Someone you cannot see"} · due{" "}
                {formatDateTime(task.due_at)}
              </p>
              <details className="text-sm">
                <summary className="text-link focus-visible:ring-ring/50 w-fit cursor-pointer rounded text-xs font-medium outline-none focus-visible:ring-3">
                  History ({task.events.length}{" "}
                  {task.events.length === 1 ? "change" : "changes"})
                </summary>
                {task.events.length === 0 ? (
                  <p className="text-muted-foreground mt-1 text-xs">
                    No changes since it was filed.
                  </p>
                ) : (
                  <ol
                    className="mt-1 flex flex-col gap-0.5 text-xs"
                    aria-label={`History of ${task.key}, oldest first`}
                  >
                    {task.events.map((event) => (
                      <li key={event.id} data-event-kind={event.kind}>
                        <span className="text-muted-foreground tabular-nums">
                          {formatDateTime(event.at)}
                        </span>
                        : {eventText(event, names)}
                        {event.note ? (
                          <span className="text-muted-foreground">
                            {" "}
                            · {event.note}
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ol>
                )}
              </details>
            </li>
          ))}
        </ul>
      )}
      {cut ? (
        <p className="text-muted-foreground text-sm">
          Showing the {TASK_LIMIT} tasks due latest.{" "}
          <Link
            href="/tasks?view=team"
            className="text-link underline underline-offset-4"
          >
            Open all tasks
          </Link>
        </p>
      ) : null}
    </div>
  );
}
