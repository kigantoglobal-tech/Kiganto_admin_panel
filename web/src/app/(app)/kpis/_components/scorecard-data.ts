import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type KpiRow,
  type Scope,
  type Scorecard,
  type ScorecardChoice,
  type ScopeType,
  UUID,
} from "../_lib/model";

export type { Scorecard } from "../_lib/model";

/**
 * Reads of the KPI pages, as the signed-in person (G-04). The database decides
 * whose scorecard and which KPI they see (can_see_kpi_scope, can_see_kpi).
 */

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The functions of 20261226040000_32_kpi_pages.sql and 20261228041000_50_performance.sql, with the type of their answer.
 */
export async function kpiRpc<T>(
  supabase: Client,
  name:
    | "kpi_scorecards"
    | "kpi_scorecard"
    | "kpi_measurement_record_page"
    | "kpi_changes"
    | "set_kpi_target"
    | "set_kpi_weights"
    | "performance_people"
    | "performance_scores",
  args: Record<string, unknown> = {},
): Promise<{
  data: T | null;
  error: { code?: string; message?: string } | null;
}> {
  await requireMe();
  const { data, error } = await supabase.rpc(name, args);
  return { data: data as T | null, error };
}

/** The name on a scorecard, or null when there is no such person, department or unit. */
async function nameOf(supabase: Client, scope: Scope): Promise<string | null> {
  if (scope.type === "company") return "Company";
  if (!scope.id) return null;
  if (scope.type === "person") {
    const { data } = await supabase
      .from("people")
      .select("display_name, full_name")
      .eq("id", scope.id)
      .maybeSingle();
    return data ? data.display_name || data.full_name : null;
  }
  const { data } = await supabase
    .from(scope.type === "department" ? "departments" : "business_units")
    .select("name")
    .eq("id", scope.id)
    .maybeSingle();
  return data?.name ?? null;
}

/**
 * Go to from a remark on a scorecard knows its owner's id, not what kind of
 * owner that is, and says ?person=. A department's or unit's id is found here.
 */
export async function scopeOfOwner(id: string): Promise<Scope> {
  await requireMe();
  const supabase = await createClient();
  for (const type of ["person", "department", "unit"] satisfies ScopeType[])
    if (await nameOf(supabase, { type, id })) return { type, id };
  return { type: "person", id };
}

/**
 * One scorecard: its KPIs with the running period, or the last finished one.
 * null when there is none or the viewer may not open it (the same answer);
 * "error" when it could not be read.
 */
export async function loadScorecard(
  asked: Scope | string,
  options: { finished?: boolean; code?: string } = {},
): Promise<Scorecard | null | "error"> {
  await requireMe();
  const finished = options.finished ?? false;
  const scope: Scope =
    typeof asked === "string" ? { type: "person", id: asked } : asked;
  if (scope.type !== "company" && !UUID.test(scope.id ?? "")) return null;
  const supabase = await createClient();
  const [name, allowed, rows] = await Promise.all([
    nameOf(supabase, scope),
    supabase.rpc("can_see_kpi_scope", {
      p_scope_type: scope.type,
      p_scope_id: scope.id as string,
    }),
    kpiRpc<KpiRow[]>(supabase, "kpi_scorecard", {
      p_scope_type: scope.type,
      p_scope_id: scope.id,
      p_finished: finished,
      p_code: options.code ?? null,
    }),
  ]);
  if (allowed.error || rows.error) return "error";
  if (!name || allowed.data !== true) return null;
  return { scope, name, finished, tiles: rows.data ?? [] };
}

/** Everyone and everything whose scorecard the viewer may open, themself first. null: it could not be read. */
export async function loadChoices(): Promise<ScorecardChoice[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await kpiRpc<ScorecardChoice[]>(
    supabase,
    "kpi_scorecards",
  );
  return error ? null : (data ?? []);
}

export interface CountedRecord {
  type: string;
  label: string | null;
  path: string | null;
}
export interface RecordPage {
  total: number;
  from: number;
  /** Records of this page the viewer may not open: how many, never which. */
  closed: number;
  records: CountedRecord[];
}
export const RECORDS_PER_PAGE = 25;

/** A page of the records a number was counted from. */
export async function loadRecords(
  measurementId: string,
  from: number,
): Promise<RecordPage | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await kpiRpc<RecordPage>(
    supabase,
    "kpi_measurement_record_page",
    {
      p_measurement_id: measurementId,
      p_from: from,
      p_limit: RECORDS_PER_PAGE,
    },
  );
  return error ? null : data;
}

export interface KpiChange {
  at: string;
  who: string | null;
  what: "weight" | "counts" | "tracking_only" | "target";
  was: number | null;
  became: number | null;
  baseline: number | null;
  valid_from: string | null;
  target_scope: string | null;
}

/** Who set the weight, the target and whether it counts, newest first. */
export async function loadChanges(
  code: string,
  scope: Scope,
): Promise<KpiChange[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await kpiRpc<KpiChange[]>(supabase, "kpi_changes", {
    p_kpi_code: code,
    p_scope_type: scope.type,
    p_scope_id: scope.id,
  });
  return error ? null : (data ?? []);
}
