import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

/** The names of the KPIs on the scorecard of each role (role_profiles). Null: could not be read. */
export async function loadRoleKpis(): Promise<ReadonlyMap<
  AppRole,
  string[]
> | null> {
  await requireMe();
  const supabase = await createClient();
  const [profiles, kpis] = await Promise.all([
    supabase.from("role_profiles").select("role, default_kpi_codes"),
    supabase.from("kpi_definitions").select("code, name"),
  ]);
  if (profiles.error || kpis.error || !profiles.data || !kpis.data) return null;
  const names = new Map(kpis.data.map((kpi) => [kpi.code, kpi.name]));
  return new Map(
    profiles.data.map(({ role, default_kpi_codes: codes }) => [
      role,
      (codes ?? []).map((code: string) => names.get(code) ?? code),
    ]),
  );
}
