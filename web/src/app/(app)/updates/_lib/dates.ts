import { istDateKey } from "@/lib/format";

/**
 * Calendar days as "YYYY-MM-DD" strings, IST (G-09). Only for building links
 * and ranges: which days are working days, and when an update is due or late,
 * is the database's (work.is_working_day, work.daily_update_due through
 * daily_update_board and the triggers), never computed here.
 */

const DAY_MS = 86_400_000;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A real calendar day written as YYYY-MM-DD. */
export function isIsoDay(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = ISO_DAY.exec(value);
  if (!match) return false;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return (
    date.getUTCFullYear() === y &&
    date.getUTCMonth() === m - 1 &&
    date.getUTCDate() === d
  );
}

function toUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Today in India. */
export function istToday(now: Date = new Date()): string {
  return istDateKey(now);
}

export function addDays(day: string, days: number): string {
  return fromUtc(toUtc(day) + days * DAY_MS);
}

/** Whole days from a to b (b - a). */
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

/** ISO weekday, Monday = 1 ... Sunday = 7. */
export function isoWeekday(day: string): number {
  const weekday = new Date(toUtc(day)).getUTCDay();
  return weekday === 0 ? 7 : weekday;
}

/** The Monday of the week the day is in. */
export function mondayOf(day: string): string {
  return addDays(day, 1 - isoWeekday(day));
}

/** The days a to b, both included. */
export function dayRange(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

/**
 * The day an update is written for, from ?date=: a real day, not after today,
 * not more than 60 days back (older ones are not offered). Anything else is
 * today.
 */
export function pickWorkDate(value: string | undefined, today: string): string {
  if (!isIsoDay(value) || value > today) return today;
  return daysBetween(value, today) > 60 ? today : value;
}

/** The first day of the team view's week (?from=), 7 days ending today by default. */
export function pickBoardStart(
  value: string | undefined,
  today: string,
): string {
  const fallback = addDays(today, -6);
  if (!isIsoDay(value) || value > today) return fallback;
  return daysBetween(value, today) > 120 ? fallback : value;
}
