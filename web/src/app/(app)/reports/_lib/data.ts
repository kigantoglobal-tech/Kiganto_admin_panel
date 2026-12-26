import {
  PERSON_EMBED,
  person,
  type PersonEmbed,
} from "@/app/(app)/decisions/_lib/registers";
import type { EnumValue } from "@/lib/enums";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type ReportData,
  type ReportKind,
  type ReportRef,
  type ReportStatus,
  readData,
} from "./model";

/** Reads of the client reports (P3-T09), as the signed-in person: RLS decides every row (G-04, G-05). */

export interface BrandRef {
  id: string;
  slug: string;
  name: string;
}
export interface ReportRow extends ReportRef {
  brand: BrandRef;
}

export const REPORT_LIMIT = 200;
const COLUMNS =
  "id, kind, period_start, due_at, sent_at, status, status_note, channel, revision";
const BRAND = "brand:brands!inner(id, slug, name)";

export interface ReportFilter {
  brandId?: string;
  /** YYYY-MM: reports about this month or a day in it. */
  month?: string;
  kind?: ReportKind;
  statuses?: readonly ReportStatus[];
  limit?: number;
}

/** The newest due first; null when they could not be loaded. */
export async function loadReports(
  filter: ReportFilter,
): Promise<{ rows: ReportRow[]; cut: boolean } | null> {
  await requireMe();
  const limit = filter.limit ?? REPORT_LIMIT;
  const supabase = await createClient();
  let query = supabase.from("client_reports").select(`${COLUMNS}, ${BRAND}`);
  if (filter.brandId) query = query.eq("brand_id", filter.brandId);
  if (filter.kind) query = query.eq("kind", filter.kind);
  if (filter.statuses) query = query.in("status", [...filter.statuses]);
  if (filter.month)
    query = query
      .gte("period_start", `${filter.month}-01`)
      .lte("period_start", `${filter.month}-${lastDay(filter.month)}`);
  const { data, error } = await query
    .order("due_at", { ascending: false })
    .order("id")
    .limit(limit + 1);
  if (error || !data) return null;
  const rows = data as unknown as ReportRow[];
  return { rows: rows.slice(0, limit), cut: rows.length > limit };
}

function lastDay(month: string): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** The client brands the person sees, for the filter. */
export async function loadReportBrands(): Promise<BrandRef[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("brands")
    .select("id, slug, name")
    .eq("kind", "client")
    .order("name")
    .limit(500);
  return data ?? [];
}

export interface Delivery {
  id: string;
  channel: string;
  state: EnumValue<"delivery_state">;
  detail: string | null;
  sent_at: string | null;
  delivered_at: string | null;
  read_at: string | null;
  contact: string;
}
export interface Recipient {
  contact_id: string;
  name: string;
  channel: string;
}
export interface ReportDetail extends ReportRow {
  data: ReportData | null;
  data_at: string | null;
  summary: string | null;
  approved_at: string | null;
  approved_by: string | null;
  deliveries: Delivery[];
  /** Who it would go to now; null when that could not be loaded. */
  recipients: Recipient[] | null;
  mayWrite: boolean;
  maySend: boolean;
}

/** One report; null when there is none the person may read, "error" when the database did not answer. */
export async function loadReport(
  id: string,
): Promise<ReportDetail | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("client_reports")
    .select(
      `${COLUMNS}, data, data_at, summary, approved_at, ${BRAND}, ` +
        `approver:people!client_reports_approved_by_fkey(${PERSON_EMBED})`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const { approver, ...row } = data as unknown as ReportRow & {
    data: unknown;
    data_at: string | null;
    summary: string | null;
    approved_at: string | null;
    approver: PersonEmbed | null;
  };
  const [deliveries, recipients, write, send] = await Promise.all([
    supabase
      .from("client_report_deliveries")
      .select(
        "id, channel, state, detail, sent_at, delivered_at, read_at, contact:brand_contacts(name)",
      )
      .eq("report_id", id)
      .eq("revision", row.revision)
      .order("created_at")
      .order("id"),
    supabase.rpc("client_report_recipients", {
      p_brand_id: row.brand.id,
      p_kind: row.kind,
    }),
    supabase.rpc("can_write_client_report", { p_brand_id: row.brand.id }),
    supabase.rpc("can_send_client_report", { p_brand_id: row.brand.id }),
  ]);
  if (deliveries.error) return "error";
  return {
    ...row,
    data: readData(row.data),
    approved_by: person(approver)?.name ?? null,
    deliveries: (
      (deliveries.data ?? []) as unknown as (Omit<Delivery, "contact"> & {
        contact: { name: string } | null;
      })[]
    ).map((d) => ({ ...d, contact: d.contact?.name ?? "A contact" })),
    recipients: recipients.error
      ? null
      : ((recipients.data ?? []) as Recipient[]),
    mayWrite: !write.error && write.data === true,
    maySend: !send.error && send.data === true,
  };
}

export interface DailySetup {
  /** settings.client_daily_report_time, "07:30". */
  time: string | null;
  recipients: Recipient[] | null;
  /** An ad account whose numbers were read at least once. */
  hasNumbers: boolean | null;
}

/** What the brand's Reports tab says about its daily report. */
export async function loadDailySetup(brandId: string): Promise<DailySetup> {
  await requireMe();
  const supabase = await createClient();
  const [time, recipients, accounts] = await Promise.all([
    supabase
      .from("settings")
      .select("value")
      .eq("key", "client_daily_report_time")
      .maybeSingle(),
    supabase.rpc("client_report_recipients", {
      p_brand_id: brandId,
      p_kind: "daily",
    }),
    supabase
      .from("ad_accounts")
      .select("id")
      .eq("brand_id", brandId)
      .not("history_read_at", "is", null)
      .limit(1),
  ]);
  const value: unknown = time.data?.value;
  return {
    time:
      typeof value === "string" && /^\d{2}:\d{2}$/.test(value) ? value : null,
    recipients: recipients.error
      ? null
      : ((recipients.data ?? []) as Recipient[]),
    hasNumbers: accounts.error ? null : (accounts.data ?? []).length > 0,
  };
}
