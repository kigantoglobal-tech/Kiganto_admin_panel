import type { EnumValue } from "@/lib/enums";
import { formatRupees } from "@/lib/format";

/**
 * Billing figures (G-08, G-10): whole paise only, totals are sums, and an
 * amount that is not recorded is counted as missing, never as zero.
 */

export interface PaymentRow {
  id: string;
  amount: number;
  received_on: string;
  method: EnumValue<"payment_method"> | null;
  reference: string | null;
  /** Tax the client withheld (TODO(Q-08)): it settles the invoice, but is never money received. */
  tds: number | null;
  /** Set when it was cancelled (never deleted, G-02): it then counts nowhere. */
  cancelled_at: string | null;
  cancel_reason: string | null;
  cancelled_by?: string | null;
}

export interface InvoiceRow {
  id: string;
  kind: EnumValue<"invoice_kind">;
  number: string | null;
  period_month: string | null;
  issued_on: string | null;
  due_on: string | null;
  amount: number;
  gst: number | null;
  total: number | null;
  status: EnumValue<"invoice_status">;
  sent_on: string | null;
  paid_on: string | null;
  pdf_url: string | null;
  source: EnumValue<"invoice_source"> | null;
  brand: { id: string; slug: string; name: string };
  contract: { id: string; number: string | null } | null;
  sent_by: string | null;
  payments: PaymentRow[];
}

/** What the client owes for it: the total, else amount + GST; null when neither is recorded. */
export function amountDue(
  row: Pick<InvoiceRow, "amount" | "gst" | "total">,
): number | null {
  if (row.total !== null) return row.total;
  return row.gst === null ? null : row.amount + row.gst;
}

export function livePayments<P extends Pick<PaymentRow, "cancelled_at">>(
  payments: readonly P[],
): P[] {
  return payments.filter((p) => p.cancelled_at === null);
}

/** Money received: never the TDS, and no cancelled payment. */
export function received(row: Pick<InvoiceRow, "payments">): number {
  return livePayments(row.payments).reduce((sum, p) => sum + p.amount, 0);
}

export function tdsWithheld(row: Pick<InvoiceRow, "payments">): number {
  return livePayments(row.payments).reduce((sum, p) => sum + (p.tds ?? 0), 0);
}

/**
 * Still to be paid: what is due less what was received and the TDS withheld.
 * Null when what is due is not recorded; negative when overpaid. An invoice
 * marked paid with no payment recorded (a CSV import) owes nothing.
 */
export function balance(
  row: Pick<InvoiceRow, "amount" | "gst" | "total" | "payments" | "status">,
): number | null {
  if (row.status === "paid" && livePayments(row.payments).length === 0)
    return 0;
  const due = amountDue(row);
  return due === null ? null : due - received(row) - tdsWithheld(row);
}

export interface Total {
  sum: number;
  /** Rows whose amount is not recorded, so not in the sum. */
  missing: number;
}

export function totalOf(values: readonly (number | null)[]): Total {
  return values.reduce<Total>(
    (t, v) =>
      v === null ? { ...t, missing: t.missing + 1 } : { ...t, sum: t.sum + v },
    { sum: 0, missing: 0 },
  );
}

/** "₹1,25,000.00", "₹1,25,000.00, and 1 invoice with no total recorded", or "data incomplete". */
export function totalText(total: Total): string {
  if (total.missing === 0) return formatRupees(total.sum, { paise: "always" });
  const missing = `${total.missing} invoice${total.missing === 1 ? "" : "s"} with no total recorded`;
  return total.sum === 0
    ? `data incomplete: ${missing}`
    : `${formatRupees(total.sum, { paise: "always" })}, and ${missing}`;
}

export function isUnpaid(row: Pick<InvoiceRow, "kind" | "status">): boolean {
  return (
    row.kind !== "credit_note" &&
    (row.status === "sent" || row.status === "partially_paid")
  );
}

/** Overdue is derived (spec invoice_status): sent or part paid, and past its due date. */
export function isOverdue(
  row: Pick<InvoiceRow, "kind" | "status" | "due_on">,
  today: string,
): boolean {
  return isUnpaid(row) && row.due_on !== null && row.due_on < today;
}

export function isUnsent(row: Pick<InvoiceRow, "status">): boolean {
  return row.status === "draft" || row.status === "not_sent";
}

// ---------------------------------------------------------------- months

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** A "YYYY-MM" from the URL or a month field, else the month `today` falls in. */
export function pickMonth(value: string | undefined, today: string): string {
  return value && MONTH.test(value) ? value : today.slice(0, 7);
}

export function shiftMonth(month: string, by: number): string {
  const [y, m] = month.split("-").map(Number);
  const index = y * 12 + (m - 1) + by;
  return `${String(Math.floor(index / 12)).padStart(4, "0")}-${String((index % 12) + 1).padStart(2, "0")}`;
}

const NAMES =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "December 2026" from "2026-12" or "2026-12-01". */
export function monthText(value: string | null): string {
  const match = value ? MONTH.exec(value.slice(0, 7)) : null;
  return match ? `${NAMES[Number(match[2]) - 1]} ${match[1]}` : "No month";
}

/** GST on an amount at a percent such as 18 or 12.5, in whole paise, half up (integers only, G-08). */
export function gstOf(amount: number, percent: number): number {
  const hundredths = BigInt(Math.round(percent * 100));
  return Number((BigInt(amount) * hundredths + BigInt(5000)) / BigInt(10000));
}

/** How an invoice is named on screen: its number, else what it is. */
export function invoiceName(
  row: Pick<InvoiceRow, "number" | "kind" | "period_month">,
): string {
  if (row.number) return row.number;
  const kind =
    row.kind === "pro_forma"
      ? "Pro forma"
      : row.kind === "credit_note"
        ? "Credit note"
        : "Tax invoice";
  return row.period_month
    ? `${kind}, ${monthText(row.period_month)} (no number)`
    : `${kind} (no number)`;
}
