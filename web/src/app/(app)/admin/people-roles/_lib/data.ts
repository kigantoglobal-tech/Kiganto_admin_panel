import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import type { LeadChoice, LeadPost, LeadScope } from "./leads";
import type { Unit } from "./model";

/** Reads for /admin/people-roles, as the signed-in person. Null means the read failed. */

export async function loadUnits(): Promise<Unit[] | null> {
  await requireMe();
  const supabase = await createClient();
  const [units, departments] = await Promise.all([
    supabase.from("business_units").select("id, code, name").order("sort"),
    supabase.from("departments").select("id, code, name, unit_id"),
  ]);
  if (units.error || departments.error || !units.data || !departments.data)
    return null;
  return units.data.map((u) => ({
    id: u.id,
    code: u.code,
    name: u.name,
    departments: inMenuOrder(departments.data!)
      .filter((d) => d.unit_id === u.id)
      .map((d) => ({ id: d.id, name: d.name })),
  }));
}

/** People who can be someone's manager: they work here, and are not the Portal Admin. */
export async function loadManagerChoices(
  personId: string,
  roles: readonly AppRole[] | null,
): Promise<{ id: string; name: string }[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("people")
    .select("id, full_name, display_name")
    .neq("id", personId)
    .neq("employment_status", "exited")
    .neq("role", "portal_admin")
    .or(`exit_on.is.null,exit_on.gte.${istDateKey(new Date())}`)
    .order("full_name")
    .limit(1000);
  if (roles) query = query.in("role", [...roles]);
  const { data, error } = await query;
  return error || !data
    ? null
    : data.map((p) => ({ id: p.id, name: p.display_name || p.full_name }));
}

export interface NotSignedIn {
  id: string;
  name: string;
  email: string;
  role: AppRole;
  joined_on: string | null;
}

/** People with a record who never signed in, whoever waits longest first. Who has left is not among them. */
export async function loadNotSignedIn(): Promise<NotSignedIn[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name, work_email, role, joined_on")
    .is("first_sign_in_at", null)
    .neq("employment_status", "exited")
    .or(`exit_on.is.null,exit_on.gte.${istDateKey(new Date())}`)
    .order("joined_on", { nullsFirst: false })
    .order("full_name")
    .limit(1000);
  return error || !data
    ? null
    : data.map((p) => ({
        id: p.id,
        name: p.display_name || p.full_name,
        email: p.work_email,
        role: p.role,
        joined_on: p.joined_on,
      }));
}

/** The domains whose accounts may sign in. HR does not read them (RLS): then the list is empty. */
export async function loadDomains(): Promise<string[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("allowed_email_domains")
    .select("domain")
    .order("domain");
  return (data ?? []).map((row) => row.domain);
}

export interface Grant {
  id: string;
  scope: "unit" | "department" | "brand" | "project";
  /** Null: the reader cannot open it. */
  name: string | null;
  reason: string | null;
  expires_at: string | null;
}

/** Live access beyond the role. The Founder, the Business Head and the Portal Admin read it (RLS). */
export async function loadGrants(personId: string): Promise<Grant[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("access_grants")
    .select("id, scope_type, scope_id, reason, expires_at")
    .eq("person_id", personId)
    .or(`expires_at.is.null,expires_at.gt.${new Date().toISOString()}`)
    .order("created_at");
  if (error || !data) return null;
  const names = new Map<string, string>();
  for (const [scope, table] of [
    ["unit", "business_units"],
    ["department", "departments"],
    ["brand", "brands"],
    ["project", "projects"],
  ] as const) {
    const ids = data
      .filter((g) => g.scope_type === scope)
      .map((g) => g.scope_id);
    if (ids.length === 0) continue;
    const found = await supabase.from(table).select("id, name").in("id", ids);
    if (found.error || !found.data) return null;
    for (const row of found.data) names.set(row.id, row.name);
  }
  return data.map((g) => ({
    id: g.id,
    scope: g.scope_type,
    name: names.get(g.scope_id) ?? null,
    reason: g.reason,
    expires_at: g.expires_at,
  }));
}

/** Every department and unit in use, who leads it and what is wrong. */
export async function loadLeadPosts(): Promise<LeadPost[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_posts");
  return error || !data ? null : (data as LeadPost[]);
}

/** Who can lead this one, Team Leads first. */
export async function loadLeadChoices(
  scope: LeadScope,
  id: string,
): Promise<LeadChoice[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lead_choices", {
    p_scope: scope,
    p_id: id,
  });
  return error || !data ? null : (data as LeadChoice[]);
}

export interface PersonChange {
  changed_at: string;
  by_name: string;
  field: string;
  from_text: string | null;
  to_text: string | null;
}
export const CHANGES_LIMIT = 100;

export async function loadPersonChanges(
  personId: string,
): Promise<PersonChange[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("person_changes", {
    p_person_id: personId,
  });
  return error || !data ? null : (data as PersonChange[]);
}
