import { requireMe } from "@/lib/auth/require-me";
import { formatTime } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import type { BoardRow } from "./board";
import type { TimeChoices, TimeLine } from "./lines";
import { type DeptField, parseDeptFields } from "./schema";

/**
 * Reads for /updates and /updates/weekly, as the signed-in person (G-04,
 * G-05): RLS, the column grants and the security-invoker boards decide every
 * row. Content comes only from daily_updates_public, which shows it to the
 * author, their line, the Founder and the Business Head; HR reads status only
 * (docs/04 §6). `null` means the database could not answer (error state);
 * an update the person may not read is simply not found.
 */

export interface UpdateContent {
  id: string;
  person_id: string;
  work_date: string;
  completed: string | null;
  in_progress: string | null;
  pending: string | null;
  blocker: string | null;
  no_blocker: boolean | null;
  next_step: string | null;
  dept_fields: Record<string, unknown> | null;
  submitted_at: string | null;
  is_late: boolean | null;
}

const CONTENT =
  "id, person_id, work_date, completed, in_progress, pending, blocker, no_blocker, next_step, dept_fields, submitted_at, is_late";

function asContent(row: Record<string, unknown>): UpdateContent {
  const fields = row.dept_fields;
  return {
    id: String(row.id),
    person_id: String(row.person_id),
    work_date: String(row.work_date),
    completed: (row.completed as string | null) ?? null,
    in_progress: (row.in_progress as string | null) ?? null,
    pending: (row.pending as string | null) ?? null,
    blocker: (row.blocker as string | null) ?? null,
    no_blocker: (row.no_blocker as boolean | null) ?? null,
    next_step: (row.next_step as string | null) ?? null,
    dept_fields:
      fields && typeof fields === "object" && !Array.isArray(fields)
        ? (fields as Record<string, unknown>)
        : null,
    submitted_at: (row.submitted_at as string | null) ?? null,
    is_late: (row.is_late as boolean | null) ?? null,
  };
}

export type Loaded<T> = { ok: true; value: T } | { ok: false };

export interface MyUpdate {
  /** null: there is none for that day yet. */
  update: UpdateContent | null;
  /** The version of the update and its lines, for the save. */
  version: string | null;
  lines: TimeLine[];
  choices: TimeChoices;
}

/** My update for a day with its time lines, and what I may log time to: one read, so they belong together. */
export async function loadMyUpdate(day: string): Promise<Loaded<MyUpdate>> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("my_daily_update", {
    p_day: day,
  });
  if (error || !data) return { ok: false };
  const { update, version, lines, tasks, brands } = data as unknown as {
    update: Record<string, unknown> | null;
    version: string | null;
    lines: TimeLine[];
  } & TimeChoices;
  return {
    ok: true,
    value: {
      update: update ? asContent(update) : null,
      version,
      lines,
      choices: { tasks, brands },
    },
  };
}

export interface UpdateDetail extends UpdateContent {
  person_name: string;
  /** null: they could not be loaded. */
  lines: TimeLine[] | null;
}

/** A line as the table gives it; a task or a client the reader may not open is null. */
type LineRow = Pick<TimeLine, "id" | "task_id" | "brand_id" | "hours"> & {
  task: { key: string; title: string } | null;
  brand: { name: string } | null;
};

/**
 * One update with its author's name, if the person may read its content.
 * A row with no content (HR, or not in the line) reads as not found.
 */
export async function loadUpdate(
  id: string,
): Promise<Loaded<UpdateDetail | null>> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("daily_updates_public")
    .select(CONTENT)
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false };
  if (!data) return { ok: true, value: null };
  // daily_updates_public also gives HR the row, with the content empty: that
  // is status, not the update. The database's content check decides
  // (can_see_daily_update: the author, their line, Founder, Business Head).
  const { data: readable, error: checkError } = await supabase.rpc(
    "can_see_daily_update",
    { p_daily_update_id: id },
  );
  if (checkError) return { ok: false };
  if (readable !== true) return { ok: true, value: null };
  const content = asContent(data);
  const [{ data: person }, items] = await Promise.all([
    supabase
      .from("people")
      .select("display_name, full_name")
      .eq("id", content.person_id)
      .maybeSingle(),
    supabase
      .from("daily_update_items")
      .select(
        "id, task_id, brand_id, hours, task:tasks(key, title), brand:brands(name)",
      )
      .eq("daily_update_id", id)
      .is("removed_at", null)
      .order("created_at")
      .order("id"),
  ]);
  return {
    ok: true,
    value: {
      ...content,
      lines: items.data
        ? (items.data as unknown as LineRow[]).map(
            ({ task, brand, ...line }) => ({
              ...line,
              task_key: task?.key ?? null,
              task_title: task?.title ?? null,
              brand_name: brand?.name ?? null,
            }),
          )
        : null,
      person_name: person
        ? person.display_name || person.full_name
        : "Someone in your team",
    },
  };
}

