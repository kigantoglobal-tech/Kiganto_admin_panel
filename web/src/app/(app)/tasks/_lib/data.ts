import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import type { Sort } from "@/lib/sort";
import { readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import { adAsked, loadAdNames } from "../_components/HandoffData";
import {
  DONE_STATUSES,
  namePattern,
  peopleNamed,
  REVIEW_STATUSES,
  searchFilter,
  TASK_SORTS,
  type TaskShow,
  type TaskSort,
  type TaskView,
} from "./list";
import type { TaskStatus } from "./moves";

/**
 * Task reads for /tasks and /tasks/[key], as the signed-in person: RLS
 * (tasks_select, task_events_select, reviews_select) decides every row, so
 * a task the person may not see is simply not found (G-04). Null means the
 * database could not answer (the page shows the error state).
 */

export interface PersonRef {
  id: string;
  name: string;
}

export interface TaskListRow {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  priority: EnumValue<"priority">;
  effort: EnumValue<"effort">;
  due_at: string;
  assignee: PersonRef | null;
  reviewer: PersonRef | null;
  /** The brand's id; set while its name is null means the viewer may not read the brand (G-10). */
  brand_id: string | null;
  brand: string | null;
  department: string | null;
}

export interface TaskDetail extends TaskListRow {
  description: string | null;
  acceptance_criteria: string | null;
  assigned_by: string;
  assigner: PersonRef | null;
  /** The signed-in person checks the assignee's work, and changes nothing else on it (Q-48). */
  checks?: boolean;
  /** The Head of Sales changes it: they gave it, or it is one of their people's (Q-50). */
  heads?: boolean;
  assignee_id: string;
  reviewer_id: string | null;
  acknowledged_at: string | null;
  started_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  closed_at: string | null;
  first_pass: boolean | null;
  deliverable_url: string | null;
  blocked_reason: string | null;
  blocked_needed_from: PersonRef | null;
  cancelled_reason: string | null;
  source: EnumValue<"task_source"> | null;
  /** The remark, alert or decision it was made from. */
  source_ref?: string | null;
  project_id: string | null;
  project: { code: string; name: string } | null;
  sow_item_id: string | null;
  /** null while sow_item_id is set: the viewer may not read the SOW (G-10). */
  sow_item: { deliverable: string } | null;
  created_at: string;
}

export interface TaskEventRow {
  id: string;
  kind: string;
  from_value: string | null;
  to_value: string | null;
  at: string;
  note: string | null;
  actor: PersonRef | null;
}

export interface TaskReviewRow {
  id: string;
  round: number;
  decision: EnumValue<"review_decision">;
  score: number | null;
  note: string | null;
  decided_at: string;
  reviewer: PersonRef | null;
}

interface PersonEmbed {
  id: string;
  full_name: string;
  display_name: string | null;
}

function person(value: PersonEmbed | null | undefined): PersonRef | null {
  if (!value) return null;
  return { id: value.id, name: value.display_name || value.full_name };
}

const LIST_COLUMNS =
  "id, key, title, status, priority, effort, due_at, assignee_id, reviewer_id, brand_id, " +
  "assignee:people!tasks_assignee_id_fkey(id, full_name, display_name), " +
  "reviewer:people!tasks_reviewer_id_fkey(id, full_name, display_name), " +
  "brand:brands(name), department:departments(name)";

/** How many tasks a list shows (nearest due first). */
export const LIST_LIMIT = 200;

const DONE = `(${DONE_STATUSES.join(",")})`;

/** What a list of tasks is narrowed to. */
export interface TaskFilters {
  brand: string | null;
  person: string | null;
  /** From loadTaskSearch. */
  search: string | null;
}
const NO_FILTERS: TaskFilters = { brand: null, person: null, search: null };

/** How many brands, people or departments one search takes: their ids stand in the address of the request. */
const NAMES_LIMIT = 60;

/**
 * What a typed text looks for: in the key and the title of a task, and in the
 * names of its brand, assignee and department. Only names the person can read
 * count (RLS). `cut`: more names hold the text than one search takes.
 */
export async function loadTaskSearch(
  text: string,
): Promise<{ filter: string; cut: boolean } | null> {
  await requireMe();
  const supabase = await createClient();
  const [brands, people, departments] = await Promise.all([
    supabase
      .from("brands")
      .select("id")
      .ilike("name", namePattern(text))
      .order("name")
      .limit(NAMES_LIMIT),
    supabase
      .from("people")
      .select("id")
      .or(peopleNamed(text))
      .order("full_name")
      .limit(NAMES_LIMIT),
    supabase.from("departments").select("id").ilike("name", namePattern(text)),
  ]);
  if (brands.error || people.error || departments.error) return null;
  const ids = (rows: { id: string }[] | null) =>
    (rows ?? []).map((row) => row.id);
  return {
    filter: searchFilter(text, {
      brands: ids(brands.data),
      people: ids(people.data),
      departments: ids(departments.data),
    }),
    cut: [brands.data, people.data].some(
      (rows) => (rows ?? []).length >= NAMES_LIMIT,
    ),
  };
}

/** The part of a query on tasks that this file narrows. */
interface Narrowed<Q> {
  eq(column: string, value: string): Q;
  neq(column: string, value: string): Q;
  in(column: string, values: readonly string[]): Q;
  not(column: string, operator: string, value: string): Q;
  lt(column: string, value: string): Q;
  or(filters: string): Q;
}

/**
 * - mine: tasks assigned to me; team: tasks I can see that are someone else's
 *   (Team Leads and above see their scope);
 * - open: not approved, closed or cancelled; overdue: open and due before now;
 *   review: submitted or under review; done: the rest.
 */
function narrow<Q extends Narrowed<Q>>(
  start: Q,
  meId: string,
  view: TaskView,
  show: TaskShow,
  { brand, person: assignee, search }: TaskFilters,
  now: Date = new Date(),
): Q {
  let query =
    view === "mine"
      ? start.eq("assignee_id", meId)
      : start.neq("assignee_id", meId);
  if (show === "open" || show === "overdue")
    query = query.not("status", "in", DONE);
  if (show === "overdue") query = query.lt("due_at", now.toISOString());
  if (show === "blocked") query = query.eq("status", "blocked");
  if (show === "review") query = query.in("status", REVIEW_STATUSES);
  if (show === "done") query = query.in("status", DONE_STATUSES);
  if (brand) query = query.eq("brand_id", brand);
  if (assignee && view === "team") query = query.eq("assignee_id", assignee);
  return search ? query.or(search) : query;
}

export async function loadTaskList(
  view: TaskView,
  show: TaskShow,
  filters: TaskFilters = NO_FILTERS,
  sort: Sort<TaskSort> | null = null,
  now?: Date,
): Promise<TaskListRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const query = narrow(
    supabase.from("tasks").select(LIST_COLUMNS) as unknown as ListQuery,
    me.person.id,
    view,
    show,
    filters,
    now,
  );
  // Nearest due first. With the done ones the list only grows at its end,
  // so then it is the end that is read, and turned round.
  const fromEnd = !sort && (show === "done" || show === "all");
  const { data, error } = await query
    .order(sort ? TASK_SORTS[sort.key] : "due_at", {
      ascending: sort ? !sort.down : !fromEnd,
    })
    .order("key", { ascending: !fromEnd })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  const rows = data.map(toListRow);
  return fromEnd ? rows.reverse() : rows;
}

