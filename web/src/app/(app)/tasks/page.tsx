import { Plus, SquareCheckBig } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterSelect } from "@/components/data/FilterSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { isUuid } from "@/lib/deeplink";
import { sortOf, sortText } from "@/lib/sort";
import { cn } from "@/lib/utils";
import { BlockerHandoffNav } from "./_components/BlockerHandoffNav";
import { RecurringWork } from "./_components/RecurringWork";
import { TaskBoard, TaskTable } from "./_components/TaskList";
import { handoffsAccess, tasksAccess } from "./_lib/access";
import {
  LIST_LIMIT,
  loadTaskFilterOptions,
  loadTaskList,
  type TaskFilters,
  type TaskSort,
  type TaskView,
} from "./_lib/data";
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

const SORTS: readonly TaskSort[] = [
  "key",
  "title",
  "status",
  "due",
  "priority",
];

/** The address of this list with one thing changed. */
function address(
  now: { view: TaskView; layout: string; finished: boolean } & TaskFilters,
) {
  const params = new URLSearchParams({ view: now.view });
  if (now.layout === "board") params.set("layout", "board");
  if (now.finished) params.set("finished", "1");
  if (now.brand) params.set("brand", now.brand);
  if (now.person) params.set("person", now.person);
  if (now.sort) params.set("sort", sortText(now.sort));
  return `/tasks?${params.toString()}`;
}

/**
 * /tasks (docs/09 §4): my tasks, team tasks, the review queue; table or
 * board, by brand and person, sorted by a column head. Filters live in the URL so every view is shareable (docs/09 §3).
 * Who files tasks (docs/04 §3 W) gets New task (N on every page, docs/09 §3); everyone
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

  const id = (name: string) => {
    const value = one(params[name]);
    return isUuid(value) ? value : null;
  };
  const filters: TaskFilters = {
    brand: id("brand"),
    // My tasks are mine already.
    person: view === "mine" ? null : id("person"),
    sort: sortOf(one(params.sort), SORTS),
  };
  const filtered = filters.brand !== null || filters.person !== null;
  const now = { view, layout, finished, ...filters };
  const href = (change: Partial<typeof now>) => address({ ...now, ...change });

  const [rows, options] = await Promise.all([
    loadTaskList(view, finished, filters),
    loadTaskFilterOptions(view),
  ]);
  const alerts = rows
    ? await loadAlertBadges(
        "task",
        rows.map((row) => row.id),
      )
    : new Map();
  const time = new Date();

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold">Tasks</h1>
        <div className="flex flex-wrap items-center gap-2">
          <SavedViews page="tasks" />
          {access === "work" ? (
            <Link
              href="/tasks/new"
              className={buttonVariants()}
              aria-keyshortcuts="N"
            >
              <Plus aria-hidden="true" />
              New task
            </Link>
          ) : null}
        </div>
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
            href={href({ view: item.id })}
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
          href={href({ layout: layout === "board" ? "table" : "board" })}
          className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
        >
          {layout === "board" ? "Show as table" : "Show as board"}
        </Link>
        {view !== "review" ? (
          <Link
            href={href({ finished: !finished })}
            className="hover:bg-muted h-8 rounded-full border px-3 text-sm leading-8"
          >
            {finished
              ? "Hide closed and cancelled"
              : "Show closed and cancelled"}
          </Link>
        ) : null}
      </nav>

      {options ? (
        <form
          key={address(now)}
          method="get"
          action="/tasks"
          aria-label="Filter the tasks"
          className="flex flex-wrap items-end gap-3"
        >
          <input type="hidden" name="view" value={view} />
          {layout === "board" ? (
            <input type="hidden" name="layout" value="board" />
          ) : null}
          {finished ? <input type="hidden" name="finished" value="1" /> : null}
          {filters.sort ? (
            <input type="hidden" name="sort" value={sortText(filters.sort)} />
          ) : null}
          <FilterSelect
            name="brand"
            label="Brand"
            all="All brands"
            options={options.brands}
            value={filters.brand}
          />
          {view === "mine" ? null : (
            <FilterSelect
              name="person"
              label="Assignee"
              all="Everyone"
              options={options.people}
              value={filters.person}
            />
          )}
          <Button type="submit" variant="outline">
            Apply filters
          </Button>
          {filtered ? (
            <Link
              href={href({ brand: null, person: null })}
              className="text-link text-sm leading-9 underline-offset-4 hover:underline"
            >
              Clear filters
            </Link>
          ) : null}
        </form>
      ) : (
        <p role="alert" className="text-muted-foreground text-sm">
          The filters could not be loaded. Reload the page to try again.
        </p>
      )}

      {rows === null ? (
        <ErrorState description="The tasks could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      ) : rows.length === 0 ? (
        <EmptyState
          title={filtered ? "No tasks match these filters" : current.empty}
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
          {filtered ? "Clear a filter to see more." : hint}
        </EmptyState>
      ) : layout === "board" ? (
        <TaskBoard
          rows={rows}
          alerts={alerts}
          now={time}
          caption={current.label}
        />
      ) : (
        <TaskTable
          rows={rows}
          alerts={alerts}
          now={time}
          caption={current.label}
          sort={filters.sort}
          sortHref={(sort) => href({ sort: sortOf(sort, SORTS) })}
        />
      )}
      {rows && rows.length >= LIST_LIMIT ? (
        <p className="text-muted-foreground text-xs">
          {filters.sort
            ? `Only the first ${LIST_LIMIT} tasks in this order are shown.`
            : finished
              ? `Only the ${LIST_LIMIT} tasks due last are shown.`
              : `Only the ${LIST_LIMIT} tasks due first are shown.`}
        </p>
      ) : null}
    </div>
  );
}
