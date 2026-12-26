import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { salesAccess } from "./access";
import type { Option } from "./data";
import type { Duplicates, LeadFacts, LeadState } from "./lead-model";

/**
 * Lead reads, as the signed-in person (G-04): the queue comes through RLS and
 * the view that hides contacts; the database decides who learns which
 * duplicate (public.lead_duplicates). Null means it could not answer (G-10).
 */

export const ROUTING_LIMIT = 100;

export interface RoutingLead extends LeadState {
  id: string;
  code: string;
  company_name: string;
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  source: EnumValue<"lead_source">;
  source_detail: string | null;
  city: string | null;
  services_interested: string[] | null;
  created_at: string;
  facts: LeadFacts | null;
  /** Null when they could not be looked up. */
  duplicates: Duplicates | null;
}

/** Leads Meta announced that are not in the panel. */
export interface MetaLeads {
  /** Will be asked for again. */
  waiting: number;
  /** Refused too often, or deleted by Meta: they never come by themselves. */
  lost: number;
  newest_at: string | null;
}

export interface Routing {
  leads: RoutingLead[];
  cut: boolean;
  owners: Option[];
  services: { code: string; name: string }[];
  /** Null when that is not known. */
  meta: MetaLeads | null;
}

type Db = Awaited<ReturnType<typeof createClient>>;

async function check(db: Db, ids: string[]) {
  const [facts, duplicates] = await Promise.all([
    db.rpc("lead_intake_facts", { p_ids: ids }),
    db.rpc("lead_duplicates", { p_ids: ids }),
  ]);
  const of = <T extends { lead_id: string }>(
    result: { data: unknown; error: unknown },
    id: string,
  ): T | null =>
    result.error
      ? null
      : (((result.data ?? []) as T[]).find((row) => row.lead_id === id) ??
        null);
  return (id: string) => ({
    facts: of<LeadFacts>(facts, id),
    duplicates: of<Duplicates>(duplicates, id),
  });
}

/** Leads nobody owns, oldest first. Null when they could not be read. */
export async function loadRouting(): Promise<Routing | null> {
  const me = await requireMe();
  if (!salesAccess(me.role).seesRouting) return null;
  const db = await createClient();
  const [found, people, services, meta] = await Promise.all([
    db
      .from("opportunities_public")
      .select(
        "id, code, company_name, contact_name, contact_email, contact_phone, source, source_detail, city, " +
          "services_interested, created_at, stage, owner_id, qualification, duplicate_of",
      )
      .in("stage", ["lead", "contacted"])
      .is("owner_id", null)
      .is("duplicate_of", null)
      // A plain "not equal" would also leave out a lead nobody has looked at.
      .or("qualification.is.null,qualification.neq.disqualified")
      .order("created_at", { ascending: true })
      .order("code", { ascending: true })
      .limit(ROUTING_LIMIT + 1),
    db
      .from("people")
      .select("id, full_name, display_name")
      .in("role", ["sales_exec", "sales_head"])
      .in("employment_status", ["active", "onboarding", "notice"])
      .order("full_name"),
    db.from("services").select("code, name"),
    db.rpc("meta_leads_waiting"),
  ]);
  if (found.error || !found.data || people.error) return null;
  const all = found.data as unknown as RoutingLead[];
  const rows = all.slice(0, ROUTING_LIMIT);
  const checked = await check(
    db,
    rows.map((row) => row.id),
  );
  return {
    leads: rows.map((row) => ({ ...row, ...checked(row.id) })),
    cut: all.length > ROUTING_LIMIT,
    owners: (people.data ?? []).map((person) => ({
      value: person.id,
      label: person.display_name || person.full_name,
    })),
    services: services.data ?? [],
    meta: meta.error ? null : ((meta.data?.[0] ?? null) as MetaLeads | null),
  };
}

export interface LeadChecks {
  facts: LeadFacts | null;
  duplicates: Duplicates | null;
  /** The deal this one is marked as a duplicate of; null when it is not marked, or not theirs to see. */
  original: { code: string; company_name: string } | null;
}

/** The same for one deal, for its page. */
export async function loadLeadChecks(
  id: string,
  duplicateOf: string | null,
): Promise<LeadChecks> {
  await requireMe();
  const db = await createClient();
  const [checked, original] = await Promise.all([
    check(db, [id]),
    duplicateOf
      ? db
          .from("opportunities")
          .select("code, company_name")
          .eq("id", duplicateOf)
          .maybeSingle()
      : null,
  ]);
  return { ...checked(id), original: original?.data ?? null };
}