interface ListQuery
  extends
    Narrowed<ListQuery>,
    PromiseLike<{ data: ListRowRaw[] | null; error: unknown }> {
  order(column: string, options: { ascending: boolean }): ListQuery;
  limit(count: number): ListQuery;
}

export type TaskTabCounts = Record<TaskShow, number>;

/** How many tasks each tab holds, with the same filters. Null when one could not be counted. */
export async function loadTaskCounts(
  view: TaskView,
  filters: TaskFilters = NO_FILTERS,
  now?: Date,
): Promise<TaskTabCounts | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const count = async (show: TaskShow) => {
    const answer = await narrow(
      supabase
        .from("tasks")
        .select("id", { count: "exact", head: true }) as unknown as CountQuery,
      me.person.id,
      view,
      show,
      filters,
      now,
    );
    return answer.error ? null : answer.count;
  };
  const [open, overdue, blocked, review, done] = await Promise.all(
    (["open", "overdue", "blocked", "review", "done"] as const).map(count),
  );
  if (
    open === null ||
    overdue === null ||
    blocked === null ||
    review === null ||
    done === null
  )
    return null;
  return { open, overdue, blocked, review, done, all: open + done };
}

interface CountQuery
  extends
    Narrowed<CountQuery>,
    PromiseLike<{ count: number | null; error: unknown }> {}

