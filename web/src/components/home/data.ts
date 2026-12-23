import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import {
  type BoardStatusRow,
  FINISHED_TASK_STATUSES,
  GRID_UNITS,
  type GridUnit,
  OPEN_ALERT_STATES,
  WAITING_APPROVAL_STATUSES,
} from "./model";

/**
 * Reads for the role home pages (P1-T19), as the signed-in person (G-04,
 * G-05): RLS decides every row, so a count is always "what you may see".
 * Only the tables, views and RPCs of P1-T13 (alerts), P1-T14 (tasks), P1-T15
 * (daily_update_board, daily_updates_public) and P1-T16 (blockers, handoffs,
 * decisions, through their own loaders) are read. `null` means the database
 * could not answer: the section says so, never 0 (G-10).
 *
 * Every loader calls requireMe() first (P1-T08); home-loaders.test.ts checks.
 */

export interface HomeTaskRow {
  id: string;
  key: string;
  title: string;
  status: EnumValue<"task_status">;
  due_at: string;
  assignee: string | null;
  brand: string | null;
}

interface TaskRaw {
  id: string;
  key: string;
  title: string;
  status: EnumValue<"task_status">;
  due_at: string;
  assignee: { full_name: string; display_name: string | null } | null;
  brand: { name: string } | null;
}

function toTask(row: TaskRaw): HomeTaskRow {
  return {
    id: row.id,
    key: row.key,
    title: row.title,
    status: row.status,
    due_at: row.due_at,
    assignee: row.assignee
      ? row.assignee.display_name || row.assignee.full_name
      : null,
    brand: row.brand?.name ?? null,
  };
}

const TASK_COLUMNS =
  "id, key, title, status, due_at, " +
  "assignee:people!tasks_assignee_id_fkey(full_name, display_name), brand:brands(name)";
const FINISHED = `(${FINISHED_TASK_STATUSES.join(",")})`;

/** How many of my own open tasks are read; more than this is said, not hidden. */
export const MY_TASK_LIMIT = 1000;
/** Rows a home list shows; the count beside it is the whole number. */
export const LIST_ROWS = 5;

/** role_profiles.home_page for a role (everyone reads role_profiles). undefined: no row. */
export async function loadHomePage(
  role: EnumValue<"app_role">,
): Promise<{ ok: true; value: string | undefined } | { ok: false }> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("role_profiles")
    .select("home_page")
    .eq("role", role)
    .maybeSingle();
  if (error) return { ok: false };
  return { ok: true, value: data?.home_page ?? undefined };
}

/** My open tasks (not approved, closed or cancelled), nearest due first. */
export async function loadMyTasks(): Promise<{
  rows: HomeTaskRow[];
  truncated: boolean;
} | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select(TASK_COLUMNS)
    .eq("assignee_id", me.person.id)
    .not("status", "in", FINISHED)
    .order("due_at", { ascending: true })
    .order("key", { ascending: true })
    .limit(MY_TASK_LIMIT);
  if (error || !data) return null;
  const rows = (data as unknown as TaskRaw[]).map(toTask);
  return { rows, truncated: rows.length >= MY_TASK_LIMIT };
}

export interface CountedList<T> {
  count: number;
  rows: T[];
}

/**
 * Someone else's tasks I can see (my scope, by RLS), as on /tasks?view=team:
 * overdue ones (not finished, due before now), and the review queue
 * (submitted or under review, as /tasks?view=review). Exact counts.
 */
export async function loadTeamTasks(now: Date): Promise<{
  overdue: CountedList<HomeTaskRow>;
  review: CountedList<HomeTaskRow>;
} | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const at = now.toISOString();
  const [overdue, review] = await Promise.all([
    supabase
      .from("tasks")
      .select(TASK_COLUMNS, { count: "exact" })
      .neq("assignee_id", me.person.id)
      .not("status", "in", FINISHED)
      .lt("due_at", at)
      .order("due_at", { ascending: true })
      .order("key", { ascending: true })
      .limit(LIST_ROWS),
    supabase
      .from("tasks")
      .select(TASK_COLUMNS, { count: "exact" })
      .neq("assignee_id", me.person.id)
      .in("status", [...WAITING_APPROVAL_STATUSES])
      .order("due_at", { ascending: true })
      .order("key", { ascending: true })
      .limit(LIST_ROWS),
  ]);
  if (overdue.error || review.error || overdue.count === null) return null;
  if (review.count === null) return null;
  return {
    overdue: {
      count: overdue.count,
      rows: ((overdue.data ?? []) as unknown as TaskRaw[]).map(toTask),
    },
    review: {
      count: review.count,
      rows: ((review.data ?? []) as unknown as TaskRaw[]).map(toTask),
    },
  };
}

// ---------------------------------------------------------------- alerts

export interface HomeAlertRow {
  id: string;
  rule_code: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  title: string;
  detail: string;
  link_path: string;
  link_query: string | null;
  first_seen_at: string;
  escalation_level: number | null;
}

const ALERT_COLUMNS =
  "id, rule_code, severity, state, title, detail, link_path, link_query, first_seen_at, escalation_level";
/** Enough for any real person; the count says when there are more. */
export const MY_ALERT_LIMIT = 500;

