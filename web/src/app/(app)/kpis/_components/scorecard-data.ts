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
}

export interface Scorecard {
  person: { id: string; name: string; role: AppRole };
  tiles: ScorecardTile[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * One person's KPI scorecard, read as the signed-in person (RLS, G-04): the
 * KPIs of their role and the latest measurement of each. null when the
 * person does not exist or the database says the viewer may not see their
 * scorecard (can_see_kpi_scope). The caller has already run requireMe().
 */
export async function loadScorecard(
  personId: string,
): Promise<Scorecard | null> {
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
      .select("kpi_code, actual_value, target_value, data_complete, period_end")
      .eq("subject_type", "person")
      .eq("subject_id", personId)
      .order("period_end", { ascending: false })
      .limit(200),
  ]);
  const latest = new Map<string, NonNullable<typeof measurements>[number]>();
  for (const m of measurements ?? [])
    if (!latest.has(m.kpi_code)) latest.set(m.kpi_code, m);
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
      };
    }),
  };
}
