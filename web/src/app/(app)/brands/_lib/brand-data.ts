import type { Me } from "@/lib/auth/me";
import type { EnumValue } from "@/lib/enums";
import { isUuid } from "@/lib/deeplink";
import { readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { istToday } from "../../updates/_lib/dates";
import type { BrandDelivery } from "./brand";
import {
  buildHistory,
  type HistoryEvent,
  type HistoryRows,
  type Person,
  nameOf,
} from "./history";
import {
  type BrandFacts,
  brandFacts,
  type CatalogueService,
  type Contract,
  type ContractLine,
} from "./list-model";

/**
 * Reads of the brand pages (P2-T01), as the signed-in person (G-04, G-05).
 * Every loader takes the Me of the page's requireMe(), so none can run before
 * it, and imports the server client, which cannot be bundled for the browser.
 * A hidden value is told apart from a missing one (G-10): the database is
 * asked whether this person sees fees and contact details.
 */

type Supabase = Awaited<ReturnType<typeof createClient>>;

async function allowed(
  supabase: Supabase,
  fn: "can_edit_brand" | "can_see_brand_fees" | "can_see_brand_contacts",
  brandId: string,
): Promise<boolean> {
  const { data, error } = await supabase.rpc(fn, { p_brand_id: brandId });
  return !error && data === true;
}

// ------------------------------------------------------------------ the list

export interface BrandListRow {
  id: string;
  slug: string;
  name: string;
  kind: string;
  status: EnumValue<"brand_status">;
  health: EnumValue<"health"> | null;
  health_updated_at: string | null;
  manager: string | null;
  /** null: could not be loaded, which is not the same as none (G-10). */
  services: string[] | null;
  /** This month's SOW lines: "none", "hidden" from Sales Ops, null when not loaded. */
  delivery: BrandDelivery | "none" | "hidden" | null;
}

export const BRAND_LIMIT = 500;

interface ServiceRow {
  brand_id: string | null;
  contract_id: string;
  service_name: string | null;
  end_on: string | null;
}

/** Service names whose contract line has not ended, one each, in order. */
export function liveServices(
  rows: readonly ServiceRow[],
  today: string,
  closedContracts: ReadonlySet<string> = new Set(),
): string[] {
  return [
    ...new Set(
      rows
        .filter(
          (r) =>
            r.service_name &&
            (!r.end_on || r.end_on >= today) &&
            !closedContracts.has(r.contract_id),
        )
        .map((r) => r.service_name as string),
    ),
  ].sort();
}

const SERVICE_COLUMNS = "brand_id, contract_id, service_name, end_on";

interface LineRow extends ServiceRow {
  service_code: string | null;
}
interface CatalogueRow {
  id: string;
  code: string;
  name: string;
  department: { id: string; code: string } | null;
  unit: { code: string } | null;
}

/** The same with their branch, one for each service. */
export function serviceLines(
  rows: readonly LineRow[],
  catalogue: readonly CatalogueRow[],
  today: string,
  closedContracts: ReadonlySet<string>,
): ServiceLine[] {
  return liveServices(rows, today, closedContracts).map((name) => {
    const code = rows.find((r) => r.service_name === name)?.service_code ?? "";
    const entry = catalogue.find((s) => s.code === code);
    return {
      code,
      name,
      department: entry?.department?.code ?? null,
      unit: entry?.unit?.code ?? null,
    };
  });
}

export async function loadBrands(
  me: Me,
  /** Only the brands this person is the Account Manager of. */
  mine = false,
): Promise<{ brands: BrandListRow[]; cut: boolean } | null> {
  const supabase = await createClient();
  let list = supabase
    .from("brands")
    .select(
      "id, slug, name, kind, status, health, health_updated_at, " +
        "manager:people!brands_account_manager_id_fkey(full_name, display_name)",
    );
  if (mine) list = list.eq("account_manager_id", me.person.id);
  const [brands, services, closed, delivery] = await Promise.all([
    list.order("name").limit(BRAND_LIMIT + 1),
    readAll((from, to) =>
      supabase
        .from("contract_services_public")
        .select(SERVICE_COLUMNS)
        .order("id")
        .range(from, to),
    ),
    readAll((from, to) =>
      supabase
        .from("contracts_public")
        .select("id")
        .in("status", ["ended", "cancelled"])
        .order("id")
        .range(from, to),
    ),
    supabase.rpc("brands_delivery"),
  ]);
  if (brands.error) return null;
  const month = new Map<string, BrandDelivery>(
    ((delivery.data ?? []) as (BrandDelivery & { brand_id: string })[]).map(
      ({ brand_id, ...lines }) => [brand_id, lines],
    ),
  );
  const rows = (brands.data ?? []) as unknown as (Omit<
    BrandListRow,
    "manager" | "services"
  > & { manager: Person | null })[];
  const today = istToday();
  const shut = new Set((closed?.rows ?? []).map((c) => c.id as string));
  const byBrand = new Map<string, ServiceRow[]>();
  for (const s of (services?.rows ?? []) as ServiceRow[]) {
    if (!s.brand_id) continue;
    byBrand.set(s.brand_id, [...(byBrand.get(s.brand_id) ?? []), s]);
  }
  return {
    cut: rows.length > BRAND_LIMIT,
    brands: rows.slice(0, BRAND_LIMIT).map((b) => ({
      ...b,
      manager: nameOf(b.manager),
      // Without the closed contracts, an ended service would look live.
      services:
        !services || !closed
          ? null
          : liveServices(byBrand.get(b.id) ?? [], today, shut),
      delivery:
        me.role === "sales_ops"
          ? "hidden"
          : delivery.error
            ? null
            : (month.get(b.id) ?? "none"),
    })),
  };
}

// ------------------------------------------------------------------ one brand

export interface BrandRecord {
  id: string;
  slug: string;
  name: string;
  kind: EnumValue<"brand_kind">;
  status: EnumValue<"brand_status">;
  health: EnumValue<"health"> | null;
  health_reason: string | null;
  health_updated_at: string | null;
  industry: string | null;
  city: string | null;
  website: string | null;
  client_since: string | null;
  next_review_on: string | null;
  /** How often an account review is due; empty counts as 3 (docs/02 F7). */
  review_cadence_months?: number | null;
  drive_folder_url: string | null;
  notes: string | null;
  manager: string | null;
  account_manager_id: string;
  /** Sent back with an edit, so a save never overwrites a change the person has not seen. */
  updated_at: string;
}

/** By slug, or by id: alert and notification links carry the id, as a slug would tell the client's name. */
export async function loadBrand(
  _me: Me,
  ref: string,
): Promise<BrandRecord | "error" | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select(
      "id, slug, name, kind, status, health, health_reason, health_updated_at, industry, city, website, " +
        "client_since, next_review_on, review_cadence_months, drive_folder_url, notes, account_manager_id, updated_at, " +
        "manager:people!brands_account_manager_id_fkey(full_name, display_name)",
    )
    .eq(isUuid(ref) ? "id" : "slug", ref)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const row = data as unknown as Omit<BrandRecord, "manager"> & {
    manager: Person | null;
  };
  return { ...row, manager: nameOf(row.manager) };
}