/** Alerts I own that still need someone (open, acknowledged or snoozed): the alert engine's rows (G-16). */
export async function loadMyAlerts(): Promise<{
  rows: HomeAlertRow[];
  truncated: boolean;
} | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("alerts")
    .select(ALERT_COLUMNS)
    .eq("owner_id", me.person.id)
    .in("state", [...OPEN_ALERT_STATES])
    .order("first_seen_at", { ascending: true })
    .limit(MY_ALERT_LIMIT);
  if (error || !data) return null;
  const rows = data as unknown as HomeAlertRow[];
  return { rows, truncated: rows.length >= MY_ALERT_LIMIT };
}

// ---------------------------------------------------------------- updates

export interface MyUpdateToday {
  /** Is a daily update asked of me (people.daily_update_required; Q-12 exemptions)? */
  required: boolean;
  /** Today's cell of public.daily_update_board, or null when the board has none for me (not due). */
  status: string | null;
  /** Today's update, if one exists (draft or submitted), for its remark badge. */
  update: {
    id: string;
    submitted_at: string | null;
    is_late: boolean | null;
  } | null;
}

export async function loadMyUpdateToday(
  today: string,
): Promise<MyUpdateToday | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [person, board, update] = await Promise.all([
    supabase
      .from("people")
      .select("daily_update_required")
      .eq("id", me.person.id)
      .maybeSingle(),
    supabase.rpc("daily_update_board", { p_from: today, p_to: today }),
    supabase
      .from("daily_updates_public")
      .select("id, submitted_at, is_late")
      .eq("person_id", me.person.id)
      .eq("work_date", today)
      .maybeSingle(),
  ]);
  if (person.error || board.error || update.error) return null;
  const mine = ((board.data ?? []) as BoardStatusRow[]).find(
    (row) => row.person_id === me.person.id && row.day === today,
  );
  return {
    required: person.data?.daily_update_required !== false,
    status: mine?.status ?? null,
    update: update.data?.id
      ? {
          id: update.data.id,
          submitted_at: update.data.submitted_at ?? null,
          is_late: update.data.is_late ?? null,
        }
      : null,
  };
}

/** The update board I can see (public.daily_update_board, P1-T15) for the last 7 days to today. */
export async function loadBoardRows(
  from: string,
  to: string,
): Promise<BoardStatusRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("daily_update_board", {
    p_from: from,
    p_to: to,
  });
  if (error) return null;
  return ((data ?? []) as BoardStatusRow[]).map((row) => ({
    person_id: row.person_id,
    day: row.day,
    status: row.status,
  }));
}

// ---------------------------------------------------------------- units

export interface UnitCard {
  code: GridUnit;
  name: string;
  tagline: string | null;
  /** Not finished and due before now, in the unit (tasks.unit_id). */
  overdueTasks: number;
  /** Open alerts whose department is in the unit, by severity. */
  alerts: Record<EnumValue<"severity">, number>;
}

/** Rows read for the unit counts; past this the grid says the counts are incomplete. */
export const GRID_ROW_LIMIT = 5000;

/**
 * The Founder and Business Head grid (docs/04 §2): the four units, with the
 * work counts that exist today (overdue tasks, open alerts by severity).
 * Health, pipeline, revenue booked and the KPI scorecards come with P4 and
 * are shown as not available yet, never as a number.
 */
export async function loadUnitGrid(now: Date): Promise<{
  units: UnitCard[];
  /** Open alerts with no department, or a department outside the four units. */
  alertsOutsideUnits: number;
  truncated: boolean;
} | null> {
  await requireMe();
  const supabase = await createClient();
  const [units, tasks, alerts] = await Promise.all([
    supabase
      .from("business_units")
      .select("id, code, name, tagline, sort")
      .in("code", [...GRID_UNITS])
      .order("sort", { ascending: true }),
    supabase
      .from("tasks")
      .select("unit_id")
      .not("status", "in", FINISHED)
      .lt("due_at", now.toISOString())
      .limit(GRID_ROW_LIMIT),
    supabase
      .from("alerts")
      .select("severity, department:departments(unit_id)")
      .in("state", [...OPEN_ALERT_STATES])
      .limit(GRID_ROW_LIMIT),
  ]);
  if (units.error || tasks.error || alerts.error) return null;
  const byId = new Map<string, UnitCard>();
  const cards: UnitCard[] = [];
  for (const unit of units.data ?? []) {
    const card: UnitCard = {
      code: unit.code as GridUnit,
      name: unit.name,
      tagline: unit.tagline ?? null,
      overdueTasks: 0,
      alerts: { critical: 0, high: 0, medium: 0, low: 0 },
    };
    byId.set(unit.id, card);
    cards.push(card);
  }
  for (const task of tasks.data ?? []) {
    const card = task.unit_id ? byId.get(task.unit_id) : undefined;
    if (card) card.overdueTasks += 1;
  }
  let outside = 0;
  for (const alert of (alerts.data ?? []) as unknown as {
    severity: EnumValue<"severity">;
    department: { unit_id: string } | null;
  }[]) {
    const card = alert.department
      ? byId.get(alert.department.unit_id)
      : undefined;
    if (card && alert.severity in card.alerts) card.alerts[alert.severity] += 1;
    else outside += 1;
  }
  return {
    units: cards,
    alertsOutsideUnits: outside,
    truncated:
      (tasks.data ?? []).length >= GRID_ROW_LIMIT ||
      (alerts.data ?? []).length >= GRID_ROW_LIMIT,
  };
}
