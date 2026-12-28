import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { istToday } from "../../../updates/_lib/dates";
import { nameOf, type Person } from "../../_lib/history";

/** What the brand bought, line by line (prototype P:763), as the signed-in person (G-04). */

export interface ScopeLine {
  id: string;
  deliverable: string;
  quantity_per_month: number | null;
  unit: string | null;
  service: { code: string; name: string } | null;
  /** business_units.code. */
  branch: string | null;
  department: string | null;
  lead: string | null;
}

/**
 * The lines of the signed SOWs that are not over. Null: could not be loaded.
 * Whoever may not read the SOW gets none, so the page asks loadDeliverables
 * first, which tells "no access" apart.
 */
export async function loadScope(brandId: string): Promise<ScopeLine[] | null> {
  await requireMe();
  const supabase = await createClient();
  const today = istToday();
  const { data, error } = await supabase
    .from("sow_items")
    .select(
      "id, deliverable, quantity_per_month, unit, " +
        "service:services(code, name, unit:business_units(code)), " +
        "department:departments!sow_items_owner_department_id_fkey(name, lead:people!departments_lead_person_id_fkey(full_name, display_name)), " +
        "sow:sows!inner(brand_id, status, end_on)",
    )
    .eq("sow.brand_id", brandId)
    .eq("sow.status", "signed")
    .or(`end_on.is.null,end_on.gte.${today}`, { referencedTable: "sow" })
    .is("archived_at", null)
    .order("created_at")
    .limit(200);
  if (error) return null;
  return (
    (data ?? []) as unknown as {
      id: string;
      deliverable: string;
      quantity_per_month: number | null;
      unit: string | null;
      service: {
        code: string;
        name: string;
        unit: { code: string } | null;
      } | null;
      department: { name: string; lead: Person | null } | null;
    }[]
  ).map(({ service, department, ...line }) => ({
    ...line,
    service: service ? { code: service.code, name: service.name } : null,
    branch: service?.unit?.code ?? null,
    department: department?.name ?? null,
    lead: nameOf(department?.lead ?? null),
  }));
}

/** The brand's newest deal, where its SOW is written. Null: none this person can open. */
export async function loadDealCode(brandId: string): Promise<string | null> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("opportunities")
    .select("code")
    .eq("brand_id", brandId)
    .order("created_at", { ascending: false })
    .limit(1);
  return (data?.[0]?.code as string | undefined) ?? null;
}
