import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import type { KpiRow } from "@/app/(app)/kpis/_lib/model";
import {
  type BoardStatusRow,
  FINISHED_TASK_STATUSES,
  OPEN_ALERT_STATES,
  WAITING_APPROVAL_STATUSES,
} from "./model";
import type { TileId } from "./tiles";

/**
 * Reads for the role home pages (P1-T19), as the signed-in person (G-04,
 * G-05): RLS decides every row, so a count is always "what you may see".
 * Only the tables, views and RPCs of P1-T13 (alerts), P1-T14 (tasks), P1-T15
 * (daily_update_board, daily_updates_public) and P1-T16 (blockers, handoffs,
 * decisions, through their own loaders) are read. `null` means the database
 * could not answer: the section says so, never 0 (G-10).
 *
 * Every loader calls requireMe() first (P1-T08); home.test.tsx checks.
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

// ---------------------------------------------------------------- numbers and their records (P4-T10)

export interface TileNumbers {
  n: number;
  /** Paise or percent; null when no record has one. */
  amount: number | null;
  /** Records without their amount or reading: said, never a 0 (G-10). */
  missing: number;
  /** When the one that waits longest began, or is due. */
  oldest: string | null;
}
export type TileAnswer = TileNumbers & { keys: Record<string, TileNumbers> };

export interface HomeRecord {
  type: string;
  id: string;
  key: string | null;
  at: string | null;
  amount: number | null;
  missing: boolean;
  who: string | null;
  label: string | null;
  path: string | null;
}

export interface HomePlace {
  id: string;
  code: string;
  name: string;
  tagline?: string | null;
}

export interface SectionAnswer {
  /** A tile that is not the person's, or waits for its module, is not here. */
  tiles: Partial<Record<TileId, TileAnswer>>;
  rows: HomeRecord[];
  units: HomePlace[] | null;
  departments: HomePlace[] | null;
}

export interface RecordsAnswer {
  total: number;
  amount: number | null;
  missing: number;
  from: number;
  rows: HomeRecord[];
}
export const RECORDS_PER_PAGE = 25;

export interface HomeKpi {
  scope: "unit" | "department" | "company";
  scope_code: string | null;
  scope_id: string | null;
  code: string;
  name: string;
  /** A row of the scorecard; null when nothing was measured yet. */
  kpi: KpiRow | null;
}

/**
 * The functions of 20261226100000_33_home.sql, newer than the generated types.
 * TODO: call supabase.rpc directly once database.ts is regenerated.
 */
async function homeRpc<T>(
  name: "home_section" | "home_records" | "home_kpis",
  args: Record<string, unknown>,
): Promise<{ ok: true; data: T | null } | { ok: false }> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name as never, args as never);
  return error ? { ok: false } : { ok: true, data: data as T | null };
}

/** One section: its numbers, and the first rows of one of its lists. null: it could not be read. */
export async function loadSection(
  tiles: readonly TileId[],
  list?: { tile: TileId; key?: string; rows?: number },
): Promise<SectionAnswer | null> {
  await requireMe();
  const answer = await homeRpc<SectionAnswer>("home_section", {
    p_tiles: [...tiles],
    p_list: list?.tile ?? null,
    p_key: list?.key ?? null,
    p_rows: list?.rows ?? LIST_ROWS,
  });
  return answer.ok ? answer.data : null;
}

/** A page of the records behind a number; "none" when the number is not the person's. null: it could not be read. */
export async function loadRecords(
  tile: TileId,
  key: string | null,
  from: number,
): Promise<RecordsAnswer | "none" | null> {
  await requireMe();
  const answer = await homeRpc<RecordsAnswer>("home_records", {
    p_tile: tile,
    p_key: key,
    p_from: from,
    p_limit: RECORDS_PER_PAGE,
  });
  if (!answer.ok) return null;
  return answer.data ?? "none";
}

/** Some KPIs of several scorecards; only those the person may open come back. null: they could not be read. */
export async function loadKpis(
  wanted: readonly { scope: "unit" | "department"; of: string; code: string }[],
): Promise<HomeKpi[] | null> {
  await requireMe();
  const answer = await homeRpc<HomeKpi[]>("home_kpis", { p_wanted: wanted });
  return answer.ok ? (answer.data ?? []) : null;
}
