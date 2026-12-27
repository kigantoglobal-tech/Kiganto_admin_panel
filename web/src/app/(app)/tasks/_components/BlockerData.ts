import {
  daysBetween,
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";

/**
 * Blocker reads for /blockers (P1-T16), as the signed-in person: RLS
 * (blockers_select: readers of the task or project, the raiser and owner)
 * decides every row. Null means the database could not answer.
 */

export interface BlockerRow {
  id: string;
  impact: string | null;
  status: EnumValue<"blocker_status">;
  severity: EnumValue<"severity">;
  required_by: string | null;
  review_on: string | null;
  next_action: string | null;
  resolved_at: string | null;
  created_at: string;
  /** The version: a save over a newer one is refused. */
  updated_at: string;
  task: {
    id: string;
    key: string;
    title: string;
    department_id: string;
  } | null;
  project: { id: string; code: string; name: string } | null;
  brand: { id: string; slug: string; name: string } | null;
  raised_by: PersonRef | null;
  owner: PersonRef | null;
  needed_from: PersonRef | null;
}

const COLUMNS =
  "id, impact, status, severity, required_by, review_on, next_action, resolved_at, created_at, updated_at, " +
  "task:tasks(id, key, title, department_id), project:projects(id, code, name), brand:brands(id, slug, name), " +
  `raised_by:people!blockers_raised_by_fkey(${PERSON_EMBED}), owner:people!blockers_owner_id_fkey(${PERSON_EMBED}), ` +
  `needed_from:people!blockers_needed_from_id_fkey(${PERSON_EMBED})`;

interface Raw extends Omit<BlockerRow, "raised_by" | "owner" | "needed_from"> {
  raised_by: PersonEmbed | null;
  owner: PersonEmbed | null;
  needed_from: PersonEmbed | null;
}

function toRow(raw: Raw): BlockerRow {
  return {
    ...raw,
    raised_by: person(raw.raised_by),
    owner: person(raw.owner),
    needed_from: person(raw.needed_from),
  };
}

export type BlockerStatusFilter = "open" | "resolved" | "cancelled" | "all";
export type BlockerStateFilter = "all" | "incomplete" | "overdue";

export interface BlockerFilters {
  status: BlockerStatusFilter;
  state: BlockerStateFilter;
  mine: boolean;
}

export const BLOCKER_LIMIT = 200;

export async function loadBlockers(
  filters: BlockerFilters,
  today: string,
): Promise<BlockerRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  let query = supabase.from("blockers").select(COLUMNS);
  if (filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.mine) {
    const id = me.person.id;
    query = query.or(
      `raised_by.eq.${id},owner_id.eq.${id},needed_from_id.eq.${id}`,
    );
  }
  // The state filter runs in the query, before the cap (QA D7); the exact
  // test below is the same as the page's state words.
  if (filters.state === "incomplete") {
    query = query
      .eq("status", "open")
      .or(
        "owner_id.is.null,review_on.is.null,next_action.is.null,next_action.match.^ *$",
      );
  }
  if (filters.state === "overdue") {
    query = query.eq("status", "open").lt("required_by", today);
  }
  const { data, error } = await query
    .order("created_at", { ascending: true })
    .limit(BLOCKER_LIMIT);
  if (error || !data) return null;
  const rows = (data as unknown as Raw[]).map(toRow);
  if (filters.state === "incomplete") {
    return rows.filter((row) => blockerState(row, today).missing.length > 0);
  }
  if (filters.state === "overdue") {
    return rows.filter((row) => blockerState(row, today).overdue);
  }
  return rows;
}

export async function loadBlocker(
  id: string,
): Promise<BlockerRow | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blockers")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data ? toRow(data as unknown as Raw) : null;
}

export interface BlockerState {
  /**
   * What P1-T13's blocker_unowned rule looks for on an open blocker: an owner,
   * a next action and a review date (docs/02 F8, spec blockers). The alert
   * itself is the engine's (G-16); this only names what is missing.
   */
  missing: ("owner" | "next action" | "review date")[];
  /** Open and past its needed-by date (IST). */
  overdue: boolean;
  /** Open and its review date is today or past. */
  reviewDue: boolean;
  /** Days open (IST), or days it took when resolved. */
  ageDays: number;
}

export function blockerState(
  row: Pick<
    BlockerRow,
    | "status"
    | "owner"
    | "next_action"
    | "review_on"
    | "required_by"
    | "created_at"
    | "resolved_at"
  >,
  today: string,
): BlockerState {
  const open = row.status === "open";
  const missing: BlockerState["missing"] = [];
  if (open) {
    if (!row.owner) missing.push("owner");
    // The alert rule's test: btrim (spaces only) of next_action is empty (QA D6).
    if (!row.next_action?.replace(/^ +| +$/g, "")) missing.push("next action");
    if (!row.review_on) missing.push("review date");
  }
  const created = istDateKey(row.created_at);
  const end = row.resolved_at ? istDateKey(row.resolved_at) : today;
  return {
    missing,
    overdue: open && !!row.required_by && row.required_by < today,
    reviewDue: open && !!row.review_on && row.review_on <= today,
    ageDays: Math.max(0, daysBetween(created, end)),
  };
}

export function blockerLabel(row: Pick<BlockerRow, "impact" | "task">): string {
  const what = row.impact?.trim() || "Blocker";
  return row.task ? `${row.task.key} · ${what}` : what;
}

/** Tasks a blocker can be raised on: open tasks the person reads (RLS), nearest due first. */
export async function loadBlockableTasks(): Promise<
  { id: string; label: string }[] | null
> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select("id, key, title")
    .not("status", "in", "(approved,closed,cancelled)")
    .order("due_at", { ascending: true })
    .limit(300);
  if (error || !data) return null;
  return data.map((row) => ({
    id: row.id,
    label: `${row.key} · ${row.title}`,
  }));
}
