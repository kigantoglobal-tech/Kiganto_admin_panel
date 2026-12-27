import { hoursText, toHundredths } from "../../brands/_lib/work";

/**
 * The lines of a daily update (docs/02 F10): a task or a client, and the
 * hours. All of it is optional. The database holds the same limits
 * (20261227110000_07g_daily_update_lines.sql); here they only save a round
 * trip and say which line it is.
 */

/** A stored line. The names are null when the reader may not open the record. */
export interface TimeLine {
  id: string;
  task_id: string | null;
  brand_id: string | null;
  /** null = not given, never shown as 0 (G-10). */
  hours: number | string | null;
  task_key: string | null;
  task_title: string | null;
  brand_name: string | null;
}

/** What a person may log time to on a day (public.my_daily_update). */
export interface TimeChoices {
  tasks: {
    id: string;
    key: string;
    title: string;
    brand: string | null;
    /** They moved it on that day. */
    moved: boolean;
  }[];
  brands: { id: string; name: string }[];
}

/** A line as it stands in the form. */
export interface LineDraft {
  /** Tells the lines of one form apart; an error names it. */
  key: string;
  /** "task:<id>", "brand:<id>", or "" when nothing is chosen yet. */
  pick: string;
  hours: string;
}

/** A line as public.save_daily_update takes it. */
export type LineInput = ({ task_id: string } | { brand_id: string }) & {
  hours: number | null;
};

const MAX_LINES = 40;
const DAY = 2400;
const PICK =
  /^(task|brand):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export function pickOf(line: Pick<TimeLine, "task_id" | "brand_id">): string {
  return line.task_id ? `task:${line.task_id}` : `brand:${line.brand_id}`;
}

export function toDrafts(lines: readonly TimeLine[]): LineDraft[] {
  return lines.map((line) => ({
    key: line.id,
    pick: pickOf(line),
    hours: line.hours === null ? "" : String(Number(line.hours)),
  }));
}

export function taskLabel(task: {
  key: string;
  title: string;
  brand: string | null;
}): string {
  return `${task.key} · ${task.title}${task.brand ? ` (${task.brand})` : ""}`;
}

/** What a stored line was logged to, in words. */
export function lineName(line: TimeLine): string {
  if (line.task_key && line.task_title)
    return taskLabel({
      key: line.task_key,
      title: line.task_title,
      brand: line.brand_name,
    });
  if (line.task_id)
    return `A task not shared with you${line.brand_name ? ` (${line.brand_name})` : ""}`;
  return line.brand_name ?? "A client not shared with you";
}

export function lineHours(line: TimeLine): string {
  const hundredths = toHundredths(line.hours);
  return hundredths === null ? "hours not given" : hoursText(hundredths);
}

/** "2.5" as hundredths; null when it is empty, "bad" when it is no such number. */
function readHours(text: string): number | null | "bad" {
  const value = text.trim();
  if (value === "") return null;
  if (!/^(\d{1,3}|\d{0,3}\.\d{1,2})$/.test(value)) return "bad";
  const hundredths = toHundredths(value);
  return hundredths === null || hundredths <= 0 || hundredths > DAY
    ? "bad"
    : hundredths;
}

/** The sum of the hours typed so far, "7.5 h", or null when there are none. */
export function dayTotal(drafts: readonly LineDraft[]): string | null {
  let sum = 0;
  for (const draft of drafts) {
    const hours = readHours(draft.hours);
    if (typeof hours === "number") sum += hours;
  }
  return sum === 0 ? null : hoursText(sum);
}

function isDraft(value: unknown): value is LineDraft {
  const line = value as Partial<LineDraft> | null;
  return (
    typeof line === "object" &&
    typeof line?.key === "string" &&
    typeof line.pick === "string" &&
    typeof line.hours === "string"
  );
}

/**
 * The lines the form sent (JSON), checked. A line with nothing in it is left
 * out. Errors come by form field name: "lines.<key>", or "lines" for all.
 */
export function readLines(sent: string | undefined): {
  value: LineInput[];
  errors: Record<string, string>;
} {
  let drafts: unknown;
  try {
    drafts = JSON.parse(sent ?? "");
  } catch {
    drafts = null;
  }
  if (!Array.isArray(drafts) || !drafts.every(isDraft))
    return {
      value: [],
      errors: {
        lines: "The time lines did not arrive. Reload the page and try again.",
      },
    };
  const value: LineInput[] = [];
  const errors: Record<string, string> = {};
  const seen = new Set<string>();
  let sum = 0;
  for (const { key, pick, hours: typed } of drafts) {
    if (pick === "" && typed.trim() === "") continue;
    const [, kind, id] = PICK.exec(pick) ?? [];
    const hours = readHours(typed);
    if (!id) errors[`lines.${key}`] = "Choose a task or a client.";
    else if (seen.has(id))
      errors[`lines.${key}`] =
        "This is in the list twice. Put the hours together in one line.";
    else if (hours === "bad")
      errors[`lines.${key}`] =
        "Give the hours as a number above 0 and up to 24, for example 1.5.";
    else {
      value.push({
        ...(kind === "task" ? { task_id: id } : { brand_id: id }),
        hours: hours === null ? null : hours / 100,
      });
      sum += hours ?? 0;
    }
    if (id) seen.add(id);
  }
  if (sum > DAY)
    errors.lines = `These lines add up to ${hoursText(sum)}. A day has 24.`;
  else if (value.length > MAX_LINES)
    errors.lines = `At most ${MAX_LINES} lines in one update.`;
  return { value, errors };
}

/** The name of the line that was logged to this task or client, for an error of the database. */
export function lineFieldFor(sent: string | undefined, id: string): string {
  const drafts = JSON.parse(sent ?? "[]") as LineDraft[];
  const line = drafts.find((draft) => draft.pick.endsWith(`:${id}`));
  return line ? `lines.${line.key}` : "lines";
}
