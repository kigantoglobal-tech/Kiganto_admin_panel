import type { Holiday } from "./model";

const UNDO_MS = 7 * 86_400_000;

/**
 * A holiday that has not passed is changed or removed; one that has, only
 * removed, and only for 7 days after it was added (public.remove_holiday).
 */
export function holidayMoves(
  row: Pick<Holiday, "day" | "added_at">,
  today: string,
  now: number,
): "change" | "remove" | "none" {
  if (row.day >= today) return "change";
  return now - Date.parse(row.added_at) <= UNDO_MS ? "remove" : "none";
}
