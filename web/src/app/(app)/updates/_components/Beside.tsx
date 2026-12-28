import Link from "next/link";
import type { TaskListRow } from "@/app/(app)/tasks/_lib/data";
import { dueWords } from "@/app/(app)/tasks/_lib/list";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type BoardPerson, cellText } from "../_lib/board";

// What stands beside my daily update (P:1463).

const TASKS_SHOWN = 8;
const PEOPLE_SHOWN = 12;

const more = buttonVariants({ variant: "outline", size: "sm" });

/** My open tasks, nearest due first: what the update is about. Null: they could not be read. */
export function OpenTasks({
  tasks,
  now = new Date(),
}: {
  tasks: readonly TaskListRow[] | null;
  now?: Date;
}) {
  return (
    <Section id="my-open-tasks" title="Your open tasks">
      {tasks === null ? (
        <p role="alert" className="text-muted-foreground text-sm">
          Your tasks could not be loaded.
        </p>
      ) : tasks.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No open tasks assigned to you.
        </p>
      ) : (
        <>
          <ul className="divide-y">
            {tasks.slice(0, TASKS_SHOWN).map((task) => (
              <li
                key={task.id}
                data-open-task={task.key}
                className="flex flex-col gap-1 py-2.5 first:pt-0 last:pb-0"
              >
                <div className="flex flex-wrap items-start justify-between gap-x-2 gap-y-1">
                  <Link
                    href={`/tasks/${encodeURIComponent(task.key)}`}
                    className="max-w-full min-w-0 text-sm font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {task.title}
                  </Link>
                  <StatusChip enumName="task_status" value={task.status} />
                </div>
                <p
                  className={cn(
                    "text-[13px]",
                    new Date(task.due_at) < now
                      ? "text-status-critical"
                      : "text-muted-foreground",
                  )}
                >
                  {task.key} · {new Date(task.due_at) < now ? "was due" : "due"}{" "}
                  {dueWords(task.due_at, now)}
                </p>
              </li>
            ))}
          </ul>
          {tasks.length > TASKS_SHOWN ? (
            <Link href="/tasks?view=mine" className={cn(more, "self-start")}>
              See all your open tasks
            </Link>
          ) : null}
        </>
      )}
    </Section>
  );
}

/** My last days, each a way to its update. */
export function MyDays({
  person,
  failed,
  workDate,
}: {
  person: BoardPerson | undefined;
  failed: boolean;
  workDate: string;
}) {
  return (
    <Section id="my-days" title="Your last 7 days">
      {failed ? (
        <p className="text-muted-foreground text-sm" role="alert">
          Your recent days could not be loaded.
        </p>
      ) : !person ? (
        <p className="text-muted-foreground text-sm">
          Nothing is due from you in these days.
        </p>
      ) : (
        <ul className="-my-2 divide-y" data-my-days="">
          {[...person.cells].reverse().map((cell) => {
            const { main, detail } = cellText(cell);
            return (
              <li key={cell.day} data-day={cell.day} data-status={cell.status}>
                <Link
                  href={`/updates?view=mine&date=${cell.day}`}
                  aria-current={cell.day === workDate ? "date" : undefined}
                  className="hover:bg-accent aria-[current=date]:bg-selected -mx-2 flex items-center justify-between gap-2 rounded-lg px-2 py-2 text-sm"
                >
                  <span>{formatDate(cell.day)}</span>
                  <span
                    className={cn(
                      "text-right text-[13px]",
                      cell.status === "missing"
                        ? "text-status-critical"
                        : "text-muted-foreground",
                    )}
                  >
                    {main}
                    {detail ? `, ${detail}` : ""}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Section>
  );
}

/** The last day in the read days on which this person handed in an update. */
function lastSent(person: BoardPerson, today: string): string {
  const cell = person.cells.findLast(
    (c) => c.day < today && (c.status === "submitted" || c.status === "late"),
  );
  return cell ? `last ${formatDate(cell.day)}` : "none in the 6 days before";
}

/**
 * Who of the team has handed in today's update (P:1465). The status is the
 * database's: before the cut-off a missing one is "due", not late.
 */
export function TeamFreshness({
  people,
  today,
}: {
  /** Of the last 7 days, without the reader; null: could not be read. */
  people: readonly BoardPerson[] | null;
  today: string;
}) {
  return (
    <Section
      id="team-freshness"
      title="Team freshness"
      action={
        <Link href="/updates?view=team" className={more}>
          Team view
        </Link>
      }
    >
      {people === null ? (
        <p role="alert" className="text-muted-foreground text-sm">
          Your team&apos;s days could not be loaded.
        </p>
      ) : people.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nobody in your line owes a daily update.
        </p>
      ) : (
        <>
          <ul className="divide-y">
            {people.slice(0, PEOPLE_SHOWN).map((person) => {
              const cell = person.cells.find((c) => c.day === today);
              const sent =
                cell?.status === "submitted" || cell?.status === "late";
              const { main, detail } = cell
                ? cellText(cell)
                : { main: "Not due", detail: null };
              const open = cell?.status === "due" || cell?.status === "missing";
              return (
                <li
                  key={person.id}
                  data-fresh={cell?.status ?? "not_due"}
                  className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-2 text-sm first:pt-0 last:pb-0"
                >
                  <span className="min-w-0 wrap-anywhere">{person.name}</span>
                  <span
                    className={cn(
                      "text-[13px]",
                      cell?.status === "missing"
                        ? "text-status-critical"
                        : sent
                          ? "text-foreground"
                          : "text-muted-foreground",
                    )}
                  >
                    {main}
                    {detail ? `, ${detail}` : ""}
                    {open ? ` · ${lastSent(person, today)}` : ""}
                  </span>
                </li>
              );
            })}
          </ul>
          {people.length > PEOPLE_SHOWN ? (
            <p className="text-muted-foreground text-[13px]">
              And {people.length - PEOPLE_SHOWN} more in the team view.
            </p>
          ) : null}
          <p className="text-muted-foreground text-[13px]">
            A missing update shows as missing, never as proof that no work was
            done.
          </p>
        </>
      )}
    </Section>
  );
}
