import type { AppRole, EnumValue, Tone } from "@/lib/enums";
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
  /** The days this SOW version runs, to the brand's last day at most; no last day: open-ended. */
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
  /** The brand was paused on a day of this month; paused days are not due. */
  was_paused: boolean;
  /** Finished work of the line without a date: it counts in no month. */
  undated: number;
}

export interface SowPeriod {
  status: EnumValue<"sow_status">;
  start_on: string | null;
  end_on: string | null;
  signed_on: string | null;
  /** Loaded from a file on this day (sows.csv). */
  imported_on?: string | null;
  /** The deal it belongs to; none for a scope from a file. */
  opportunity_id?: string | null;
}

/** A signed scope that came from a file (sows.csv): a client from before the panel. */
export interface LoadedScope extends SowPeriod {
  id: string;
  imported_on: string;
  version: string;
  /** The contract's number; null when the reader may not see it. */
  contract: string | null;
}

/**
 * Who loads such a scope also ends it: who approves a SOW, the Business Head and
 * the Founder (private.loads_sows). UI only: the database decides.
 */
export function endsScopes(role: AppRole | undefined): boolean {
  return role === "founder" || role === "business_head";
}

/** The rows of `sows` that are such scopes and not over. */
export interface ScopeRow extends SowPeriod {
  id: string;
  updated_at: string;
  contract: { number: string | null } | null;
}
export const SCOPE_COLUMNS =
  "id, status, start_on, end_on, signed_on, imported_on, updated_at, contract:contracts(number)";
export function loadedScopes(
  rows: readonly ScopeRow[],
  today: string,
): LoadedScope[] {
  return rows.flatMap(({ updated_at, contract, imported_on, ...s }) =>
    imported_on && s.status === "signed" && (!s.end_on || s.end_on >= today)
      ? [
          {
            ...s,
            imported_on,
            version: updated_at,
            contract: contract?.number ?? null,
          },
        ]
      : [],
  );
}

/** How long it can be taken back, as end_loaded_sow has it. TODO(user question, 2026-12-27). */
const TAKE_BACK_DAYS = 30;
export function canTakeBack(importedOn: string, today: string): boolean {
  const days = (Date.parse(today) - Date.parse(importedOn)) / 86_400_000;
  return days < TAKE_BACK_DAYS;
}

const QTY = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 2 });
export const qty = (value: number): string => QTY.format(value);

/** The count and the Team Lead's correction, never below nothing. */
export function deliveredTotal(row: DeliverableRow): number {
  return Math.max(0, (row.delivered_qty ?? 0) + (row.correction_qty ?? 0));
}

export function deliveredText(row: DeliverableRow): string {
  if (row.delivered_qty === null) return "Not counted yet";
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
export function periodText(
  row: DeliverableRow,
  today: string,
  /** The day this line's scope was loaded from a file, if it was. */
  loadedOn?: string,
): string | null {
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
    return to < today
      ? `This SOW ran from ${formatDate(from)} to ${formatDate(to)}.`
      : `This SOW runs from ${formatDate(from)} to ${formatDate(to)}.`;
  if (from && from === loadedOn)
    return `Counted since ${formatDate(from)}, when this SOW was loaded from a file.`;
  if (from) return `This SOW runs since ${formatDate(from)}.`;
  if (to && to < today)
    return `This SOW ran until ${formatDate(to)}; it ended or a newer one replaced it.`;
  if (to) return `This SOW runs until ${formatDate(to)}.`;
  return null;
}

/** Finished work that names no date counts in no month; said, so that someone adds it (G-10). */
export function undatedText(count: number): string | null {
  if (count === 0) return null;
  return count === 1
    ? "1 finished piece of work on this line has no date, so it is not counted. Add the date it was published, delivered or closed."
    : `${count} finished pieces of work on this line have no date, so they are not counted. Add the dates they were published, delivered or closed.`;
}

export function lineStatus(
  row: DeliverableRow,
  isCurrent: boolean,
): { text: string; tone: Tone } | null {
  if (row.behind) return { text: "Behind", tone: "attention" };
  if (!row.planned_qty || row.delivered_qty === null) return null;
  const done = deliveredTotal(row);
  if (done >= row.planned_qty) return { text: "Done", tone: "ok" };
  if (isCurrent) return null;
  const due = row.expected_qty ?? row.planned_qty;
  if (due === 0) return null; // no day of it was due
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
          text: "What is planned and delivered each month shows here once the client has signed the SOW. For a client from before the panel, the Business Head or the Founder loads what was signed, under Imports.",
        };
  const title = "Nothing is planned this month";
  if (brand.status === "paused" || brand.status === "churned")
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
  if (brand.status === "notice")
    return {
      title,
      text: "The brand is on notice. No month is opened after its last day; until then the lines of the signed SOW are added overnight.",
    };
  // A loaded line opens the month at once, so there is none.
  if (running.every((s) => s.imported_on))
    return {
      title: "Its lines are not loaded yet",
      text: "What the client signed came from a file, without what is delivered each month. The Business Head or the Founder loads that with sow_items.csv, under Imports.",
    };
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
