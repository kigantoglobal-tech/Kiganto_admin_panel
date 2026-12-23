import { Plus, SquareCheckBig } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import { NewTaskShortcut } from "./_components/NewTaskShortcut";
import { TaskBoard, TaskTable } from "./_components/TaskList";
import { tasksAccess } from "./_lib/access";
import { loadTaskList, type TaskView } from "./_lib/data";
import { loadAlertBadges } from "./_shared/alert-badges";

export const metadata: Metadata = { title: "Tasks · Kiganto OS" };

const VIEWS: readonly {
  id: TaskView;
  label: string;
  empty: string;
  hint: string;
}[] = [
  {
    id: "mine",
    label: "My tasks",
    empty: "No open tasks for you",
    hint: "Tasks assigned to you show here, nearest due first. Use New task to plan your own work.",
  },
  {
    id: "team",
    label: "Team tasks",
    empty: "No open team tasks you can see",
    hint: "Tasks of the people and brands in your scope show here once they are assigned.",
  },
  {
    id: "review",
    label: "Review queue",
    empty: "Nothing is waiting for review",
    hint: "Submitted tasks you can see show here until someone approves them or asks for changes.",
  },
];

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function href(view: TaskView, layout: string, finished: boolean) {
  const params = new URLSearchParams({ view });
  if (layout === "board") params.set("layout", "board");
  if (finished) params.set("finished", "1");
  return `/tasks?${params.toString()}`;
}

/**
 * /tasks (docs/09 §4): my tasks, team tasks, the review queue; table or
 * board. Filters live in the URL so every view is shareable (docs/09 §3).
 * The Portal Admin, HR, Talent and Finance get the no-access panel (docs/04
 * §3: no task access); the Founder reads and files no task. RLS decides
 * every row for everyone else. N opens a new task (docs/09 §3).
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = tasksAccess(me.role);
  if (access === "none") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Tasks</h1>
        <NoAccess
          actions={
            <Link href="/" className={buttonVariants({ variant: "outline" })}>
              Go to home
            </Link>
          }
        >
          Tasks are for the people who deliver the work and their leads. HR,
          Talent, Finance and the Portal Admin have their own pages instead.
        </NoAccess>
      </div>
    );
  }

  const params = await searchParams;
  const view: TaskView = VIEWS.some((item) => item.id === one(params.view))
    ? (one(params.view) as TaskView)
    : "mine";
  const layout = one(params.layout) === "board" ? "board" : "table";
  const finished = one(params.finished) === "1";
  const current = VIEWS.find((item) => item.id === view) ?? VIEWS[0];

  const rows = await loadTaskList(view, finished);
  const alerts = rows
    ? await loadAlertBadges(
        "task",
        rows.map((row) => row.id),
      )
    : new Map();
  const now = new Date();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Tasks</h1>
        {access === "work" ? (
          <>
            <Link
              href="/tasks/new"
              className={buttonVariants()}
              aria-keyshortcuts="N"
            >
              <Plus aria-hidden="true" />
              New task
            </Link>
            <NewTaskShortcut />
          </>
        ) : null}
      </div>

      <nav
        aria-label="Task views"
        className="flex flex-wrap items-center gap-2"
      >
        {VIEWS.map((item) => (
          <Link
            key={item.id}
            href={href(item.id, layout, finished)}
            aria-current={item.id === view ? "page" : undefined}
            className={cn(
              "h-8 rounded-full border px-3 text-sm leading-8",
              item.id === view
                ? "bg-selected text-link border-transparent font-medium"
                : "hover:bg-muted",
            )}
          >
            {item.label}
          </Link>
        ))}
        <span aria-hidden="true" className="bg-border mx-1 h-5 w-px" />
        <Link
          href={href(view, layout === "board" ? "table" : "board", finished)}
          className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
        >
          {layout === "board" ? "Show as table" : "Show as board"}
        </Link>
        {view !== "review" ? (
          <Link
            href={href(view, layout, !finished)}
            className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
          >
            {finished
              ? "Hide closed and cancelled"
              : "Show closed and cancelled"}
          </Link>
        ) : null}
      </nav>

      {rows === null ? (
        <ErrorState description="The tasks could not be loaded. Your work is safe. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState
          title={current.empty}
          icon={SquareCheckBig}
          action={
            access === "work" ? (
              <Link
                href="/tasks/new"
                className={buttonVariants({ variant: "outline" })}
              >
                New task
              </Link>
            ) : undefined
          }
        >
          {current.hint}
        </EmptyState>
      ) : layout === "board" ? (
        <TaskBoard
          rows={rows}
          alerts={alerts}
          now={now}
          caption={current.label}
        />
      ) : (
        <TaskTable
          rows={rows}
          alerts={alerts}
          now={now}
          caption={current.label}
        />
      )}
    </div>
  );
}
