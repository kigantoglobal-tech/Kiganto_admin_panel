import type { EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";

/**
 * Ending, pausing, resuming and reopening a contract (docs/02 F20): what the
 * Billing tab says and offers. The database decides (public.move_contract).
 */
export interface LifeContract {
  id: string;
  number: string | null;
  status: EnumValue<"contract_status">;
  end_on: string | null;
  paused_on: string | null;
  status_reason: string | null;
  end_decided_at: string | null;
  end_reason: string | null;
  ended_at: string | null;
  updated_at: string;
}

export interface LifeEvent {
  contract_id: string;
  at: string;
  what: string;
  day: string | null;
  reason: string | null;
  who: string;
}

export const MOVES = ["end", "keep", "pause", "resume", "reopen"] as const;
export type Move = (typeof MOVES)[number];

const day = (value: string | null) =>
  formatDate(value, { year: "always", missing: "no day recorded" });

/** What can be done with it now. Reopening: for 7 days after it ended (TODO(user question, 2026-12-27)). */
export function movesOf(
  row: Pick<LifeContract, "status" | "end_decided_at" | "ended_at">,
  now: number,
): Move[] {
  if (row.status === "ended")
    return row.ended_at && now - Date.parse(row.ended_at) <= 7 * 86_400_000
      ? ["reopen"]
      : [];
  if (row.status !== "active" && row.status !== "paused") return [];
  return [
    row.end_decided_at ? "keep" : "end",
    row.status === "active" ? "pause" : "resume",
  ];
}

/** Where a contract stands, in a sentence. */
export function stateText(row: LifeContract): string {
  const why = row.status_reason ? ` Reason: ${row.status_reason}` : "";
  if (row.status === "ended") return `Ended on ${day(row.end_on)}.${why}`;
  const plan = row.end_decided_at
    ? `Ends on ${day(row.end_on)}.${row.end_reason ? ` Reason: ${row.end_reason}` : ""}`
    : row.end_on
      ? `Its term runs to ${day(row.end_on)}. It does not end by itself: renew it or end it.`
      : "No end planned.";
  if (row.status === "paused")
    return `Paused since ${day(row.paused_on)}.${why}${row.end_decided_at ? ` ${plan}` : ""}`;
  return plan;
}

/** One line of the history. */
export function eventText(event: LifeEvent): string {
  const on = event.day ? day(event.day) : null;
  switch (event.what) {
    case "started":
      return "Became active";
    case "end_planned":
      return `End planned for ${on ?? "a day"}`;
    case "end_withdrawn":
      return on
        ? `Planned end taken back, its term runs to ${on}`
        : "Planned end taken back";
    case "ended":
      return on ? `Ended, last day ${on}` : "Ended";
    case "paused":
      return on ? `Paused from ${on}` : "Paused";
    case "resumed":
      return on ? `Resumed from ${on}` : "Resumed";
    case "reopened":
      return on ? `Reopened, its term runs to ${on}` : "Reopened";
    case "cancelled":
      return "Cancelled";
    default:
      return "Changed";
  }
}

/** What the brand's own status does to its deliverables (deliverables.period, brand_stops). */
export function deliverablesText(brand: EnumValue<"brand_status">): string {
  switch (brand) {
    case "notice":
      return "The brand is on notice, so its deliverables stop after the latest last day of its contracts.";
    case "paused":
      return "The brand is paused, so no deliverables are asked for meanwhile.";
    case "churned":
      return "The brand is marked as churned, so no deliverables are asked for.";
    default:
      return "Deliverables and client reports go on, because they follow the signed SOW and the brand's own status, and that stays as it is. On notice, deliverables stop after the last day of the contracts; churned, both stop at once.";
  }
}

/** What another end date does to a planned end (private.check_contract_move). */
export function endHint(contract: {
  status: string;
  end_on: string | null;
  end_decided_at: string | null;
}): string {
  if (contract.end_decided_at === null || contract.status === "ended")
    return "Empty means it keeps running.";
  return `This contract is to end on ${formatDate(contract.end_on, { year: "always" })}. Another date, or none, takes that end back: it then runs on until somebody ends it on the brand's Billing tab.`;
}