/** Whether to offer the brand's own forms (health, contacts, links); the policies decide the write. */
export async function mayEditBrand(_me: Me, brandId: string): Promise<boolean> {
  return allowed(await createClient(), "can_edit_brand", brandId);
}

export interface ContractFacts {
  start_on: string;
  end_on: string | null;
  renewal_on: string | null;
  status: EnumValue<"contract_status">;
}

export interface BrandAlert {
  id: string;
  title: string;
  detail: string;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  first_seen_at: string;
}

/** A service the brand buys now, with the team and the branch it belongs to. */
export interface ServiceLine {
  code: string;
  name: string;
  /** departments.code; null when the catalogue could not be read. */
  department: string | null;
  /** business_units.code. */
  unit: string | null;
}

export interface BrandHeaderData {
  /** null: could not be loaded. */
  services: ServiceLine[] | null;
  /** "hidden": contracts are not shown to this person. null: could not be loaded. */
  contracts: ContractFacts[] | "hidden" | null;
  /** What runs and what is paid today, by the rule of the matrix on /brands. null: not shown, or could not be loaded. */
  facts: BrandFacts | null;
  /** null: could not be loaded. */
  alerts: BrandAlert[] | null;
}

/** What the header and the alert strip add to the brand's own row. */
export async function loadBrandHeader(
  _me: Me,
  brandId: string,
): Promise<BrandHeaderData> {
  const supabase = await createClient();
  const [fees, services, catalogue, contracts, alerts] = await Promise.all([
    allowed(supabase, "can_see_brand_fees", brandId),
    supabase
      .from("contract_services_public")
      .select(
        `${SERVICE_COLUMNS}, service_code, service_id, start_on, monthly_fee, one_time_fee`,
      )
      .eq("brand_id", brandId),
    supabase
      .from("services")
      .select(
        "id, code, name, department:departments(id, code), unit:business_units(code)",
      ),
    supabase
      .from("contracts_public")
      .select(
        "id, brand_id, start_on, end_on, renewal_on, status, monthly_fee, one_time_fee",
      )
      .eq("brand_id", brandId)
      .order("start_on", { ascending: false }),
    supabase
      .from("alerts")
      .select("id, title, detail, severity, state, first_seen_at")
      .eq("brand_id", brandId)
      .in("state", ["open", "acknowledged", "snoozed"])
      .order("severity", { ascending: true })
      .order("first_seen_at", { ascending: true })
      .limit(20),
  ]);
  const all = (contracts.data ?? []) as unknown as (ContractFacts & Contract)[];
  const lines = (services.data ?? []) as unknown as (LineRow & ContractLine)[];
  const sold = (catalogue.data ?? []) as unknown as CatalogueRow[];
  const isShut = (c: ContractFacts) =>
    c.status === "ended" || c.status === "cancelled";
  return {
    services:
      services.error || contracts.error
        ? null
        : serviceLines(
            lines,
            sold,
            istToday(),
            new Set(all.filter(isShut).map((c) => c.id)),
          ),
    contracts: !fees
      ? "hidden"
      : contracts.error
        ? null
        : all.filter((c) => !isShut(c)),
    facts:
      !fees || services.error || contracts.error || catalogue.error
        ? null
        : brandFacts(
            brandId,
            all,
            lines,
            new Map(
              sold.map((s): [string, CatalogueService] => [
                s.id,
                { ...s, active: true, unit: s.unit?.code ?? null },
              ]),
            ),
            istToday(),
          ),
    alerts: alerts.error ? null : ((alerts.data ?? []) as BrandAlert[]),
  };
}