interface ListRowRaw {
  id: string;
  key: string;
  title: string;
  status: TaskStatus;
  priority: EnumValue<"priority">;
  effort: EnumValue<"effort">;
  due_at: string;
  assignee: PersonEmbed | null;
  reviewer: PersonEmbed | null;
  brand_id: string | null;
  brand: { name: string } | null;
  department: { name: string } | null;
}

function toListRow(row: ListRowRaw): TaskListRow {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    status: row.status,
    priority: row.priority,
    effort: row.effort,
    due_at: row.due_at,
    assignee: person(row.assignee),
    reviewer: person(row.reviewer),
    brand_id: row.brand_id ?? null,
    brand: row.brand?.name ?? null,
    department: row.department?.name ?? null,
  };
}

interface DetailRaw extends ListRowRaw {
  description: string | null;
  acceptance_criteria: string | null;
  assigned_by: string;
  assigner: PersonEmbed | null;
  assignee_id: string;
  reviewer_id: string | null;
  acknowledged_at: string | null;
  started_at: string | null;
  submitted_at: string | null;
  reviewed_at: string | null;
  approved_at: string | null;
  closed_at: string | null;
  first_pass: boolean | null;
  deliverable_url: string | null;
  blocked_reason: string | null;
  blocked_by: PersonEmbed | null;
  cancelled_reason: string | null;
  source: EnumValue<"task_source"> | null;
  /** The remark, alert or decision it was made from. */
  source_ref?: string | null;
  project_id: string | null;
  project: { code: string; name: string } | null;
  sow_item_id: string | null;
  sow_item: { deliverable: string } | null;
  created_at: string;
}

export type TaskLoad =
  | {
      state: "found";
      task: TaskDetail;
      events: TaskEventRow[];
      reviews: TaskReviewRow[];
    }
  | { state: "missing" }
  | { state: "error" };

/** A task by key with its history and reviews. "missing" covers both "no such task" and "not yours to see". */
export async function loadTask(key: string): Promise<TaskLoad> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select(
      `${LIST_COLUMNS}, description, acceptance_criteria, assigned_by, acknowledged_at, started_at, ` +
        "submitted_at, reviewed_at, approved_at, closed_at, first_pass, deliverable_url, blocked_reason, " +
        "cancelled_reason, source, source_ref, created_at, project_id, sow_item_id, sow_item:sow_items(deliverable), " +
        "assigner:people!tasks_assigned_by_fkey(id, full_name, display_name), " +
        "blocked_by:people!tasks_blocked_needed_from_fkey(id, full_name, display_name), " +
        "project:projects(code, name)",
    )
    .eq("key", key)
    .maybeSingle();
  if (error) return { state: "error" };
  if (!data) return { state: "missing" };
  const raw = data as unknown as DetailRaw;

  const [events, reviews, checks, heads] = await Promise.all([
    readAll((from, to) =>
      supabase
        .from("task_events")
        .select(
          "id, kind, from_value, to_value, at, note, actor:people!task_events_actor_id_fkey(id, full_name, display_name)",
        )
        .eq("task_id", raw.id)
        .order("at", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("reviews")
      .select(
        "id, round, decision, score, note, decided_at, reviewer:people!reviews_reviewer_id_fkey(id, full_name, display_name)",
      )
      .eq("record_type", "task")
      .eq("record_id", raw.id)
      .order("round", { ascending: true }),
    supabase.rpc("can_check_task" as never, { p_task_id: raw.id } as never),
    me.role === "sales_head"
      ? supabase.rpc("can_head_task" as never, { p_task_id: raw.id } as never)
      : { data: false, error: null },
  ]);
  if (!events || reviews.error || checks.error || heads.error)
    return { state: "error" };

  return {
    state: "found",
    task: {
      ...toListRow(raw),
      description: raw.description,
      acceptance_criteria: raw.acceptance_criteria,
      assigned_by: raw.assigned_by,
      assigner: person(raw.assigner),
      assignee_id: raw.assignee_id,
      reviewer_id: raw.reviewer_id,
      checks: (checks.data as unknown) === true,
      heads: (heads.data as unknown) === true,
      acknowledged_at: raw.acknowledged_at,
      started_at: raw.started_at,
      submitted_at: raw.submitted_at,
      reviewed_at: raw.reviewed_at,
      approved_at: raw.approved_at,
      closed_at: raw.closed_at,
      first_pass: raw.first_pass,
      deliverable_url: raw.deliverable_url,
      blocked_reason: raw.blocked_reason,
      blocked_needed_from: person(raw.blocked_by),
      cancelled_reason: raw.cancelled_reason,
      source: raw.source,
      source_ref: raw.source_ref ?? null,
      project_id: raw.project_id ?? null,
      project: raw.project,
      sow_item_id: raw.sow_item_id ?? null,
      sow_item: raw.sow_item ?? null,
      created_at: raw.created_at,
    },
    events: (
      events.rows as unknown as (Omit<TaskEventRow, "actor"> & {
        actor: PersonEmbed | null;
      })[]
    ).map((row) => ({ ...row, actor: person(row.actor) })),
    reviews: (
      (reviews.data ?? []) as unknown as (Omit<TaskReviewRow, "reviewer"> & {
        reviewer: PersonEmbed | null;
      })[]
    ).map((row) => ({ ...row, reviewer: person(row.reviewer) })),
  };
}

export interface Option {
  id: string;
  label: string;
}

/** A line of a brand's signed SOW that work can name (P2-T04). */
export interface SowLineOption extends Option {
  brandId: string;
}

/**
 * The SOW lines work can name, of one brand or of every brand whose SOW the
 * person can see (public.sow_lines_to_link). Null when they could not be
 * read: the forms say so, and still work.
 */
export async function loadSowLines(
  brandId?: string,
): Promise<SowLineOption[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("sow_lines_to_link", {
    p_brand_id: brandId ?? null,
  });
  if (error || !Array.isArray(data)) return null;
  return (
    data as {
      id: string;
      brand_id: string;
      deliverable: string;
      service: string;
      quantity_per_month: number | null;
    }[]
  ).map((row) => ({
    id: row.id,
    brandId: row.brand_id,
    label: `${row.deliverable} (${row.service}${row.quantity_per_month === null ? "" : `, ${row.quantity_per_month} a month`})`,
  }));
}

/** Whether the person may change this task's fields (public.can_edit_task). */
export async function mayEditTask(taskId: string): Promise<boolean> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase.rpc("can_edit_task", { p_task_id: taskId });
  return data === true;
}

