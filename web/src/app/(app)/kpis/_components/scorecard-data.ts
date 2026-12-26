import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

export interface ScorecardTile {
  code: string;
  name: string;
  formula: string;
  unit: string;
  cadence: string;
  /** null: no measurement for the period, shown as "data incomplete" (G-10). */
  actual: number | null;
  target: number | null;
  complete: boolean;
  /** The last nightly run could not work it out (kpi.mark_failed): the value, if any, is an older one. */
  failed?: boolean;
  /** First and last day of the period measured (YYYY-MM-DD). */
  period?: { start: string; end: string };
  /** The database does not show this KPI to the viewer (can_see_kpi). */
  hidden?: boolean;
}

export interface Scorecard {
  person: { id: string; name: string; role: AppRole };
  tiles: ScorecardTile[];
}

interface MeasurementRow {
  kpi_code: string;
  actual_value: number | null;
  target_value: number | null;
  data_complete: boolean | null;
  period_start: string;
  period_end: string;
  breakdown: unknown;
}

function isFailed(breakdown: unknown): boolean {
  return (
    Array.isArray(breakdown) &&
    breakdown.some(
      (part) => part?.by === "status" && part?.key === "not_calculated",
    )
  );
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One person's KPI scorecard, read as the signed-in person (RLS, G-04): the
 * KPIs of their role and the latest measurement of each. null when the
 * person does not exist or the database says the viewer may not see their
 * scorecard (can_see_kpi_scope).
 */
export async function loadScorecard(
  personId: string,
): Promise<Scorecard | null> {
  const me = await requireMe();
  if (!UUID.test(personId)) return null;
  const supabase = await createClient();
  const [{ data: person }, { data: allowed }] = await Promise.all([
    supabase
      .from("people")
      .select("id, display_name, full_name, role")
      .eq("id", personId)
      .maybeSingle(),
    supabase.rpc("can_see_kpi_scope", {
      p_scope_type: "person",
      p_scope_id: personId,
    }),
  ]);
  if (!person || allowed !== true) return null;
  const [{ data: definitions }, { data: measurements }] = await Promise.all([
    supabase
      .from("kpi_definitions")
      .select("code, name, formula, unit, cadence")
      .eq("role", person.role)
      .order("code"),
    supabase
      .from("kpi_measurements")
      .select(
        "kpi_code, actual_value, target_value, data_complete, period_start, period_end, breakdown",
      )
      .eq("subject_type", "person")
      .eq("subject_id", personId)
      .order("period_end", { ascending: false })
      .limit(200),
  ]);
  const latest = new Map<string, MeasurementRow>();
  for (const m of (measurements ?? []) as unknown as MeasurementRow[])
    if (!latest.has(m.kpi_code)) latest.set(m.kpi_code, m);
  // HR reads every scorecard but not the KPIs made of money (docs/04 §3 note
  // 9). Those have no row for HR; the database says which they are.
  const hidden = new Set<string>();
  if (me.role === "hr") {
    const unmeasured = (definitions ?? []).filter((d) => !latest.has(d.code));
    await Promise.all(
      unmeasured.map(async ({ code }) => {
        const { data: visible } = await supabase.rpc("can_see_kpi", {
          p_kpi_code: code,
          p_scope_type: "person",
          p_scope_id: personId,
        });
        if (visible === false) hidden.add(code);
      }),
    );
  }
  return {
    person: {
      id: person.id,
      name: person.display_name || person.full_name,
      role: person.role,
    },
    tiles: (definitions ?? []).map((d) => {
      const m = latest.get(d.code);
      return {
        code: d.code,
        name: d.name,
        formula: d.formula,
        unit: d.unit,
        cadence: d.cadence,
        actual: m?.actual_value ?? null,
        target: m?.target_value ?? null,
        complete: m?.data_complete === true,
        failed: isFailed(m?.breakdown),
        period: m ? { start: m.period_start, end: m.period_end } : undefined,
        hidden: hidden.has(d.code),
      };
    }),
  };
}
