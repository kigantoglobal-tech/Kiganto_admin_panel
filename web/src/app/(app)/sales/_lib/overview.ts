import {
  loadContracts,
  loadDueInvoices,
  loadMonthlyFees,
} from "@/app/(app)/billing/_lib/data";
import { shiftMonth } from "@/app/(app)/billing/_lib/model";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import {
  type FunnelStep,
  latestByDeal,
  type LatestPlan,
  type LatestProposal,
  type Minimums,
  type OnboardingState,
} from "./overview-model";
import { type Names, namesOf, type PipelineRow } from "./data";

/**
 * What /sales shows beside the list of deals (P:1405-1418), read as the
 * signed-in person: RLS decides the rows, and the *_public views leave a
 * price out for who may not see it (G-04, docs/04 §6). Null: the database did
 * not answer, which each block says for itself (G-10).
 */

/** In parts, so a long list never makes a request URL too long. */
async function inParts<T>(
  ids: readonly string[],
  read: (
    part: string[],
  ) => PromiseLike<{ data: unknown; error: unknown | null }>,
): Promise<T[] | null> {
  const unique = [...new Set(ids)];
  const parts: string[][] = [];
  for (let at = 0; at < unique.length; at += 100)
    parts.push(unique.slice(at, at + 100));
  const answers = await Promise.all(parts.map(read));
  if (answers.some((answer) => answer.error || !answer.data)) return null;
  return answers.flatMap((answer) => answer.data as T[]);
}

/** The latest proposal of each deal. A deal without one is not in the map. */
export async function loadLatestProposals(
  dealIds: readonly string[],
): Promise<Map<string, LatestProposal> | null> {
  await requireMe();
  const db = await createClient();
  const rows = await inParts<LatestProposal>(dealIds, (part) =>
    db
      .from("proposals_public")
      .select(
        "id, opportunity_id, version, status, value, monthly_value, term_months, below_billing_rule, sent_at, follow_up_due_on",
      )
      .in("opportunity_id", part),
  );
  return rows && latestByDeal(rows);
}

/** The latest growth plan of each deal, with the names on it. */
export async function loadLatestPlans(
  dealIds: readonly string[],
): Promise<{ plans: Map<string, LatestPlan>; names: Names } | null> {
  await requireMe();
  const db = await createClient();
  const rows = await inParts<LatestPlan>(dealIds, (part) =>
    db
      .from("growth_plans")
      .select(
        "id, opportunity_id, version, prepared_by, presented_by, presented_on, proposed_actions, file_url",
      )
      .in("opportunity_id", part),
  );
  if (!rows) return null;
  const plans = latestByDeal(rows);
  return {
    plans,
    names: await namesOf(
      [...plans.values()].flatMap((row) => [row.prepared_by, row.presented_by]),
    ),
  };
}

export interface CallOwner {
  opportunity_id: string;
  kind: EnumValue<"call_kind">;
  status: EnumValue<"call_status">;
  scheduled_at: string;
  owner_id: string | null;
}

/** Who has the C1 and the C2 of each deal; calls that did not go on are left out. */
export async function loadCallOwners(
  dealIds: readonly string[],
): Promise<{ calls: CallOwner[]; names: Names } | null> {
  await requireMe();
  const db = await createClient();
  const calls = await inParts<CallOwner>(dealIds, (part) =>
    db
      .from("calls")
      .select("opportunity_id, kind, status, scheduled_at, owner_id")
      .in("opportunity_id", part)
      .in("kind", ["c1", "c2"])
      .in("status", ["scheduled", "rescheduled", "completed"])
      .order("scheduled_at", { ascending: true }),
  );
  return (
    calls && { calls, names: await namesOf(calls.map((call) => call.owner_id)) }
  );
}

/** Where deals drop: public.sales_funnel, over the deals this person sees. */
export async function loadFunnel(): Promise<FunnelStep[] | null> {
  await requireMe();
  const db = await createClient();
  const { data, error } = await db.rpc("sales_funnel", {});
  return error || !Array.isArray(data) ? null : (data as FunnelStep[]);
}

/** The smallest amounts (settings.billing_rules); a part that is not set is null. */
export async function loadMinimums(): Promise<Minimums | null> {
  await requireMe();
  const db = await createClient();
  const { data, error } = await db
    .from("settings")
    .select("value")
    .eq("key", "billing_rules")
    .maybeSingle();
  if (error || !data) return null;
  const value = (data.value ?? {}) as Record<string, unknown>;
  const amount = (key: string) =>
    typeof value[key] === "number" ? value[key] : null;
  return {
    monthly: amount("min_monthly_per_category_paise"),
    deed: amount("min_per_deed_paise"),
  };
}