/** What the person may change on a task (public.task_edit_rights): the guards decide every save. */
export type TaskRights = "all" | "details" | "hand_on" | "none";

export interface TaskEdit {
  rights: TaskRights;
  /** For the Head of Sales: the work was handed in once, so its person and due time stay for good (Q-50). */
  stays?: boolean;
  /** What stands in the way of the assignee, for whoever can give the task to somebody else. */
  assignee: "left" | "no_client" | null;
}

export async function loadTaskEdit(task: {
  id: string;
  assignee_id: string;
}): Promise<TaskEdit> {
  const me = await requireMe();
  const supabase = await createClient();
  const [rights, lacks, person, stays] = await Promise.all([
    supabase.rpc("task_edit_rights", { p_task_id: task.id }),
    supabase.rpc("task_assignee_lacks_client", { p_task_id: task.id }),
    supabase
      .from("people")
      .select("employment_status")
      .eq("id", task.assignee_id)
      .maybeSingle(),
    me.role === "sales_head"
      ? supabase.rpc(
          "task_stays_with_person" as never,
          { p_task_id: task.id } as never,
        )
      : { data: false },
  ]);
  const found = rights.data as unknown;
  const may: TaskRights =
    found === "all" || found === "details" || found === "hand_on"
      ? found
      : "none";
  return {
    rights: may,
    stays: (stays.data as unknown) === true,
    assignee:
      may !== "all" && may !== "hand_on"
        ? null
        : person.data?.employment_status === "exited"
          ? "left"
          : (lacks.data as unknown) === true
            ? "no_client"
            : null,
  };
}

