import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import type { AlertBadgeCount } from "@/app/(app)/tasks/_shared/alert-badges";
import type { InvoiceRow, PaymentRow } from "./model";

/**
 * Billing reads (docs/02 F20), as the signed-in person: RLS decides every row
 * (docs/04 §3). Client brands only: every query asks for brands.kind
 * 'client', so an internal brand never enters a list or a total.
 *
 * TODO(Q-08): the default is B, invoices typed in the panel or imported from
 * CSV. When Finance Invoice has an API, the sync-finance edge function writes
 * the same tables (source finance_invoice); these reads stay as they are.
 */

/** Rows per list. A list that reaches it says so, and its total is of the rows shown. */
export const BILLING_LIMIT = 500;

const PERSON = "full_name, display_name";
const BRAND = "brand:brands!inner(id, slug, name, kind)";
const INVOICE =
  "id, kind, number, period_month, issued_on, due_on, amount, gst, total, status, sent_on, paid_on, pdf_url, source, " +
  `${BRAND}, contract:contracts(id, number), ` +
  `sender:people!invoices_sent_by_fkey(${PERSON}), ` +
  "payments(id, amount, received_on, method, reference, tds, cancelled_at, cancel_reason, " +
  `canceller:people!payments_cancelled_by_fkey(${PERSON}))`;

interface Person {
  full_name: string;
  display_name: string | null;
}
interface InvoiceRaw extends Omit<InvoiceRow, "sent_by" | "payments"> {
  sender: Person | null;
  payments: (PaymentRow & { canceller: Person | null })[] | null;
}

const nameOf = (person: Person | null) =>
  person ? person.display_name || person.full_name : null;

function toInvoice({ sender, payments, ...raw }: InvoiceRaw): InvoiceRow {
  return {
    ...raw,
    sent_by: nameOf(sender),
    payments: (payments ?? [])
      .map(({ canceller, ...p }) => ({ ...p, cancelled_by: nameOf(canceller) }))
      .sort((a, b) => b.received_on.localeCompare(a.received_on)),
  };
}

export type InvoiceFilter = "unsent" | "unpaid" | "all";

/**
 * Whether RLS returns this brand's invoices and contracts to the person
 * (can_see_brand_fees is their select policy). Without it an empty list would
 * read as "no invoices". Null when the read failed.
 */
export async function loadSeesBilling(
  brandId: string,
): Promise<boolean | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_see_brand_fees", {
    p_brand_id: brandId,
  });
  return error ? null : data === true;
}

/** Null when the read failed. */
export async function loadInvoices(
  filter: InvoiceFilter,
  brandId?: string,
  /** Only so many of them, the first ones. */
  most = BILLING_LIMIT,
): Promise<InvoiceRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("invoices")
    .select(INVOICE)
    .eq("brand.kind", "client");
  if (brandId) query = query.eq("brand_id", brandId);
  if (filter === "unsent") query = query.in("status", ["draft", "not_sent"]);
  if (filter === "unpaid")
    query = query
      .in("status", ["sent", "partially_paid"])
      .neq("kind", "credit_note");
  const { data, error } = await (
    filter === "all"
      ? query.order("period_month", { ascending: false, nullsFirst: false })
      : query.order("due_on", { ascending: true, nullsFirst: false })
  )
    .order("created_at", { ascending: false })
    .limit(most);
  if (error || !data) return null;
  return (data as unknown as InvoiceRaw[]).map(toInvoice);
}

export async function loadInvoice(
  id: string,
): Promise<InvoiceRow | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("invoices")
    .select(INVOICE)
    .eq("id", id)
    .eq("brand.kind", "client")
    .maybeSingle();
  if (error) return "error";
  return data ? toInvoice(data as unknown as InvoiceRaw) : null;
}

export interface ReceivedPayment extends PaymentRow {
  invoice: {
    id: string;
    number: string | null;
    kind: EnumValue<"invoice_kind">;
    period_month: string | null;
    brand: { id: string; slug: string; name: string };
  };
}

/** Payments received in a month ("YYYY-MM"), newest first; cancelled ones are only on their invoice. */
export async function loadPayments(
  month: string,
  nextMonth: string,
): Promise<ReceivedPayment[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .select(
      `id, amount, received_on, method, reference, tds, cancelled_at, cancel_reason, invoice:invoices!inner(id, number, kind, period_month, ${BRAND})`,
    )
    .eq("invoice.brand.kind", "client")
    .is("cancelled_at", null)
    .gte("received_on", `${month}-01`)
    .lt("received_on", `${nextMonth}-01`)
    .order("received_on", { ascending: false })
    .limit(BILLING_LIMIT);
  if (error || !data) return null;
  return data as unknown as ReceivedPayment[];
}