/**
 * When the reminder of the daily update comes and when it is due (Q-11: one
 * update, two times), from settings, as people read a time: "12:30 pm". Null
 * when they could not be read: nothing is said then.
 */
export async function loadTimes(): Promise<{
  reminder: string;
  due: string;
} | null> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("key, value")
    .in("key", ["daily_update_reminder", "daily_update_cutoff"]);
  const time = (key: string) => {
    const value = data?.find((row) => row.key === key)?.value;
    return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
      ? formatTime(`2000-01-01T${value}:00+05:30`)
      : null;
  };
  const reminder = time("daily_update_reminder");
  const due = time("daily_update_cutoff");
  return reminder && due ? { reminder, due } : null;
}

/** The team view: public.daily_update_board (statuses decided in SQL, G-09). */
export async function loadBoard(
  from: string,
  to: string,
  departmentId: string | null = null,
): Promise<BoardRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("daily_update_board", {
    p_from: from,
    p_to: to,
    p_department_id: departmentId ?? undefined,
  });
  if (error) return null;
  return (data ?? []) as BoardRow[];
}

/** Does anyone report to me (people.manager_id)? Gives the team view to managers outside the lead roles. */
export async function hasReports(personId: string): Promise<boolean> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("people")
    .select("id")
    .eq("manager_id", personId)
    .neq("employment_status", "exited")
    .limit(1);
  return (data ?? []).length > 0;
}

/** Is a daily update required of me (people.daily_update_required; Q-12 exemptions)? */
export async function updateRequired(personId: string): Promise<boolean> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("people")
    .select("daily_update_required")
    .eq("id", personId)
    .maybeSingle();
  return data?.daily_update_required !== false;
}

/** My department's extra fields (departments.daily_update_fields). */
export async function loadDeptFields(
  departmentId: string | null,
): Promise<DeptField[]> {
  await requireMe();
  if (!departmentId) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("departments")
    .select("daily_update_fields")
    .eq("id", departmentId)
    .maybeSingle();
  return parseDeptFields(data?.daily_update_fields ?? null);
}

export interface Department {
  id: string;
  name: string;
}

/** Departments for the team view's filter (everyone signed in reads them). */
export async function loadDepartments(): Promise<Department[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("departments")
    .select("id, code, name")
    .limit(200);
  return inMenuOrder(data ?? []).map((d) => ({ id: d.id, name: d.name }));
}

// ---------------------------------------------------------------- weekly

export interface WeeklyRow {
  department_id: string;
  department_name: string;
  lead_id: string;
  lead_name: string;
  week_start: string;
  due_at: string;
  status: string;
  summary_id: string | null;
  submitted_at: string | null;
  is_late: boolean | null;
  can_write: boolean;
}

export async function loadWeeklyBoard(
  weeks: number,
): Promise<WeeklyRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("weekly_summary_board", {
    p_weeks: weeks,
  });
  if (error) return null;
  return (data ?? []) as WeeklyRow[];
}

export interface Summary {
  id: string;
  department_id: string;
  week_start: string;
  submitted_by: string | null;
  submitter: string | null;
  milestones: string | null;
  deliverables: string | null;
  client_issues: string | null;
  blockers: string | null;
  next_priorities: string | null;
  decisions_needed: string | null;
  submitted_at: string | null;
  is_late: boolean | null;
  updated_at: string;
}

const SUMMARY =
  "id, department_id, week_start, submitted_by, milestones, deliverables, client_issues, blockers, next_priorities, decisions_needed, submitted_at, is_late, updated_at";

async function withSubmitter(
  row: Omit<Summary, "submitter"> | null,
): Promise<Summary | null> {
  if (!row) return null;
  if (!row.submitted_by) return { ...row, submitter: null };
  const supabase = await createClient();
  const { data } = await supabase
    .from("people")
    .select("display_name, full_name")
    .eq("id", row.submitted_by)
    .maybeSingle();
  return {
    ...row,
    submitter: data ? data.display_name || data.full_name : null,
  };
}

export async function loadSummary(id: string): Promise<Loaded<Summary | null>> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("department_summaries")
    .select(SUMMARY)
    .eq("id", id)
    .maybeSingle();
  if (error) return { ok: false };
  return { ok: true, value: await withSubmitter(data) };
}

export async function loadSummaryFor(
  departmentId: string,
  weekStart: string,
): Promise<Loaded<Summary | null>> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("department_summaries")
    .select(SUMMARY)
    .eq("department_id", departmentId)
    .eq("week_start", weekStart)
    .maybeSingle();
  if (error) return { ok: false };
  return { ok: true, value: await withSubmitter(data) };
}