/** The handoff the task was made for and the decision it follows from, when the person may read them. */
export async function loadTaskOrigin(task: {
  id: string;
  source: string | null;
  source_ref?: string | null;
}): Promise<{
  handoff: { id: string; label: string } | null;
  decision: { id: string; title: string } | null;
}> {
  await requireMe();
  const supabase = await createClient();
  const [handoff, decision] = await Promise.all([
    supabase
      .from("handoffs")
      .select(
        "id, brand_id, ad_creative_id, from_department:departments!handoffs_from_department_id_fkey(name), " +
          "to_department:departments!handoffs_to_department_id_fkey(name)",
      )
      .eq("task_id", task.id)
      .limit(1)
      .maybeSingle(),
    task.source === "decision" && task.source_ref
      ? supabase
          .from("decisions")
          .select("id, title")
          .eq("id", task.source_ref)
          .maybeSingle()
      : { data: null },
  ]);
  const from = handoff.data as unknown as {
    id: string;
    brand_id: string | null;
    ad_creative_id: string | null;
    from_department: { name: string } | null;
    to_department: { name: string } | null;
  } | null;
  const ad =
    from?.ad_creative_id &&
    adAsked({
      id: from.ad_creative_id,
      name: (await loadAdNames(supabase, [from])).get(from.id) ?? null,
    });
  return {
    handoff: from
      ? {
          id: from.id,
          label: `${from.from_department?.name ?? "A department"} to ${from.to_department?.name ?? "a department"}${ad ? `, ${ad.charAt(0).toLowerCase()}${ad.slice(1)}` : ""}`,
        }
      : null,
    decision: decision.data,
  };
}

/** A project work can be filed on; one of a brand only with that brand (can_write_task). */
export interface ProjectOption extends Option {
  brandId: string | null;
}

/** The projects the person can see that still run. Null when they could not be read. */
export async function loadProjectOptions(): Promise<ProjectOption[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select("id, code, name, brand_id")
    .not("status", "in", "(done,cancelled)")
    .order("name")
    .limit(1000);
  if (error || !data) return null;
  return data.map((row) => ({
    id: row.id,
    label: `${row.name} (${row.code})`,
    brandId: row.brand_id,
  }));
}

/** What the filters of a list offer: the brands and, for other people's tasks, the people one can see. */
export async function loadTaskFilterOptions(
  view: TaskView,
): Promise<{ brands: Option[]; people: Option[] } | null> {
  await requireMe();
  const supabase = await createClient();
  const [brands, people] = await Promise.all([
    supabase.from("brands").select("id, name").order("name").limit(1000),
    view === "mine"
      ? null
      : supabase
          .from("people")
          .select("id, full_name, display_name")
          .in("employment_status", ["active", "onboarding", "notice"])
          .order("full_name")
          .limit(1000),
  ]);
  if (brands.error || people?.error) return null;
  return {
    brands: (brands.data ?? []).map((row) => ({ id: row.id, label: row.name })),
    people: (people?.data ?? []).map((row) => ({
      id: row.id,
      label: row.display_name || row.full_name,
    })),
  };
}

export interface PersonOption extends Option {
  departmentId?: string | null;
  unitId?: string | null;
}

/** With its branch: whoever has no department gets a task in one of their branch. */
export interface DepartmentOption extends Option {
  unitId?: string | null;
}

export interface FormOptions {
  departments: DepartmentOption[];
  people: PersonOption[];
  brands: Option[];
}

/** Choices for the new-task form and the blocked prompt, as RLS shows them. */
export async function loadFormOptions(): Promise<FormOptions | null> {
  await requireMe();
  const supabase = await createClient();
  const [departments, people, brands] = await Promise.all([
    supabase.from("departments").select("id, code, name, unit_id"),
    supabase
      .from("people")
      .select("id, full_name, display_name, department_id, unit_id")
      .in("employment_status", ["active", "onboarding", "notice"])
      .order("full_name")
      .limit(1000),
    supabase.from("brands").select("id, name").order("name").limit(1000),
  ]);
  if (departments.error || people.error || brands.error) return null;
  return {
    departments: inMenuOrder(departments.data ?? []).map((row) => ({
      id: row.id,
      label: row.name,
      unitId: row.unit_id,
    })),
    people: (people.data ?? []).map((row) => ({
      id: row.id,
      label: row.display_name || row.full_name,
      departmentId: row.department_id,
      unitId: row.unit_id,
    })),
    brands: (brands.data ?? []).map((row) => ({ id: row.id, label: row.name })),
  };
}

/** Names for the person ids in assignee and reviewer events (people the reader can see). */
export async function loadPeopleNames(
  ids: readonly string[],
): Promise<Map<string, string>> {
  await requireMe();
  const unique = [...new Set(ids)].filter((value) =>
    /^[0-9a-f-]{36}$/i.test(value),
  );
  const names = new Map<string, string>();
  if (unique.length === 0) return names;
  const supabase = await createClient();
  const { data } = await supabase
    .from("people")
    .select("id, full_name, display_name")
    .in("id", unique);
  for (const row of data ?? []) {
    names.set(row.id, row.display_name || row.full_name);
  }
  return names;
}