// ------------------------------------------------------------------ contacts

export interface BrandContact {
  id: string;
  name: string;
  designation: string | null;
  email: string | null;
  phone: string | null;
  is_primary: boolean | null;
  is_decision_maker: boolean | null;
  is_billing: boolean | null;
  is_approver: boolean | null;
  receives_daily_report: boolean | null;
  whatsapp_opt_in: boolean | null;
  whatsapp_opt_in_at: string | null;
  /** This number said STOP on WhatsApp, on whatever brand (P3-T09); nothing goes there until newer consent. */
  whatsapp_stopped_at?: string | null;
  /** Sent back with an edit (Filled.tsx). */
  updated_at: string;
}

export async function loadContacts(
  _me: Me,
  brandId: string,
): Promise<{ contacts: BrandContact[]; seesDetails: boolean } | null> {
  const supabase = await createClient();
  const [seesDetails, contacts] = await Promise.all([
    allowed(supabase, "can_see_brand_contacts", brandId),
    supabase
      .from("brand_contacts_public")
      .select(
        "id, name, designation, email, phone, is_primary, is_decision_maker, is_billing, is_approver, " +
          "receives_daily_report, whatsapp_opt_in, whatsapp_opt_in_at, whatsapp_stopped_at, updated_at",
      )
      .eq("brand_id", brandId)
      .is("archived_at", null) // archived ones are in History
      .order("is_primary", { ascending: false, nullsFirst: false })
      .order("name"),
  ]);
  if (contacts.error) return null;
  return {
    contacts: (contacts.data ?? []) as unknown as BrandContact[],
    seesDetails,
  };
}

