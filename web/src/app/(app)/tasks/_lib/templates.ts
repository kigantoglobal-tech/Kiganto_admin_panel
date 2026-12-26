import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

/**
 * Recurring work (docs/02 F8): the task templates a person may read (their
 * department's, and the company's), as the signed-in person (G-04). A nightly
 * job (tasks.create_recurring) files the tasks of a template 7 days ahead, to
 * the lead of its department.
 */

export interface TaskTemplate {
  id: string;
  name: string;
  /** null: for the whole company. */
  department: string | null;
  recurrence: string | null;
  active: boolean;
  /** What it files, in order. */
  tasks: string[];
}

export const TEMPLATE_LIMIT = 200;

/** Titles of a template's items; the column is free JSON, so anything else is left out. */
export function taskTitles(items: unknown): string[] {
  if (!Array.isArray(items)) return [];
  return items
    .map((item: unknown) =>
      typeof item === "object" && item !== null && "title" in item
        ? (item as { title: unknown }).title
        : null,
    )
    .filter((title): title is string => typeof title === "string")
    .map((title) => title.trim())
    .filter(Boolean);
}

const DAYS: Readonly<Record<string, string>> = {
  MO: "Monday",
  TU: "Tuesday",
  WE: "Wednesday",
  TH: "Thursday",
  FR: "Friday",
  SA: "Saturday",
  SU: "Sunday",
};

const list = (parts: string[]) =>
  parts.length < 2
    ? parts.join("")
    : `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1]}`;

/**
 * The rule in words: "Every Monday", "Day 25 of every month". It reads the
 * same rules as the job; one the job does not understand is never filed, and
 * the words say so.
 */
export function recurrenceText(rule: string | null): string {
  const text = (rule ?? "").trim().toUpperCase().replace("RRULE:", "");
  if (text === "") return "Used by hand, not repeated";
  const unknown = `Not repeated: the rule "${rule?.trim()}" is not understood`;
  const parts = new Map(
    text
      .split(";")
      .filter((part) => part.trim() !== "")
      .map((part) => {
        const [key, value = ""] = part.split("=");
        return [key.trim(), value.trim()] as const;
      }),
  );
  for (const [key, value] of parts)
    if (
      !["FREQ", "INTERVAL", "BYDAY", "BYMONTHDAY"].includes(key) ||
      (key === "INTERVAL" && value !== "1")
    )
      return unknown;
  const days = parts.get("BYDAY")?.split(",");
  const dates = parts.get("BYMONTHDAY")?.split(",").map(Number);
  const daysRight = days?.every((day) => day in DAYS) ?? true;
  const datesRight =
    dates?.every(
      (d) => Number.isInteger(d) && (d === -1 || (d > 0 && d < 32)),
    ) ?? true;
  if (!daysRight || !datesRight) return unknown;
  switch (parts.get("FREQ")) {
    case "DAILY":
      return days || dates ? unknown : "Every working day";
    case "WEEKLY":
      return days ? `Every ${list(days.map((day) => DAYS[day]))}` : unknown;
    case "MONTHLY": {
      if (!dates) return unknown;
      const numbers = dates.filter((d) => d > 0).map(String);
      const named = [
        ...(numbers.length > 0
          ? [`${numbers.length === 1 ? "day" : "days"} ${list(numbers)}`]
          : []),
        ...(dates.includes(-1) ? ["the last day"] : []),
      ].join(" and ");
      return `${named[0].toUpperCase()}${named.slice(1)} of every month`;
    }
    default:
      return unknown;
  }
}

export async function loadTemplates(): Promise<TaskTemplate[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("task_templates")
    .select(
      "id, name, recurrence, active, items, department_id, department:departments(name)",
    )
    .order("name")
    .limit(TEMPLATE_LIMIT);
  if (error || !data) return null;
  return (
    data as unknown as {
      id: string;
      name: string;
      recurrence: string | null;
      active: boolean | null;
      items: unknown;
      department_id: string | null;
      department: { name: string } | null;
    }[]
  ).map((row) => ({
    id: row.id,
    name: row.name,
    department: row.department_id
      ? (row.department?.name ?? "A department hidden from you")
      : null,
    recurrence: row.recurrence,
    // The job runs a template unless it is switched off.
    active: row.active !== false,
    tasks: taskTitles(row.items),
  }));
}
