import { pillClass } from "@/components/data/pill";
import { SquareCheckBig } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { FilterBar } from "@/components/data/FilterBar";
import { FormCard } from "@/components/data/FormCard";
import { Page, PageHead } from "@/components/data/Page";
import { Card } from "@/components/data/Section";
import { buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { sortOf, sortText } from "@/lib/sort";
import { WorkBar } from "./_components/BlockerHandoffNav";
import { NewTaskForm } from "./_components/NewTaskForm";
import { RecurringWork } from "./_components/RecurringWork";
import { TaskBoard, TaskTable } from "./_components/TaskList";
import { TaskOpened } from "./_components/TaskOpened";
import { recurringAccess, seesTeamTasks, tasksAccess } from "./_lib/access";
import {
  LIST_LIMIT,
  loadFormOptions,
  loadProjectOptions,
  loadSowLines,
  loadTaskCounts,
  loadTaskFilterOptions,
  loadTaskList,
  loadTaskSearch,
} from "./_lib/data";
import {
  readAddress,
  TASK_ORDERS,
  TASK_SHOWS,
  TASK_SORTS,
  type TaskAddress,
  taskAddress,
  type TaskShow,
  type TaskSort,
  type TaskView,
} from "./_lib/list";
import { loadOpenedTask } from "./_lib/opened";
import { defaultDue } from "./_lib/schema";
import { loadAlertBadges } from "./_shared/alert-badges";

export const metadata: Metadata = { title: "Tasks · Kiganto OS" };

const VIEWS: readonly { id: TaskView; label: string }[] = [
  { id: "mine", label: "My tasks" },
  { id: "team", label: "Team tasks" },
];

const EMPTY: Readonly<Record<TaskView, Readonly<Record<TaskShow, string>>>> = {
  mine: {
    open: "No open tasks for you",
    overdue: "None of your tasks is overdue",
    blocked: "None of your tasks is blocked",
    review: "None of your tasks is waiting for review",
    done: "None of your tasks is done yet",
    all: "No tasks for you yet",
  },
  team: {
    open: "No open team tasks you can see",
    overdue: "No team task you can see is overdue",
    blocked: "No team task you can see is blocked",
    review: "Nothing is waiting for review",
    done: "No team task you can see is done yet",
    all: "No team tasks you can see yet",
  },
};

/** The first half of the line under the title: what this person finds here (P:1161). */
function scopeLine(role: AppRole): string {
  if (!seesTeamTasks(role)) return "The tasks given to you.";
  if (tasksAccess(role) === "own")
    return "The tasks given to you, and those of the people whose work you see or check.";
  switch (role) {
    case "founder":
    case "business_head":
      return "Your own tasks, and those of every branch and department.";
    case "employee":
      return "Your own tasks, and those of the brands and projects you work on.";
    case "sales_head":
      return "Your own tasks, those you gave, and those of the people of Sales and Sales Operations.";
    case "account_manager":
      return "Your own tasks, and those of the brands you look after.";
    default:
      return "Your own tasks, and those of the departments and brands you look after.";
  }
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * /tasks (docs/09 §4, prototype P:1434-1451): my tasks or the team's, a tab
 * for what stands how, a search, and a table whose rows open in place; or a
 * board. All of it is in the address, so every view is shareable (docs/09 §3).
 * Who files tasks (docs/04 §3 W) gets New task; everyone else sees My tasks
 * only, the tasks assigned to them (decision D9 (a), P1-T14 round 2b). RLS
 * decides every row. HR also has the team's, to check the work of Talent
 * (Q-48).
 */
export default async function TasksPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = tasksAccess(me.role);
  const params = await searchParams;
  // Get started "Review handoffs and blockers waiting" (spec ROLE_STEPS): they have pages of their own.
  if (one(params.view) === "blockers") redirect("/blockers");
  // Get started "Set up your department's recurring tasks".
  if (recurringAccess(me.role) && one(params.tab) === "templates")
    return <RecurringWork open={one(params.open)} added={one(params.added)} />;

  const at = readAddress(me.role, (name) => one(params[name]));
  const { view, show, layout } = at;
  // A row that is open stays only where it is: every other step closes it.
  const href = (change: Partial<TaskAddress>) =>
    taskAddress({ ...at, open: null, ...change });
  const time = new Date();

  const search = at.q ? await loadTaskSearch(at.q) : null;
  const unsearched = at.q !== null && search === null;
  const filters = {
    brand: at.brand,
    person: at.person,
    search: search?.filter ?? null,
  };
  const filtered = Boolean(at.brand ?? at.person ?? at.q);
  const [rows, counts, options, opened, form] = await Promise.all([
    unsearched ? null : loadTaskList(view, show, filters, at.sort, time),
    unsearched ? null : loadTaskCounts(view, filters, time),
    loadTaskFilterOptions(view),
    at.open ? loadOpenedTask(at.open) : null,
    at.adding
      ? Promise.all([loadFormOptions(), loadSowLines(), loadProjectOptions()])
      : null,
  ]);
  const alerts = rows
    ? await loadAlertBadges(
        "task",
        rows.map((row) => row.id),
      )
    : new Map();
  const found = opened?.state === "found" ? opened : null;
  const inTable =
    layout === "table" &&
    Boolean(rows?.some((row) => row.key === found?.task.key));
  const label = VIEWS.find((item) => item.id === view)?.label ?? "";
  const caption =
    show === "open"
      ? label
      : `${label}: ${TASK_SHOWS.find((tab) => tab.id === show)?.label}`;

  return (
    <Page>
      <PageHead
        above={<WorkBar role={me.role} current="/tasks" pageKey="tasks" />}
        title="Tasks"
        lede={`${scopeLine(me.role)} Every change of status is kept in the task's history, with its time.`}
      >
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2">
          {!seesTeamTasks(me.role) ? null : (
            <nav
              aria-label="Whose tasks"
              className="bg-card flex rounded-full border p-0.5"
            >
              {VIEWS.map((item) => (
                <Link
                  key={item.id}
                  href={href({ view: item.id })}
                  aria-current={item.id === view ? "page" : undefined}
                  className={pillClass(item.id === view)}
                >
                  {item.label}
                </Link>
              ))}
            </nav>
          )}
          <nav aria-label="Task views" className="flex flex-wrap gap-1">
            {TASK_SHOWS.map((tab) => (
              <Link
                key={tab.id}
                href={href({ show: tab.id })}
                aria-current={tab.id === show ? "page" : undefined}
                className={pillClass(tab.id === show, "gap-1.5")}
              >
                {tab.label}{" "}
                {counts ? (
                  <span className="text-xs tabular-nums">{counts[tab.id]}</span>
                ) : null}
              </Link>
            ))}
          </nav>
        </div>
      </PageHead>

      <div className="flex min-w-0 flex-col gap-4">
        <FilterBar
          action="/tasks"
          label="Filter the tasks"
          keep={{
            view,
            show: show === "open" ? null : show,
            layout: layout === "board" ? "board" : null,
            new: at.adding ? "1" : null,
            // Without their lists there is no field for them.
            ...(options ? {} : { brand: at.brand, person: at.person }),
          }}
          search={{ label: "Search task, brand or person", value: at.q }}
          filters={[
            ...(options
              ? [
                  {
                    name: "brand",
                    label: "Brand",
                    all: "All brands",
                    options: options.brands,
                    value: at.brand,
                  },
                ]
              : []),
            ...(options && view === "team"
              ? [
                  {
                    name: "person",
                    label: "Owner",
                    all: "Everyone",
                    options: options.people,
                    value: at.person,
                  },
                ]
              : []),
            {
              name: "sort",
              label: "Order",
              all: "Nearest due first",
              options: TASK_ORDERS,
              value: at.sort ? sortText(at.sort) : null,
            },
          ]}
          found={
            rows
              ? `${rows.length >= LIST_LIMIT ? `${LIST_LIMIT}+` : rows.length} ${rows.length === 1 ? "task" : "tasks"}`
              : undefined
          }
        >
          {access === "work" ? (
            <Link
              href={href({ adding: !at.adding })}
              scroll={false}
              aria-expanded={at.adding}
              className={buttonVariants()}
            >
              New task
            </Link>
          ) : null}
          <Link
            href={href({ layout: layout === "board" ? "table" : "board" })}
            scroll={false}
            className={buttonVariants({ variant: "outline" })}
          >
            {layout === "board" ? "Show as table" : "Show as board"}
          </Link>
          <SavedViews page="tasks" />
        </FilterBar>
        {options ? null : (
          <p role="alert" className="text-muted-foreground text-sm">
            The brands and people to filter by could not be loaded. Reload the
            page to try again.
          </p>
        )}
        {search?.cut ? (
          <p className="text-muted-foreground text-sm">
            Many brands or people have this in their name, and not all of them
            are searched. Type more of the name.
          </p>
        ) : null}

        {form ? (
          <FormCard
            id="new-task"
            title="New task"
            headingLevel={2}
            lede="Say the action to take, who does it and by when. The task gets its ID when it is saved."
          >
            {form[0] ? (
              <NewTaskForm
                short
                cancelHref={href({ adding: false })}
                options={form[0]}
                sowLines={form[1]}
                projects={form[2]}
                meId={me.person.id}
                defaultDue={defaultDue(time)}
                defaultDepartment={me.department?.id ?? null}
                departmentFollows={me.role === "sales_head"}
              />
            ) : (
              <p role="alert" className="text-sm">
                The form could not be loaded. Try again in a moment.
              </p>
            )}
          </FormCard>
        ) : null}

        {opened && !found ? (
          <p
            role="status"
            className="bg-card rounded-xl border px-4 py-3 text-sm"
          >
            {at.open}{" "}
            {opened.state === "missing"
              ? "is not a task that you can see."
              : "could not be loaded. Try again in a moment."}
          </p>
        ) : null}
        {found && !inTable ? (
          // Not in this list (any more), for example after its status changed.
          <Card tight className="py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-muted-foreground text-sm">
                {found.task.key} is not in the list below as it is now.
              </p>
              <Link
                href={href({})}
                scroll={false}
                className={buttonVariants({ variant: "ghost", size: "sm" })}
              >
                Close
              </Link>
            </div>
            <TaskOpened opened={found} now={time} />
          </Card>
        ) : null}

        {rows === null ? (
          <ErrorState description="The tasks could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : rows.length === 0 ? (
          <EmptyState
            title={
              filtered ? "No tasks match these filters" : EMPTY[view][show]
            }
            icon={SquareCheckBig}
          >
            {filtered
              ? "Clear a filter to see more, or look in another tab."
              : view === "team"
                ? "Tasks of the people and brands in your scope show here once they are assigned."
                : access === "work"
                  ? "Tasks assigned to you show here, nearest due first. Use New task to plan your own work."
                  : "Tasks assigned to you show here, nearest due first."}
          </EmptyState>
        ) : layout === "board" ? (
          <TaskBoard rows={rows} alerts={alerts} now={time} caption={caption} />
        ) : (
          <TaskTable
            rows={rows}
            alerts={alerts}
            now={time}
            checking={view === "team"}
            caption={caption}
            sort={at.sort}
            sortHref={(sort) =>
              href({
                sort: sortOf(sort, Object.keys(TASK_SORTS) as TaskSort[]),
              })
            }
            openHref={(open) => href({ open })}
            openKey={found?.task.key ?? null}
            opened={
              found && inTable ? <TaskOpened opened={found} now={time} /> : null
            }
          />
        )}
        {rows && rows.length >= LIST_LIMIT ? (
          <p className="text-muted-foreground text-xs">
            {at.sort
              ? `Only the first ${LIST_LIMIT} tasks in this order are shown.`
              : show === "done" || show === "all"
                ? `Only the ${LIST_LIMIT} tasks due last are shown.`
                : `Only the ${LIST_LIMIT} tasks due first are shown.`}
          </p>
        ) : null}
      </div>
    </Page>
  );
}
