import { MISSING_LABEL } from "@/lib/format";
import { addDays, daysBetween, isIsoDay } from "../../updates/_lib/dates";

/**
 * "Work on this brand" (P1-T26, user decision 2026-12-24 "brand lines
 * only"; docs/04 §3 note 5): the shapes and the pure rules of the section.
 * The rows come from public.brand_work_lines as the signed-in person; the
 * database decides who may read them and which days were owed (G-04, G-09).
 * Nothing here works out a status: it only groups and words what SQL said.
 */

/** brand_work_lines' status words (supabase 20261224640000_26_brand_work_lines.sql). */
export type WorkDayStatus =
  "submitted" | "missing" | "due" | "not_due" | "not_on_brand";

const WORK_DAY_STATUSES: readonly WorkDayStatus[] = [
  "submitted",
  "missing",
  "due",
  "not_due",
  "not_on_brand",
];

export function isWorkDayStatus(value: unknown): value is WorkDayStatus {
  return (
    typeof value === "string" &&
    (WORK_DAY_STATUSES as readonly string[]).includes(value)
  );
}

/** One row of public.brand_work_lines: a person's day, and one of its lines or none. */
export interface WorkLineRow {
  person_id: string;
  person_name: string;
  on_brand: boolean;
  day: string;
  status: WorkDayStatus;
  line_id: string | null;
  task_id: string | null;
  task_key: string | null;
  task_title: string | null;
  task_hidden: boolean;
  /** numeric(4,2): PostgREST sends a number; a string is accepted too. */
  hours: number | string | null;
}

export interface WorkLine {
  id: string;
  task: { id: string; key: string; title: string } | null;
  /** The line names a task the viewer may not read (shown without it). */
  taskHidden: boolean;
  /** Hours in hundredths (numeric(4,2)), so totals never drift; null = not given. */
  hundredths: number | null;
}

export interface WorkDay {
  day: string;
  status: WorkDayStatus;
  lines: WorkLine[];
}

export interface PersonWork {
  id: string;
  name: string;
  days: WorkDay[];
  lineCount: number;
  /** Sum of the hours given, in hundredths. */
  totalHundredths: number;
  linesWithoutHours: number;
  /** Days a member owed an update and it was not submitted (G-10). */
  missingDays: number;
}

/** Hours as hundredths, or null when not given (never 0 for missing, G-10). */
export function toHundredths(value: number | string | null): number | null {
  if (value === null || value === "") return null;
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? Math.round(n * 100) : null;
}

/** "2.5 h", "1 h", "0.25 h". */
export function hoursText(hundredths: number): string {
  const whole = Math.trunc(hundredths / 100);
  const rest = Math.abs(hundredths % 100);
  if (rest === 0) return `${whole} h`;
  const frac = String(rest).padStart(2, "0").replace(/0$/, "");
  return `${whole}.${frac} h`;
}

/**
 * Groups the rows by person (in the database's order: by name) and day.
 * Days a person was not on the brand and logged nothing to it are left out;
 * everything else is kept, so a missing day shows as missing.
 */
export function groupWork(rows: readonly WorkLineRow[]): PersonWork[] {
  const people: PersonWork[] = [];
  const byId = new Map<string, PersonWork>();
  for (const row of rows) {
    let person = byId.get(row.person_id);
    if (!person) {
      person = {
        id: row.person_id,
        name: row.person_name,
        days: [],
        lineCount: 0,
        totalHundredths: 0,
        linesWithoutHours: 0,
        missingDays: 0,
      };
      byId.set(row.person_id, person);
      people.push(person);
    }
    if (row.status === "not_on_brand" && !row.line_id) continue;
    let day = person.days.at(-1);
    if (!day || day.day !== row.day) {
      day = { day: row.day, status: row.status, lines: [] };
      person.days.push(day);
      if (row.status === "missing") person.missingDays += 1;
    }
    if (row.line_id) {
      const hundredths = toHundredths(row.hours);
      day.lines.push({
        id: row.line_id,
        task:
          row.task_id && row.task_key && row.task_title
            ? { id: row.task_id, key: row.task_key, title: row.task_title }
            : null,
        taskHidden: row.task_hidden,
        hundredths,
      });
      person.lineCount += 1;
      if (hundredths === null) person.linesWithoutHours += 1;
      else person.totalHundredths += hundredths;
    }
  }
  return people.filter((p) => p.days.length > 0);
}

/** What a day without a line says (G-10: missing is missing, never zero). */
export const DAY_TEXT: Readonly<Record<WorkDayStatus, string>> = {
  submitted: "Submitted, no lines for this brand",
  missing: MISSING_LABEL.update,
  due: "Due today, not submitted yet",
  not_due: "No update due",
  not_on_brand: "Not on the brand",
};

/** A person's total, e.g. "4.5 h in 3 lines", with what is missing said plainly. */
export function totalText(person: PersonWork): string {
  const parts: string[] = [];
  if (person.lineCount === 0) parts.push("No lines for this brand");
  else {
    const given = person.lineCount - person.linesWithoutHours;
    parts.push(
      given > 0
        ? `${hoursText(person.totalHundredths)} in ${plural(person.lineCount, "line")}`
        : `${plural(person.lineCount, "line")}, hours not given`,
    );
    if (given > 0 && person.linesWithoutHours > 0)
      parts.push(`${plural(person.linesWithoutHours, "line")} without hours`);
  }
  if (person.missingDays > 0)
    parts.push(`${plural(person.missingDays, "day")} not submitted`);
  return parts.join(" · ");
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** The longest range brand_work_lines answers (31 days, both ends included). */
export const MAX_RANGE_DAYS = 31;
/** The default: the last 7 days, today included. */
export const DEFAULT_RANGE_DAYS = 7;

/**
 * The range from ?from= and ?to=: real days, to not after today, from not
 * after to, at most 31 days (a longer one keeps its end and is shortened).
 * Anything else falls back to the last 7 days.
 */
export function pickRange(
  fromValue: string | undefined,
  toValue: string | undefined,
  today: string,
): { from: string; to: string; shortened: boolean } {
  const to = isIsoDay(toValue) && toValue <= today ? toValue : today;
  let from =
    isIsoDay(fromValue) && fromValue <= to
      ? fromValue
      : addDays(to, 1 - DEFAULT_RANGE_DAYS);
  let shortened = false;
  if (daysBetween(from, to) >= MAX_RANGE_DAYS) {
    from = addDays(to, 1 - MAX_RANGE_DAYS);
    shortened = true;
  }
  return { from, to, shortened };
}
