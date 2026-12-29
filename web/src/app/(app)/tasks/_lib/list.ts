import { daysBetween } from "@/app/(app)/decisions/_lib/days";
import type { AppRole } from "@/lib/enums";
import { formatDateTime, formatTime, istDateKey } from "@/lib/format";
import { type Sort, sortOf, sortText } from "@/lib/sort";
import { seesTeamTasks, tasksAccess } from "./access";
import type { TaskStatus } from "./moves";

/**
 * What the address of /tasks means (docs/09 §3: every view is shareable), and
 * the words of its list. No reads here: ./data.ts has them.
 */

/** Whose tasks: mine, or somebody else's that I can see. */
export type TaskView = "mine" | "team";

/** The tabs of the list (prototype P:1434). */
export type TaskShow =
  "open" | "overdue" | "blocked" | "review" | "done" | "all";

export const TASK_SHOWS: readonly { id: TaskShow; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "overdue", label: "Overdue" },
  { id: "blocked", label: "Blocked" },
  { id: "review", label: "In review" },
  { id: "done", label: "Done" },
  { id: "all", label: "All" },
];

/** As the home counts them (components/home/model.ts): the work itself is over. */
export const DONE_STATUSES: readonly TaskStatus[] = [
  "approved",
  "closed",
  "cancelled",
];
export const REVIEW_STATUSES: readonly TaskStatus[] = [
  "submitted",
  "under_review",
];

/** The columns a list of tasks sorts by. */
export const TASK_SORTS = {
  key: "key",
  title: "title",
  status: "status",
  due: "due_at",
  priority: "priority",
} as const;
export type TaskSort = keyof typeof TASK_SORTS;
const SORT_KEYS = Object.keys(TASK_SORTS) as TaskSort[];

/** The same orders as the column heads, for a phone (no heads there) and for the priority (no column). */
export const TASK_ORDERS: readonly { id: string; label: string }[] = [
  { id: "due", label: "Due: first to last" },
  { id: "-due", label: "Due: last to first" },
  { id: "-priority", label: "Priority: urgent first" },
  { id: "priority", label: "Priority: low first" },
  { id: "key", label: "ID: A to Z" },
  { id: "-key", label: "ID: Z to A" },
  { id: "title", label: "Task: A to Z" },
  { id: "-title", label: "Task: Z to A" },
  { id: "status", label: "Status: first step first" },
  { id: "-status", label: "Status: last step first" },
];

/** What a saved view can hold (components/views/model.ts). */
const SEARCH_MAX = 80;

export interface TaskAddress {
  view: TaskView;
  show: TaskShow;
  layout: "table" | "board";
  brand: string | null;
  person: string | null;
  q: string | null;
  sort: Sort<TaskSort> | null;
  /** The New task card is open. */
  adding: boolean;
  /** The key of the task whose row is open. */
  open: string | null;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY = /^[A-Za-z0-9]{1,10}-\d{1,10}$/;

/** A task key in an address, or null. */
export function keyIn(value: string | undefined): string | null {
  return value && KEY.test(value) ? value : null;
}

/**
 * The prototype opens on everybody's open work, for an employee on their own.
 * Who sees only their own tasks has no other list.
 */
export function startView(role: AppRole): TaskView {
  return tasksAccess(role) === "own" || role === "employee" ? "mine" : "team";
}

/** Old addresses go on working: ?view=review is the tab In review, ?finished=1 the tab All. */
export function readAddress(
  role: AppRole,
  get: (name: string) => string | undefined,
): TaskAddress {
  const own = !seesTeamTasks(role);
  const asked = get("view");
  const queue = !own && asked === "review";
  const view: TaskView = own
    ? "mine"
    : asked === "mine" || asked === "team"
      ? asked
      : queue
        ? "team"
        : startView(role);
  const id = (name: string) => {
    const value = get(name);
    return value && ID.test(value) ? value : null;
  };
  return {
    view,
    show:
      TASK_SHOWS.find((tab) => tab.id === get("show"))?.id ??
      (queue ? "review" : get("finished") === "1" ? "all" : "open"),
    layout: get("layout") === "board" ? "board" : "table",
    brand: id("brand"),
    // My tasks are mine already.
    person: view === "mine" ? null : id("person"),
    q: get("q")?.trim().slice(0, SEARCH_MAX) || null,
    sort: sortOf(get("sort"), SORT_KEYS),
    adding: tasksAccess(role) === "work" && get("new") === "1",
    open: keyIn(get("open")),
  };
}

export function taskAddress(now: TaskAddress): string {
  const params = new URLSearchParams({ view: now.view });
  if (now.show !== "open") params.set("show", now.show);
  if (now.layout === "board") params.set("layout", "board");
  if (now.brand) params.set("brand", now.brand);
  if (now.person && now.view === "team") params.set("person", now.person);
  if (now.q) params.set("q", now.q);
  if (now.sort) params.set("sort", sortText(now.sort));
  if (now.adding) params.set("new", "1");
  if (now.open) params.set("open", now.open);
  return `/tasks?${params.toString()}`;
}

/** A day near today in words, by the distance in days; null when a date says it better. */
export function dayWords(days: number): string | null {
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days < 0 && days >= -60 ? `${-days} days ago` : null;
}

/** When a task is due, in words (P:353): "Tomorrow, 6:00 pm", "3 days ago", "Wed 30 Dec, 6:00 pm". */
export function dueWords(dueAt: string, now: Date): string {
  const days = daysBetween(istDateKey(now), istDateKey(dueAt));
  const words = dayWords(days);
  if (!words) return formatDateTime(dueAt, { now });
  return days < -1 ? words : `${words}, ${formatTime(dueAt)}`;
}

/**
 * What a task that waits for its check needs, in words. Closed in time is
 * approved in time (KPI EMP-01, a part of the score), so late checking costs
 * the person who did the work their point. Null: it does not wait.
 */
export function checkWords(
  row: { status: TaskStatus; due_at: string },
  now: Date,
): string | null {
  if (!REVIEW_STATUSES.includes(row.status)) return null;
  return new Date(row.due_at).getTime() > now.getTime()
    ? `Counts as closed in time only if it is approved by ${formatDateTime(row.due_at, { now })}.`
    : "Too late to count as closed in time.";
}

const inQuotes = (value: string) =>
  `"${value.replace(/["\\]/g, (sign) => `\\${sign}`)}"`;

/** "contains this text", with the signs that mean something to LIKE taken as they are. */
function contains(column: string, text: string): string {
  const plain = text.replace(/[%_\\]/g, (sign) => `\\${sign}`);
  return `${column}.ilike.${inQuotes(`%${plain}%`)}`;
}

/** The people whose name holds the text, as a PostgREST or-filter. */
export function peopleNamed(text: string): string {
  return [contains("full_name", text), contains("display_name", text)].join();
}

/** The LIKE pattern for one column. */
export function namePattern(text: string): string {
  return `%${text.replace(/[%_\\]/g, (sign) => `\\${sign}`)}%`;
}

/**
 * Search task, brand or person (P:1438), as a PostgREST or-filter on tasks.
 * Brands, people and departments come as the ids that their names gave.
 */
export function searchFilter(
  text: string,
  ids: {
    brands: readonly string[];
    people: readonly string[];
    departments: readonly string[];
  },
): string {
  const among = (column: string, list: readonly string[]) =>
    list.length > 0 ? [`${column}.in.(${list.join()})`] : [];
  return [
    contains("title", text),
    contains("key", text),
    ...among("brand_id", ids.brands),
    ...among("assignee_id", ids.people),
    ...among("department_id", ids.departments),
  ].join();
}
