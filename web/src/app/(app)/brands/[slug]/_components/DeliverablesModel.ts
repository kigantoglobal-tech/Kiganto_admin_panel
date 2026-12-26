import type { EnumValue, Tone } from "@/lib/enums";
import { enumLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";

/**
 * The month's deliverables of a brand (P2-T04, docs/02 F6): types and texts.
 * The database plans, counts and says what is behind (brand_deliverables);
 * nothing is worked out here but the sum of the count and its correction.
 */

export interface DeliverableRow {
  id: string;
  sow_item_id: string;
  /** First day of the month, YYYY-MM-DD. */
  month: string;
  service: string;
  deliverable: string;
  unit: string | null;
  department: string | null;
  /** The days this SOW version is in force; no last day: open-ended. */
  from_day: string | null;
  to_day: string | null;
  in_force: boolean;
  /** 0: not planned that month. null: the SOW names no quantity. */
  planned_qty: number | null;
  /** Counted from linked work. */
  delivered_qty: number | null;
  correction_qty: number | null;
  correction_note: string | null;
  corrected_by_name: string | null;
  corrected_at: string | null;
  note: string | null;
  /** Due by the end of yesterday, or of the month: the pro-rated plan. */
  expected_qty: number | null;
  behind: boolean;
  can_correct: boolean;
}

export interface SowPeriod {
  status: EnumValue<"sow_status">;
  start_on: string | null;
  end_on: string | null;
  signed_on: string | null;
}

const QTY = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const qty = (value: number): string => QTY.format(value);

/** The count and the Team Lead's correction, never below nothing. */
export function deliveredTotal(row: DeliverableRow): number {
  return Math.max(0, (row.delivered_qty ?? 0) + (row.correction_qty ?? 0));
}

export function deliveredText(row: DeliverableRow): string {
  const done = qty(deliveredTotal(row));
  if (row.planned_qty === null)
    return `${done} delivered, no quantity in the SOW`;
  if (row.planned_qty === 0) return `${done} delivered, not planned this month`;
  return `${done} of ${qty(row.planned_qty)} delivered`;
}

export function correctionText(value: number): string {
  return `${value > 0 ? "+" : "−"}${qty(Math.abs(value))}`;
}

const MONTH = new Intl.DateTimeFormat("en-IN", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});
export const monthName = (month: string): string =>
  MONTH.format(new Date(`${month}T00:00:00Z`));

function lastDay(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
}

/** Says which days count when the SOW does not run the whole month. */
export function periodText(row: DeliverableRow, today: string): string | null {
  const end = lastDay(row.month);
  const from =
    row.from_day && row.from_day > row.month && row.from_day <= end
      ? row.from_day
      : null;
  const to =
    row.to_day && row.to_day < end && row.to_day >= row.month
      ? row.to_day
      : null;
  if (from && from > today) return `This SOW starts on ${formatDate(from)}.`;
  if (from && to)
    return `This SOW ran from ${formatDate(from)} to ${formatDate(to)}.`;
  if (from) return `This SOW runs since ${formatDate(from)}.`;
  if (to && to < today)
    return `This SOW ran until ${formatDate(to)}; it ended or a newer one replaced it.`;
  if (to) return `This SOW ends on ${formatDate(to)}.`;
  return null;
}

export function lineStatus(
  row: DeliverableRow,
  isCurrent: boolean,
): { text: string; tone: Tone } | null {
  if (row.behind) return { text: "Behind", tone: "attention" };
  if (row.planned_qty === null || row.planned_qty === 0) return null;
  const done = deliveredTotal(row);
  if (done >= row.planned_qty) return { text: "Done", tone: "ok" };
  if (isCurrent) return null;
  const due = row.expected_qty ?? row.planned_qty;
  return done >= due
    ? { text: "Done for its days", tone: "ok" }
    : { text: `${qty(due - done)} short`, tone: "attention" };
}

/** Why a month has no lines (G-10: said, not shown as zero). */
export function noPlanText(
  brand: { kind: string; status: EnumValue<"brand_status"> },
  sows: readonly SowPeriod[],
  today: string,
): { title: string; text: string } {
  const signed = sows.filter((s) => s.status === "signed");
  if (signed.length === 0)
    return brand.kind === "internal"
      ? {
          title: "No SOW",
          text: "This is Kiganto's own brand, so no client signs a SOW and nothing is planned here.",
        }
      : {
          title: "No signed SOW yet",
          text: "What is planned and delivered each month shows here once the client has signed the SOW.",
        };
  const title = "Nothing is planned this month";
  if (brand.status !== "active" && brand.status !== "onboarding")
    return {
      title,
      text: `The brand is marked ${enumLabel("brand_status", brand.status).toLowerCase()}, so no month is opened for it.`,
    };
  const running = signed.filter((s) => !s.end_on || s.end_on >= today);
  if (running.length === 0) {
    const ended = signed.map((s) => s.end_on ?? "").sort();
    return {
      title,
      text: `The SOW ended on ${formatDate(ended[ended.length - 1])}.`,
    };
  }
  const starts = running.map((s) => s.start_on ?? s.signed_on ?? "").sort();
  if (starts[0] > today)
    return { title, text: `The SOW starts on ${formatDate(starts[0])}.` };
  return {
    title: "This month is not open yet",
    text: "The lines of the signed SOW are added overnight.",
  };
}

/** What a correction form was filled from; `version` is compared on saving. */
export interface CorrectionValues {
  id: string;
  correction_qty: number | null;
  correction_note: string | null;
  note: string | null;
  version: string;
}

/** Only these three: the count changes all the time and is not the form's. */
export function correctionValues(
  row: Pick<
    DeliverableRow,
    "id" | "correction_qty" | "correction_note" | "note"
  >,
): CorrectionValues {
  const { id, correction_qty, correction_note, note } = row;
  return {
    id,
    correction_qty,
    correction_note,
    note,
    version: JSON.stringify([correction_qty, correction_note, note]),
  };
}

export function deliverablesErrorMessage(
  error: { code?: string | null; details?: string | null } | null,
): string {
  if (error?.details === "correction_note")
    return "Say why the count is corrected.";
  if (error?.details === "correction_below_zero")
    return "The correction takes away more than was counted.";
  if (error?.code === "42501")
    return "Only the Team Lead of the department that delivers this line corrects it.";
  if (error?.code === "23514")
    return "Enter a smaller number for the correction.";
  return "This could not be saved. Try again in a moment.";
}
