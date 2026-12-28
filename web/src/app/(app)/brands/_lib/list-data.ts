import { type BrandCardRow, loadBrandCards } from "@/components/home/data";
import type { AccessRequestRow } from "@/components/access/AccessRequestList";
import type { Me } from "@/lib/auth/me";
import { inParts, readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { istToday } from "../../updates/_lib/dates";
import type { Json } from "../../admin/settings/_lib/settings";
import type { BrandListRow } from "./brand-data";
import { nameOf, type Person } from "./history";
import {
  type BrandFacts,
  brandFacts,
  buyers,
  type CatalogueService,
  type Contract,
  type ContractLine,
  matrixAccess,
  type Pitch,
} from "./list-model";

/**
 * What the Brands page reads beside the list itself (brand-data.ts), as the
 * signed-in person (G-04, G-05). Every loader takes the Me of the page's
 * requireMe(), so none can run before it.
 */

/** The most cards public.home_brands_cards gives in one answer. */
const CARDS_AT_ONCE = 200;

/**
 * The card of every brand in the list. The function leaves out brands that
 * have left and stops at 200: the rest is asked for by id, and a brand that
 * has left gets a card with what its own record says. Null: could not be read.
 */
export async function loadCards(
  _me: Me,
  brands: readonly BrandListRow[],
): Promise<BrandCardRow[] | null> {
  const supabase = await createClient();
  const [first, archived] = await Promise.all([
    loadBrandCards({ rows: CARDS_AT_ONCE }),
    // The function gives archived links too; one that was taken away is no button.
    readAll<{ id: string }>((from, to) =>
      supabase
        .from("brand_links")
        .select("id")
        .not("archived_at", "is", null)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (!first || !archived) return null;
  const cards = new Map(first.rows.map((card) => [card.id, card]));
  const without = () => brands.filter((brand) => !cards.has(brand.id));

  const more = await Promise.all(
    inParts(
      without().filter((brand) => brand.status !== "churned"),
      CARDS_AT_ONCE,
    ).map((part) =>
      loadBrandCards({
        rows: CARDS_AT_ONCE,
        brandIds: part.map((brand) => brand.id),
      }),
    ),
  );
  for (const answer of more) {
    if (!answer) return null;
    for (const card of answer.rows) cards.set(card.id, card);
  }

  const left = without();
  const records = await Promise.all(
    inParts(left).map((part) =>
      supabase
        .from("brands")
        .select(
          "id, industry, account_manager_id, sector:sectors(name), links:brand_links(id, kind, label, url)",
        )
        .in(
          "id",
          part.map((brand) => brand.id),
        ),
    ),
  );
  if (records.some((answer) => answer.error)) return null;
  const record = new Map(
    records
      .flatMap(
        (answer) =>
          (answer.data ?? []) as unknown as {
            id: string;
            industry: string | null;
            account_manager_id: string;
            sector: { name: string } | null;
            links: BrandCardRow["links"];
          }[],
      )
      .map((row) => [row.id, row]),
  );
  for (const brand of left) {
    const own = record.get(brand.id);
    cards.set(brand.id, {
      id: brand.id,
      slug: brand.slug,
      name: brand.name,
      kind: brand.kind as BrandCardRow["kind"],
      status: brand.status,
      health: null,
      health_at: brand.health_updated_at,
      category: own?.sector?.name ?? own?.industry ?? null,
      account_manager_id: own?.account_manager_id ?? null,
      account_manager: brand.manager,
      units: [],
      links: own?.links ?? [],
      ads: null,
      content: null,
    });
  }
  const gone = new Set(archived.rows.map((link) => link.id));
  return [...cards.values()].map((card) => ({
    ...card,
    links: card.links.filter((link) => !gone.has(link.id)),
  }));
}

export interface Commerce {
  /** The services Kiganto sells, in the order of their names. */
  services: CatalogueService[];
  lines: ContractLine[] | "hidden" | null;
  /** "hidden": not shown to this person. */
  contracts: Contract[] | "hidden" | null;
  today: string;
}

/** The catalogue and what is bought of it. Null: the catalogue could not be read. */
export async function loadCommerce(me: Me): Promise<Commerce | null> {
  const supabase = await createClient();
  const readsContracts = matrixAccess(me.role)?.sees === "all";
  const [services, lines, contracts] = await Promise.all([
    supabase
      .from("services")
      .select(
        "id, code, name, active, department:departments(id, code), unit:business_units(code)",
      )
      .order("name"),
    me.role === "sales_ops"
      ? ("hidden" as const)
      : readAll<ContractLine>((from, to) =>
          supabase
            .from("contract_services_public")
            .select(
              "contract_id, brand_id, service_id, start_on, end_on, monthly_fee, one_time_fee",
            )
            .order("id")
            .range(from, to),
        ),
    readsContracts
      ? readAll<Contract>((from, to) =>
          supabase
            .from("contracts_public")
            .select(
              "id, brand_id, status, start_on, end_on, monthly_fee, one_time_fee",
            )
            .order("id")
            .range(from, to),
        )
      : ("hidden" as const),
  ]);
  if (services.error) return null;
  return {
    services: (
      (services.data ?? []) as unknown as (Omit<
        CatalogueService,
        "unit" | "active"
      > & { active: boolean | null; unit: { code: string } | null })[]
    ).map((service) => ({
      ...service,
      active: service.active !== false,
      unit: service.unit?.code ?? null,
    })),
    lines: lines === "hidden" ? lines : (lines?.rows ?? null),
    contracts: contracts === "hidden" ? contracts : (contracts?.rows ?? null),
    today: istToday(),
  };
}

/** What each of these brands buys and pays, for who reads contracts. Null: could not be read. */
export function factsOf(
  commerce: Commerce | null,
  brandIds: readonly string[],
): Map<string, BrandFacts> | null {
  if (
    !commerce ||
    !Array.isArray(commerce.lines) ||
    !Array.isArray(commerce.contracts)
  )
    return null;
  const { contracts, lines, today } = commerce;
  const services = new Map(commerce.services.map((s) => [s.id, s]));
  return new Map(
    brandIds.map((id) => [
      id,
      brandFacts(id, contracts, lines, services, today),
    ]),
  );
}

/** How many brands buy each service. "hidden": not shown to this person. Null: could not be read. */
export function buyersOf(
  commerce: Commerce,
  cards: readonly BrandCardRow[],
): ReadonlyMap<string, number> | "hidden" | null {
  if (commerce.lines === "hidden") return "hidden";
  if (!commerce.lines || !commerce.contracts) return null;
  return buyers(
    cards,
    commerce.lines,
    new Map(commerce.services.map((s) => [s.id, s])),
    // Only of the brands whose contracts this person reads: an Account Manager opens others too.
    commerce.contracts === "hidden"
      ? null
      : factsOf(commerce, [
          ...new Set(commerce.contracts.map((contract) => contract.brand_id)),
        ]),
    commerce.today,
  );
}

/** The pitch log, newest first (RLS: docs/04 note 24). "hidden": not of this role. */
export async function loadPitches(me: Me): Promise<Pitch[] | "hidden" | null> {
  if (matrixAccess(me.role)?.sees !== "all") return "hidden";
  const supabase = await createClient();
  const read = await readAll((from, to) =>
    supabase
      .from("service_pitches")
      .select(
        "id, brand_id, pitched_by, pitched_on, outcome, outcome_at, note, " +
          "brand:brands(name, slug), department:departments(code), service:services(name), " +
          "pitcher:people!service_pitches_pitched_by_fkey(full_name, display_name), " +
          "answerer:people!service_pitches_outcome_by_fkey(full_name, display_name)",
      )
      .order("pitched_on", { ascending: false })
      .order("created_at", { ascending: false })
      .order("id")
      .range(from, to),
  );
  if (!read) return null;
  return (
    read.rows as unknown as (Omit<
      Pitch,
      "department" | "service" | "pitcher" | "answered_by"
    > & {
      department: { code: string } | null;
      service: { name: string } | null;
      pitcher: Person | null;
      answerer: Person | null;
    })[]
  ).map(({ answerer, ...row }) => ({
    ...row,
    department: row.department?.code ?? null,
    service: row.service?.name ?? null,
    pitcher: nameOf(row.pitcher),
    answered_by: nameOf(answerer),
  }));
}

/** settings.billing_rules as it is stored: a save compares it (saveSetting). Null: not set, or not read. */
export async function loadBillingRules(me: Me): Promise<Json | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "billing_rules")
    .maybeSingle();
  return (data?.value as Json | undefined) ?? null;
}

/** The access requests of brands this person may read, newest first within the waiting ones. */
export async function loadBrandRequests(
  me: Me,
): Promise<AccessRequestRow[] | null> {
  void me; // only proof that requireMe() has run
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("access_requests_overview");
  if (error) return null;
  return ((data ?? []) as AccessRequestRow[]).filter(
    (row) => row.scope_type === "brand",
  );
}