/** Service names by code. Without them the codes are shown. */
export async function loadServiceNames(): Promise<Names> {
  await requireMe();
  const db = await createClient();
  const { data } = await db.from("services").select("code, name");
  return Object.fromEntries((data ?? []).map((row) => [row.code, row.name]));
}

/** Unsent invoices listed on /sales; the rest is on /billing. */
export const INVOICES_SHOWN = 10;

export interface UnsentInvoice {
  contract_id: string;
  /** Null until Finance has added the invoice. */
  invoice_id: string | null;
  due_by: string | null;
  brand: string | null;
  account_manager: string | null;
  monthly_fee: number | null;
}

export interface MonthInvoices {
  /** Tax invoices for the month that went out. */
  sent: number;
  /** All that are not sent, `rows` holds the first of them. */
  unsent: number;
  rows: UnsentInvoice[];
  feesKnown: boolean;
}

/** The monthly invoices of a month ("YYYY-MM"), counted by the database as /billing and the alert count them. */
export async function loadMonthInvoices(
  month: string,
): Promise<MonthInvoices | null> {
  await requireMe();
  const db = await createClient();
  const [due, sent] = await Promise.all([
    loadDueInvoices(month),
    db
      .from("invoices")
      .select("id, brand:brands!inner(kind)", { count: "exact", head: true })
      .eq("brand.kind", "client")
      .eq("kind", "tax_invoice")
      .in("status", ["sent", "partially_paid", "paid"])
      .gte("period_month", `${month}-01`)
      .lt("period_month", `${shiftMonth(month, 1)}-01`),
  ]);
  if (due === null || sent.error || sent.count === null) return null;
  // The ones that can be sent now come first.
  const first = [...due]
    .sort(
      (a, b) => Number(b.invoice_id !== null) - Number(a.invoice_id !== null),
    )
    .slice(0, INVOICES_SHOWN);
  const ids = first.map((row) => row.contract_id);
  const [contracts, fees, brands] = await Promise.all([
    ids.length > 0 ? loadContracts(undefined, ids) : [],
    loadMonthlyFees(ids),
    first.length > 0
      ? db
          .from("brands")
          .select("id, account_manager_id")
          .in(
            "id",
            first.map((row) => row.brand_id),
          )
      : null,
  ]);
  const managers = new Map(
    ((brands?.data ?? []) as { id: string; account_manager_id: string }[]).map(
      (row) => [row.id, row.account_manager_id],
    ),
  );
  const names = await namesOf([...managers.values()]);
  const brandOf = new Map(
    (contracts ?? []).map((row) => [row.id, row.brand.name]),
  );
  return {
    sent: sent.count,
    unsent: due.length,
    feesKnown: fees !== null,
    rows: first.map((row) => ({
      contract_id: row.contract_id,
      invoice_id: row.invoice_id,
      due_by: row.due_by,
      brand: brandOf.get(row.contract_id) ?? null,
      account_manager: names[managers.get(row.brand_id) ?? ""] ?? null,
      monthly_fee: fees?.get(row.contract_id) ?? null,
    })),
  };
}

/** How far the checklist of each deal in onboarding is, by the same records as its own page (onboarding_progress asks onboarding_checklist). */
export async function loadOnboardings(
  deals: readonly PipelineRow[],
): Promise<Map<string, OnboardingState>> {
  await requireMe();
  const db = await createClient();
  const seen = await inParts<{ id: string }>(
    deals.flatMap((deal) => deal.brand_id ?? []),
    (part) => db.from("brands").select("id").in("id", part),
  );
  const brands = new Set((seen ?? []).map((row) => row.id));
  const theirs = deals.filter((d) => d.brand_id && brands.has(d.brand_id));
  const progress = await inParts<{
    opportunity_id: string;
    done: number;
    total: number;
  }>(
    theirs.map((deal) => deal.id),
    (part) =>
      // Not in the generated types yet (P5-FIX); the casts go when they are made again.
      db.rpc(
        "onboarding_progress" as never,
        { p_opportunity_ids: part } as never,
      ),
  );
  const found = new Map((progress ?? []).map((p) => [p.opportunity_id, p]));
  return new Map(
    deals.map((deal): [string, OnboardingState] => {
      const known = found.get(deal.id);
      return [
        deal.id,
        seen === null
          ? { state: "error" }
          : deal.brand_id === null
            ? { state: "none" }
            : !brands.has(deal.brand_id)
              ? { state: "hidden" }
              : progress === null
                ? { state: "error" }
                : known
                  ? { state: "started", done: known.done, total: known.total }
                  : { state: "none" },
      ];
    }),
  );
}
