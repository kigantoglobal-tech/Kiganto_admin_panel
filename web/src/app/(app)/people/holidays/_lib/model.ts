import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { isIsoDay } from "@/app/(app)/updates/_lib/dates";
import {
  type DbError,
  peopleErrorMessage,
} from "@/app/(app)/people/_lib/schema";
import type { AppRole } from "@/lib/enums";
import { isTop } from "@/lib/top";

/** /people/holidays (docs/04 §3: everyone reads; HR, the Business Head and the Founder write). */
export interface Holiday {
  id: string;
  /** YYYY-MM-DD. */
  day: string;
  name: string;
  /** When it was put on the list, or put back. */
  added_at: string;
  updated_at: string;
}

/** UI only (G-04): the policies and private.writes_holidays() decide. */
export function keepsHolidays(role: AppRole): boolean {
  return role === "hr" || isTop(role);
}

/** This year, the next one and every year with a holiday, oldest first. */
export function holidayYears(
  rows: readonly Holiday[],
  today: string,
): string[] {
  const now = Number(today.slice(0, 4));
  return [
    ...new Set([
      String(now),
      String(now + 1),
      ...rows.map((row) => row.day.slice(0, 4)),
    ]),
  ].sort();
}

const day = z.string().trim().refine(isIsoDay, "Pick the day.");
const name = z
  .string()
  .trim()
  .min(1, "Give the holiday a name.")
  .max(100, "At most 100 characters.");
const id = z.string().regex(UUID, "Open the page again.");
/** The version the fields were filled from. */
const seen = z.string().min(1, "Open the page again.");

export const addHolidaySchema = z.object({ day, name });
export const changeHolidaySchema = z.object({ id, seen, day, name });
export const removeHolidaySchema = z.object({ id, seen });

/** The database's own sentences (37_holidays), which hold no value. */
const OWN: readonly RegExp[] = [
  /^This holiday has passed, so it stays as it is\.$/,
  /^This holiday has passed and was added more than 7 days ago, so it stays as it is\.$/,
  /^The new day has passed already\. Choose a day from today on\.$/,
  /^This day is in an earlier year\. Check the year\.$/,
  /^This day is more than ten years ahead\. Check the year\.$/,
  /^Give the holiday a name of at most 100 characters\.$/,
  /^A holiday on this day was taken off the list before\. Add that day, and remove this one\.$/,
  /^Only HR, the Business Head or the Founder changes the holidays\.$/,
];
export const CHANGED = /changed or removed after you opened the page/;

export function holidayErrorMessage(error: DbError | null): string {
  if (error?.code === "23505") return "This day is on the list already.";
  const text = error?.message ?? "";
  if (OWN.some((pattern) => pattern.test(text))) return text;
  return peopleErrorMessage(error);
}
