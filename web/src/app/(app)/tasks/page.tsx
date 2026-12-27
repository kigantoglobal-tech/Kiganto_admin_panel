import { Plus, SquareCheckBig } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { cn } from "@/lib/utils";
import { BlockerHandoffNav } from "./_components/BlockerHandoffNav";
import { NewTaskShortcut } from "./_components/NewTaskShortcut";
import { RecurringWork } from "./_components/RecurringWork";
import { TaskBoard, TaskTable } from "./_components/TaskList";
import { handoffsAccess, tasksAccess } from "./_lib/access";
import { LIST_LIMIT, loadTaskList, type TaskView } from "./_lib/data";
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
 * Who files tasks (docs/04 §3 W) gets New task and N (docs/09 §3); everyone
 * else sees My tasks only, the tasks assigned to them (decision D9 (a), P1-T14
 * round 2b). RLS decides every row.
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = tasksAccess(me.role);
  // "own": the tasks assigned to them only (no team view, no review queue).
  const views = access === "own" ? VIEWS.filter((v) => v.id === "mine") : VIEWS;

  const params = await searchParams;
  // Get started "Review handoffs and blockers waiting" (spec ROLE_STEPS): they have pages of their own.
  if (one(params.view) === "blockers") redirect("/blockers");
  // Get started "Set up your department's recurring tasks".
  if (access !== "own" && one(params.tab) === "templates")
    return <RecurringWork open={one(params.open)} added={one(params.added)} />;
  const view: TaskView = views.some((item) => item.id === one(params.view))
    ? (one(params.view) as TaskView)
    : "mine";
  const layout = one(params.layout) === "board" ? "board" : "table";
  const finished = one(params.finished) === "1";
  const current = views.find((item) => item.id === view) ?? views[0];
  // The empty-state hint fits the reader (QA D14, P1-T14 round 2c).
  const hint =
    access === "work"
      ? current.hint
      : "Tasks assigned to you show here, nearest due first.";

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
      <PageRemarksBar pageKey="tasks" />
      {handoffsAccess(me.role) ? <BlockerHandoffNav current="/tasks" /> : null}

      <nav
        aria-label="Task views"
        className="flex flex-wrap items-center gap-2"
      >
        {views.map((item) => (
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
        {access === "own" ? null : (
          <Link
            href="/tasks?tab=templates"
            className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
          >
            Recurring work
          </Link>
        )}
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
        <ErrorState description="The tasks could not be loaded. Nothing that was saved is lost. Try again in a moment." />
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
          {hint}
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
      {rows && rows.length >= LIST_LIMIT ? (
        <p className="text-muted-foreground text-xs">
          {finished
            ? `Only the ${LIST_LIMIT} tasks due last are shown.`
            : `Only the ${LIST_LIMIT} tasks due first are shown.`}
        </p>
      ) : null}
    </div>
  );
}