// ------------------------------------------------------------------ members

export interface BrandMember {
  id: string;
  person: string;
  role: EnumValue<"member_role">;
  department: string | null;
  from_date: string;
  to_date: string | null;
}

/** Current and past members, current first (to_date is set, never deleted). */
export async function loadMembers(
  _me: Me,
  brandId: string,
): Promise<BrandMember[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brand_members")
    .select(
      "id, role_on_brand, from_date, to_date, " +
        "person:people!brand_members_person_id_fkey(full_name, display_name), " +
        "department:departments(name)",
    )
    .eq("brand_id", brandId)
    .order("to_date", { ascending: false, nullsFirst: true })
    .order("from_date", { ascending: false })
    .limit(500);
  if (error) return null;
  return (
    (data ?? []) as unknown as {
      id: string;
      role_on_brand: EnumValue<"member_role">;
      from_date: string;
      to_date: string | null;
      person: Person | null;
      department: { name: string } | null;
    }[]
  ).map((m) => ({
    id: m.id,
    person: nameOf(m.person) ?? "Someone you cannot see",
    role: m.role_on_brand,
    department: m.department?.name ?? null,
    from_date: m.from_date,
    to_date: m.to_date,
  }));
}

/** Whom the caller may put on the brand, and the places on it they may end (ids). */
export interface TeamChoices {
  people: ReadonlySet<string>;
  members: ReadonlySet<string>;
}

/**
 * The database's own answer to both (public.brand_team_choices, docs/04 §3
 * note 4), by the rule its policies use. Null: could not be loaded.
 */
export async function loadTeamChoices(
  me: Me,
  brandId: string,
): Promise<TeamChoices | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "brand_team_choices" as never,
    { p_brand_id: brandId } as never,
  );
  const answer = data as { people: string[]; members: string[] } | null;
  if (error || !answer) return null;
  return {
    people: new Set(answer.people),
    members: new Set(answer.members),
  };
}

/** The minimum a month for one branch, in paise (settings.billing_rules, Q-15). Null: not set, or not loaded. */
export async function loadServiceMinimum(me: Me): Promise<number | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "billing_rules")
    .maybeSingle();
  const least = (
    data?.value as { min_monthly_per_category_paise?: unknown } | null
  )?.min_monthly_per_category_paise;
  return typeof least === "number" ? least : null;
}

/** People to choose from when adding a member. */
export async function loadPeopleOptions(
  me: Me,
): Promise<{ id: string; label: string }[] | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name")
    .in("employment_status", ["active", "onboarding", "notice"])
    .order("full_name")
    .limit(1000);
  if (error) return null;
  return (data ?? []).map((p) => ({
    id: p.id as string,
    label: (p.display_name || p.full_name) as string,
  }));
}

/**
 * Who can hold a brand: Account Managers who still work here (the database's
 * private.can_hold_brand). Null: could not be loaded.
 */
export async function loadAccountManagers(
  me: Me,
): Promise<{ id: string; label: string }[] | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name")
    .eq("role", "account_manager")
    .neq("employment_status", "exited")
    .or(`exit_on.is.null,exit_on.gte.${istToday()}`)
    .order("full_name")
    .limit(500);
  if (error) return null;
  return (data ?? []).map((p) => ({
    id: p.id as string,
    label: (p.display_name || p.full_name) as string,
  }));
}

// ------------------------------------------------------------------ links

export interface BrandLink {
  id: string;
  kind: EnumValue<"link_kind">;
  label: string | null;
  url: string;
  /** Sent back with an edit (Filled.tsx). */
  updated_at: string;
}

