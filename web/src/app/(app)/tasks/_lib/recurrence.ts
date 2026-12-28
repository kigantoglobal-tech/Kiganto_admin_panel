import { addDays, isoWeekday } from "@/app/(app)/updates/_lib/dates";

/**
 * When recurring work comes back, as the nightly job reads it
 * (tasks.create_recurring, 06_triggers_work): the same rules, the same days,
 * the same due day. The job decides; this is only for the words and the next
 * dates on the page, because the database has no function a signed-in person
 * may ask. recurrence.test.ts runs it on the job's own test cases.
 */

export const WEEKDAYS = [
  ["MO", "Monday"],
  ["TU", "Tuesday"],
  ["WE", "Wednesday"],
  ["TH", "Thursday"],
  ["FR", "Friday"],
  ["SA", "Saturday"],
  ["SU", "Sunday"],
] as const;
export type Weekday = (typeof WEEKDAYS)[number][0];
const CODES: readonly string[] = WEEKDAYS.map(([code]) => code);

/** The last day of the month, whichever it is. */
export const LAST_DAY = -1;

export type Rhythm =
  | { every: "day" }
  | { every: "week"; days: Weekday[] }
  | { every: "month"; dates: number[] };

interface Read {
  rhythm: Rhythm;
  /** It says something more, which the job passes over. */
  more: boolean;
}

/** What the job makes of a rule; null for one it does not understand and skips. */
function read(rule: string | null): Read | null {
  // btrim, upper, '^RRULE:' and split_part, as the job has them: spaces inside are not forgiven.
  const text = (rule ?? "")
    .replace(/^ +| +$/g, "")
    .toUpperCase()
    .replace(/^RRULE:/, "");
  let every: string | null = null;
  let days: Weekday[] | null = null;
  let dates: number[] | null = null;
  for (const part of text.split(";")) {
    if (part.replace(/ /g, "") === "") continue;
    const [key, value = ""] = part.split("=");
    if (key === "FREQ" && ["DAILY", "WEEKLY", "MONTHLY"].includes(value))
      every = value;
    else if (key === "INTERVAL" && value === "1") continue;
    else if (
      key === "BYDAY" &&
      value.split(",").every((day) => CODES.includes(day))
    )
      days = value.split(",") as Weekday[];
    else if (
      key === "BYMONTHDAY" &&
      /^(-1|[1-9]|[12][0-9]|3[01])(,(-1|[1-9]|[12][0-9]|3[01]))*$/.test(value)
    )
      dates = value.split(",").map(Number);
    else return null;
  }
  if (every === "DAILY")
    return days || dates ? null : { rhythm: { every: "day" }, more: false };
  if (every === "WEEKLY")
    return days && { rhythm: { every: "week", days }, more: dates !== null };
  if (every === "MONTHLY")
    return dates && { rhythm: { every: "month", dates }, more: days !== null };
  return null;
}

export const rhythmOf = (rule: string | null): Rhythm | null =>
  read(rule)?.rhythm ?? null;

/**
 * The rhythm when the form can show all of the rule. Null for one with several
 * days of the month, one with parts the job passes over, and one the job does
 * not understand: the form then keeps the rule as it is until another rhythm
 * is chosen.
 */
export function shownInForm(rule: string | null): Rhythm | null {
  const found = read(rule);
  if (!found || found.more) return null;
  return found.rhythm.every === "month" && found.rhythm.dates.length > 1
    ? null
    : found.rhythm;
}

export function ruleOf(rhythm: Rhythm): string {
  switch (rhythm.every) {
    case "day":
      return "FREQ=DAILY";
    case "week":
      return `FREQ=WEEKLY;BYDAY=${CODES.filter((code) =>
        (rhythm.days as string[]).includes(code),
      ).join(",")}`;
    case "month":
      return `FREQ=MONTHLY;BYMONTHDAY=${rhythm.dates.join(",")}`;
  }
}