export interface BillingContract {
  id: string;
  number: string | null;
  pricing_model: EnumValue<"pricing_model">;
  status: EnumValue<"contract_status">;
  start_on: string;
  renewal_on: string | null;
  payment_terms_days: number | null;
  gst_rate: number | null;
  /** The day it was loaded from a file; null for a contract made in the panel. */
  imported_on?: string | null;
  /** Somebody decided to end it: its date is its last day, not a renewal. */
  end_decided_at?: string | null;
  brand: { id: string; slug: string; name: string };
}

/** Client contracts: active ones, every one of a brand, or the ones named. Soonest renewal first. */
export async function loadContracts(
  brandId?: string,
  ids?: readonly string[],
): Promise<BillingContract[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("contracts")
    .select(
      `id, number, pricing_model, status, start_on, renewal_on, payment_terms_days, gst_rate, imported_on, end_decided_at, ${BRAND}`,
    )
    .eq("brand.kind", "client");
  query = ids
    ? query.in("id", [...ids])
    : brandId
      ? query.eq("brand_id", brandId)
      : query.eq("status", "active");
  const { data, error } = await query
    .order("renewal_on", { ascending: true, nullsFirst: false })
    .limit(BILLING_LIMIT);
  if (error || !data) return null;
  return data as unknown as BillingContract[];
}

/** Monthly fees by contract (docs/04 §6: contracts_public shows them to the fee readers only). Null when the read failed. */
export async function loadMonthlyFees(
  ids: readonly string[],
): Promise<Map<string, number | null> | null> {
  await requireMe();
  const fees = new Map<string, number | null>();
  if (ids.length === 0) return fees;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("contracts_public")
    .select("id, monthly_fee")
    .in("id", [...ids]);
  if (error || !data) return null;
  for (const row of data as {
    id: string;
    monthly_fee: number | null;
  }[])
    fees.set(row.id, row.monthly_fee);
  return fees;
}

export interface DueInvoice {
  contract_id: string;
  brand_id: string;
  month: string;
  /** Null for a contract that started after the due day, in its first month. */
  due_by: string | null;
  invoice_id: string | null;
}

/**
 * Contracts whose invoice for the month is not sent: the active ones and, for
 * a past month, those with an open alert. The database
 * works it out (public.invoices_to_send), the same way as the
 * invoice_not_sent alert (G-16).
 */
export async function loadDueInvoices(
  month: string,
): Promise<DueInvoice[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("invoices_to_send", {
    p_month: `${month}-01`,
  });
  if (error || !Array.isArray(data)) return null;
  return data as DueInvoice[];
}

/** When each brand last held an account review; brands with none are left out. Null when the read failed. */
export async function loadLastReviews(
  brandIds: readonly string[],
): Promise<Map<string, string> | null> {
  await requireMe();
  const last = new Map<string, string>();
  if (brandIds.length === 0) return last;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("calls")
    .select("brand_id, held_at")
    .eq("kind", "account_review")
    .in("brand_id", [...new Set(brandIds)])
    .not("held_at", "is", null)
    .not("status", "in", "(cancelled,no_show)")
    .lte("held_at", new Date().toISOString())
    .order("held_at", { ascending: false })
    .limit(1000);
  if (error || !data) return null;
  for (const row of data as { brand_id: string; held_at: string }[])
    if (!last.has(row.brand_id)) last.set(row.brand_id, row.held_at);
  return last;
}

/** Client brands Finance can invoice without a contract. */
export async function loadClientBrands(): Promise<
  { id: string; name: string }[] | null
> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, name")
    .eq("kind", "client")
    .order("name")
    .limit(1000);
  if (error || !data) return null;
  return data as { id: string; name: string }[];
}

/** Open alerts on invoices or contracts (public.alert_badges_for: RLS decides, G-16). */
export async function loadBillingAlerts(
  recordType: "invoice" | "contract",
  ids: readonly string[],
): Promise<Map<string, AlertBadgeCount>> {
  await requireMe();
  const map = new Map<string, AlertBadgeCount>();
  const keys = [...new Set(ids)].slice(0, 500);
  if (keys.length === 0) return map;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("alert_badges_for", {
    p_keys: keys.map((id) => ({ record_type: recordType, record_id: id })),
  });
  if (error || !Array.isArray(data)) return map;
  for (const row of data)
    map.set(row.record_id, {
      recordId: row.record_id,
      open: row.open_count,
      severity: row.top_severity,
      alertId: row.newest_alert_id,
    });
  return map;
}