export async function loadLinks(
  _me: Me,
  brandId: string,
): Promise<BrandLink[] | null> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brand_links")
    .select("id, kind, label, url, updated_at")
    .eq("brand_id", brandId)
    .is("archived_at", null)
    .order("kind")
    .order("created_at");
  return error ? null : ((data ?? []) as BrandLink[]);
}

// ------------------------------------------------------------------ history

/** How many records of each kind the History tab reads, newest first. */
export const HISTORY_LIMIT = 200;

export interface BrandHistory {
  events: HistoryEvent[];
  /** Record kinds that could not be read: named on the page, never left out silently (G-10). */
  failed: (keyof HistoryRows)[];
  /** Some kind has more records than were read. */
  cut: boolean;
}

const PERSON = "(full_name, display_name)";

export async function loadHistory(
  _me: Me,
  brand: { id: string; slug: string },
): Promise<BrandHistory> {
  const supabase = await createClient();
  const n = HISTORY_LIMIT + 1;
  const newest = { ascending: false } as const;
  const [threads, decisions, stages, sows, members, alerts, changes] =
    await Promise.all([
      supabase
        .from("threads")
        .select(
          "id, type, record_type, record_label, created_at, resolved_at, " +
            `creator:people!threads_created_by_fkey${PERSON}, resolver:people!threads_resolved_by_fkey${PERSON}`,
        )
        .eq("brand_id", brand.id)
        .order("created_at", newest)
        .limit(n),
      supabase
        .from("decisions")
        .select(
          "id, title, status, decision, created_at, decided_at, " +
            `creator:people!decisions_created_by_fkey${PERSON}, decider:people!decisions_decider_id_fkey${PERSON}`,
        )
        .eq("brand_id", brand.id)
        .order("created_at", newest)
        .limit(n),
      supabase
        .from("opportunity_stage_history")
        .select(
          "id, from_stage, to_stage, changed_at, note, " +
            `changer:people!opportunity_stage_history_changed_by_fkey${PERSON}, ` +
            "opportunity:opportunities!inner(code, brand_id)",
        )
        .eq("opportunity.brand_id", brand.id)
        .order("changed_at", newest)
        .limit(n),
      supabase
        .from("sows")
        .select(
          "id, version, status, created_at, sent_on, signed_on, " +
            `writer:people!sows_written_by_fkey${PERSON}`,
        )
        .eq("brand_id", brand.id)
        .order("created_at", newest)
        .limit(n),
      supabase
        .from("brand_members")
        .select(
          "id, role_on_brand, from_date, to_date, " +
            `person:people!brand_members_person_id_fkey${PERSON}`,
        )
        .eq("brand_id", brand.id)
        .order("from_date", newest)
        .limit(n),
      supabase
        .from("alerts")
        .select(
          "id, title, detail, severity, first_seen_at, resolved_at, resolution_note, " +
            `resolver:people!alerts_resolved_by_fkey${PERSON}`,
        )
        .eq("brand_id", brand.id)
        .order("first_seen_at", newest)
        .limit(n),
      // Health, Account Manager and archived contacts and links: the database
      // returns these events from its audit log, and nothing else of it.
      supabase.rpc("brand_changes", { p_brand_id: brand.id, p_limit: n }),
    ]);
  const results = {
    threads,
    decisions,
    stages,
    sows,
    members,
    alerts,
    changes,
  };
  const kinds = Object.keys(results) as (keyof HistoryRows)[];
  const rows = Object.fromEntries(
    kinds.map((k) => [
      k,
      ((results[k].data ?? []) as unknown[]).slice(0, HISTORY_LIMIT),
    ]),
  ) as unknown as HistoryRows;
  return {
    events: buildHistory(rows, brand.slug, istToday()),
    failed: kinds.filter((k) => results[k].error),
    cut: kinds.some(
      (k) => ((results[k].data ?? []) as unknown[]).length > HISTORY_LIMIT,
    ),
  };
}