const list = (parts: string[]) =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/** "A, B and C"; of many the first six and a number. */
export const namesText = (names: readonly string[]): string =>
  list(
    names.length > 7
      ? [...names.slice(0, 6), `${names.length - 6} others`]
      : [...names],
  );

/** "Every Monday", "Day 25 of every month". A rule the job skips says so. */
export function recurrenceText(rule: string | null): string {
  if ((rule ?? "").trim() === "") return "Not repeated: no days are set";
  const rhythm = rhythmOf(rule);
  if (!rhythm)
    return `Not repeated: the rule "${rule?.trim()}" is not understood`;
  switch (rhythm.every) {
    case "day":
      return "Every working day";
    case "week":
      return `Every ${list(
        WEEKDAYS.filter(([code]) => rhythm.days.includes(code)).map(
          ([, name]) => name,
        ),
      )}`;
    case "month": {
      const numbers = rhythm.dates.filter((d) => d > 0).map(String);
      const words = [
        ...(numbers.length > 0
          ? [`${numbers.length === 1 ? "day" : "days"} ${list(numbers)}`]
          : []),
        ...(rhythm.dates.includes(LAST_DAY) ? ["the last day"] : []),
      ].join(" and ");
      return `${words.charAt(0).toUpperCase()}${words.slice(1)} of every month`;
    }
  }
}

/** The days a person works: their weekdays (Monday is 1), without the company's holidays. */
export interface Works {
  weekdays: readonly number[];
  holidays: ReadonlySet<string>;
}

const isWorkingDay = (day: string, works: Works) =>
  works.weekdays.includes(isoWeekday(day)) && !works.holidays.has(day);

/** Is this one of the rule's days? */
function falls(day: string, rhythm: Rhythm, works: Works): boolean {
  switch (rhythm.every) {
    case "day":
      return isWorkingDay(day, works);
    case "week":
      return rhythm.days.includes(CODES[isoWeekday(day) - 1] as Weekday);
    case "month":
      return (
        rhythm.dates.includes(Number(day.slice(8))) ||
        (rhythm.dates.includes(LAST_DAY) && addDays(day, 1).endsWith("-01"))
      );
  }
}

/** The day a task of that date is due: so many working days later, and never on a day off. */
export function dueDay(day: string, offset: number, works: Works): string {
  // Nobody without a working day (the database refuses to save that too).
  if (works.weekdays.length === 0) return day;
  let due = day;
  let left = offset;
  while (left > 0 || !isWorkingDay(due, works)) {
    due = addDays(due, 1);
    if (left > 0 && isWorkingDay(due, works)) left -= 1;
  }
  return due;
}

/** What stops recurring work, or will: public.recurring_stops, the job's own question. */
export interface Stop {
  /** left, paused, ended, reach or hidden; null: only the last day is known. */
  reason: string | null;
  /** The client's last day: nothing is made for a day after it. */
  lastDay: string | null;
}

/** Why nothing is created for the client, after "Nothing is created: ". */
export function stopText(reason: string, lead: string): string {
  switch (reason) {
    case "left":
      return "the client has left. Choose another client, or switch it off";
    case "paused":
      return "the client is paused. It goes on by itself when the client does";
    case "ended":
      return "the client's contract is over. It goes on by itself with a new one";
    case "reach":
      return `${lead} does not have this client. Choose another client, or see that the department works for it`;
    default:
      return "the client is not active now";
  }
}

/** The next dates of a rule, the first day included. Empty when the job makes nothing of it. */
export function nextDates(
  rule: string | null,
  from: string,
  works: Works,
  count = 3,
): string[] {
  const rhythm = rhythmOf(rule);
  const found: string[] = [];
  if (!rhythm || works.weekdays.length === 0) return found;
  // Day 31 comes at least every second month, so two years are plenty.
  for (let i = 0; i < 731 && found.length < count; i += 1) {
    const day = addDays(from, i);
    if (falls(day, rhythm, works)) found.push(day);
  }
  return found;
}
