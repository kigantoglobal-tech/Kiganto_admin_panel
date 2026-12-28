import { requireMe } from "@/lib/auth/require-me";
import type { AppRole, EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
  remarkKey,
  type RemarkKey,
} from "./registers";

/**
 * Decision register reads (docs/02 F22), as the signed-in person: RLS
 * (decisions_select: the Founder, the Business Head and the raiser) decides
 * every row.
 */

/** Who opens /decisions (docs/04 §3 "Decisions": RW for the top, raise for these roles). UI only. */
const DECISION_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
];

export function decisionsAccess(role: AppRole): "decide" | "raise" | "none" {
  if (role === "founder" || role === "business_head") return "decide";
  return DECISION_ROLES.includes(role) ? "raise" : "none";
}

export interface DecisionRow {
  id: string;
  title: string;
  context: string | null;
  options: string | null;
  recommendation: string | null;
  impact_if_delayed: string | null;
  required_by: string;
  status: EnumValue<"decision_status">;
  decision: string | null;
  decided_at: string | null;
  created_at: string;
  /** The version: a save over a newer one is refused. */
  updated_at: string;
  brand: { id: string; slug: string; name: string } | null;
  owner: PersonRef | null;
  decider: PersonRef | null;
}

const COLUMNS =
  "id, title, context, options, recommendation, impact_if_delayed, required_by, status, decision, decided_at, created_at, updated_at, " +
  "brand:brands(id, slug, name), " +
  `owner:people!decisions_owner_id_fkey(${PERSON_EMBED}), decider:people!decisions_decider_id_fkey(${PERSON_EMBED})`;

interface Raw extends Omit<DecisionRow, "owner" | "decider"> {
  owner: PersonEmbed | null;
  decider: PersonEmbed | null;
}

function toRow(raw: Raw): DecisionRow {
  return { ...raw, owner: person(raw.owner), decider: person(raw.decider) };
}

export type DecisionStatusFilter = EnumValue<"decision_status"> | "all";

export interface DecisionFilters {
  status: DecisionStatusFilter;
  /** "waiting on me" (decider) or "raised by me" (owner). */
  who: "all" | "decider" | "owner";
}

export const DECISION_LIMIT = 200;

export async function loadDecisions(
  filters: DecisionFilters,
): Promise<DecisionRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  let query = supabase.from("decisions").select(COLUMNS);
  if (filters.status !== "all") query = query.eq("status", filters.status);
  if (filters.who === "decider") query = query.eq("decider_id", me.person.id);
  if (filters.who === "owner") query = query.eq("owner_id", me.person.id);
  const { data, error } = await query
    .order("required_by", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(DECISION_LIMIT);
  if (error || !data) return null;
  return (data as unknown as Raw[]).map(toRow);
}

export async function loadDecision(
  id: string,
): Promise<DecisionRow | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("decisions")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data ? toRow(data as unknown as Raw) : null;
}

export interface FollowUpTask {
  id: string;
  key: string;
  title: string;
  status: EnumValue<"task_status">;
  due_at: string;
  assignee: PersonRef | null;
}

/** The tasks filed from a decision that the person may see (docs/02 F22). Null when they could not be read. */
export async function loadFollowUpTasks(
  decisionId: string,
): Promise<FollowUpTask[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tasks")
    .select(
      `id, key, title, status, due_at, assignee:people!tasks_assignee_id_fkey(${PERSON_EMBED})`,
    )
    .eq("source", "decision")
    .eq("source_ref", decisionId)
    .order("due_at")
    .limit(100);
  if (error || !data) return null;
  return (
    data as unknown as (Omit<FollowUpTask, "assignee"> & {
      assignee: PersonEmbed | null;
    })[]
  ).map((row) => ({ ...row, assignee: person(row.assignee) }));
}

/**
 * Where each decision's remarks live: the remark it was raised from (the
 * promoted_decision line public.promote_thread writes, read through RLS, so
 * only remarks the person reads count), else its brand, else the page only
 * the Founder and the Business Head read, anchored to the decision.
 * TODO(Q-xx): a decisions page key for remarks (threads.pages()) would let
 * the raiser of a decision with no brand and no source remark join in.
 */
export async function loadDecisionRemarkKeys(
  rows: readonly Pick<DecisionRow, "id" | "brand">[],
): Promise<Map<string, RemarkKey>> {
  await requireMe();
  const keys = new Map<string, RemarkKey>();
  if (rows.length === 0) return keys;
  const supabase = await createClient();
  const { data } = await supabase
    .from("thread_messages")
    .select(
      "attachments, thread:threads(id, record_type, record_id, page_key, anchor)",
    )
    .eq("kind", "system")
    .eq("system_event", "promoted_decision")
    .order("created_at", { ascending: false })
    .limit(500);
  const ids = new Set(rows.map((r) => r.id));
  for (const line of (data ?? []) as unknown as {
    attachments: unknown;
    thread: {
      id: string;
      record_type: string;
      record_id: string | null;
      page_key: string;
      anchor: string | null;
    } | null;
  }[]) {
    const first = Array.isArray(line.attachments)
      ? (line.attachments[0] as Record<string, unknown>)
      : null;
    const recordId =
      typeof first?.record_id === "string" ? first.record_id : null;
    if (!recordId || !ids.has(recordId) || !line.thread || keys.has(recordId))
      continue;
    const t = line.thread;
    keys.set(recordId, {
      recordType: t.record_type as RemarkKey["recordType"],
      recordId: t.record_type === "page" ? null : t.record_id,
      pageKey: t.record_type === "page" ? t.page_key : null,
      anchor: t.anchor,
      startPageKey: t.page_key,
    });
  }
  for (const row of rows) {
    if (!keys.has(row.id)) {
      keys.set(
        row.id,
        remarkKey({
          anchorKind: "decision",
          id: row.id,
          brand: row.brand,
          page: "reviews",
        }),
      );
    }
  }
  return keys;
}

/** The Founder and Business Head people, for the decider list (spec decisions.decider_id). */
export async function loadDeciders(): Promise<
  { id: string; label: string }[] | null
> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name, role")
    .in("role", ["business_head", "founder"])
    .in("employment_status", ["active", "onboarding", "notice"])
    .order("role")
    .order("full_name");
  if (error || !data) return null;
  return data.map((p) => ({
    id: p.id,
    label: `${p.display_name || p.full_name} (${p.role === "founder" ? "Founder" : "Business Head"})`,
  }));
}
