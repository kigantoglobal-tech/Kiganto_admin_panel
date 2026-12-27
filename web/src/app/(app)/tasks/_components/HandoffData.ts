import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { OFFICE_CLOSES } from "../_lib/schema";

/**
 * Handoff reads for /handoffs (docs/02 F9, P1-T16), as the signed-in person:
 * RLS (handoffs_select: both departments, their managers, the Operations
 * Head, the Founder and the Business Head) decides every row.
 */

export interface DepartmentRef {
  id: string;
  name: string;
  lead: PersonEmbed | null;
}

export interface HandoffRow {
  id: string;
  status: EnumValue<"handoff_status">;
  due_on: string;
  accepted_at: string | null;
  notes_complete: boolean | null;
  decline_reason: string | null;
  created_at: string;
  from_department: DepartmentRef | null;
  to_department: DepartmentRef | null;
  /** Set while the brand itself is null: this person may not open it (G-10). */
  brand_id: string | null;
  brand: { id: string; slug: string; name: string } | null;
  /** Set while the task itself is null: it was made, and this person may not open it. */
  task_id: string | null;
  task: { id: string; key: string; title: string } | null;
  /** The Studio item handed over (P3-T08); the item itself is null when RLS hides it. */
  studio_item_id: string | null;
  studio_item: {
    id: string;
    title: string;
    stage: string;
    handover_ok: boolean | null;
  } | null;
  requested_by: PersonRef | null;
  accepted_by: PersonRef | null;
}

const COLUMNS =
  "id, status, due_on, accepted_at, notes_complete, decline_reason, created_at, " +
  `from_department:departments!handoffs_from_department_id_fkey(id, name, lead:people!departments_lead_person_id_fkey(${PERSON_EMBED})), ` +
  `to_department:departments!handoffs_to_department_id_fkey(id, name, lead:people!departments_lead_person_id_fkey(${PERSON_EMBED})), ` +
  "brand_id, brand:brands(id, slug, name), task_id, task:tasks(id, key, title), " +
  "studio_item_id, studio_item:studio_items(id, title, stage, handover_ok), " +
  `requested_by:people!handoffs_requested_by_fkey(${PERSON_EMBED}), ` +
  `accepted_by:people!handoffs_accepted_by_fkey(${PERSON_EMBED})`;

interface Raw extends Omit<HandoffRow, "requested_by" | "accepted_by"> {
  requested_by: PersonEmbed | null;
  accepted_by: PersonEmbed | null;
}

function toRow(raw: Raw): HandoffRow {
  return {
    ...raw,
    requested_by: person(raw.requested_by),
    accepted_by: person(raw.accepted_by),
  };
}

export type HandoffStatusFilter =
  "waiting" | "requested" | "accepted" | "declined" | "done" | "all";
export type HandoffSide = "all" | "incoming" | "outgoing";

export interface HandoffFilters {
  status: HandoffStatusFilter;
  side: HandoffSide;
}

export const HANDOFF_LIMIT = 200;

export async function loadHandoffs(
  filters: HandoffFilters,
): Promise<HandoffRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  let query = supabase.from("handoffs").select(COLUMNS);
  if (filters.status === "waiting")
    query = query.in("status", ["requested", "accepted"]);
  else if (filters.status !== "all") query = query.eq("status", filters.status);
  const myDepartment = me.department?.id ?? null;
  if (filters.side === "incoming") {
    if (!myDepartment) return [];
    query = query.eq("to_department_id", myDepartment);
  } else if (filters.side === "outgoing") {
    query = myDepartment
      ? query.or(
          `from_department_id.eq.${myDepartment},requested_by.eq.${me.person.id}`,
        )
      : query.eq("requested_by", me.person.id);
  }
  const { data, error } = await query
    .order("due_on", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(HANDOFF_LIMIT);
  if (error || !data) return null;
  return (data as unknown as Raw[]).map(toRow);
}

export async function loadHandoff(
  id: string,
): Promise<HandoffRow | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("handoffs")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data ? toRow(data as unknown as Raw) : null;
}

export interface HandoffTaskStart {
  /** The receiving department's people first, then everyone else. */
  team: { id: string; label: string }[];
  others: { id: string; label: string }[];
  title: string;
  /** The first remark on the handoff, which is where its brief is written. */
  brief: string;
  due: string;
}

/** What the task of a handoff starts with (docs/02 F9 step 2). Null when the people could not be read. */
export async function loadHandoffTaskStart(
  row: HandoffRow,
): Promise<HandoffTaskStart | null> {
  await requireMe();
  const supabase = await createClient();
  const [people, remark] = await Promise.all([
    supabase
      .from("people")
      .select("id, full_name, display_name, department_id")
      .in("employment_status", ["active", "onboarding", "notice"])
      .order("full_name")
      .limit(1000),
    supabase
      .from("thread_messages")
      .select("body, thread:threads!inner(anchor)")
      .eq("thread.anchor", `handoff:${row.id}`)
      .eq("kind", "message")
      .is("removed_at", null)
      .order("created_at", { ascending: true })
      .limit(1),
  ]);
  if (people.error || !people.data) return null;
  const option = (p: PersonEmbed) => ({
    id: p.id,
    label: p.display_name || p.full_name,
  });
  const home = row.to_department?.id;
  const from = row.from_department?.name ?? "another department";
  return {
    team: people.data.filter((p) => p.department_id === home).map(option),
    others: people.data.filter((p) => p.department_id !== home).map(option),
    title:
      `Handoff from ${from}${row.brand ? ` for ${row.brand.name}` : ""}`.slice(
        0,
        200,
      ),
    brief: (remark.data?.[0]?.body ?? "").slice(0, 2000),
    due: `${row.due_on}T${OFFICE_CLOSES}`,
  };
}

export function handoffLabel(
  row: Pick<HandoffRow, "from_department" | "to_department">,
): string {
  return `${row.from_department?.name ?? "A department"} to ${row.to_department?.name ?? "a department"}`;
}

export interface HandoffState {
  /** Requested and past the agreed date (docs/02 F9; P1-T13 handoff_not_accepted also counts working days). */
  overdue: boolean;
  /** Waiting for the receiving Team Lead. */
  waitingAcceptance: boolean;
  /** Who acts next. */
  nextOwner: string;
}

export function handoffState(row: HandoffRow, today: string): HandoffState {
  const waiting = row.status === "requested";
  const open = row.status === "requested" || row.status === "accepted";
  return {
    overdue: open && row.due_on < today,
    waitingAcceptance: waiting,
    nextOwner:
      row.status === "requested"
        ? (person(row.to_department?.lead)?.name ??
          `${row.to_department?.name ?? "The receiving"} Team Lead (none named)`)
        : row.status === "accepted"
          ? (row.accepted_by?.name ??
            `${row.to_department?.name ?? "The receiving"} team`)
          : "Nobody: closed",
  };
}
