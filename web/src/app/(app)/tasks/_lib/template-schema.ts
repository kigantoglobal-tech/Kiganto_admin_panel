import { z } from "zod";
import { isIsoDay } from "@/app/(app)/updates/_lib/dates";
import { APP_ROLES, ENUM_VALUES, type EnumValue } from "@/lib/enums";
import {
  LAST_DAY,
  ruleOf,
  shownInForm,
  type Weekday,
  WEEKDAYS,
} from "./recurrence";

/**
 * The form of recurring work (docs/02 F8), for the form and its Server Action.
 * It asks for what task_templates holds and the nightly job reads, and nothing
 * else.
 */

export const RECEIVERS = ["lead", "person", "role", "brand_managers"] as const;
/** public.recurring_receiver: who gets the tasks. */
export type Receiver = (typeof RECEIVERS)[number];

/** One client goes with the lead or one person; "brand_managers" has its own for every task. */
export const namesClient = (gives: Receiver) =>
  gives === "lead" || gives === "person";

/** A row of task_templates as the form is filled from it. */
export interface TemplateStart {
  id: string;
  name: string;
  department_id: string | null;
  service_id: string | null;
  recurrence: string | null;
  items: unknown;
  /** The client of every task. */
  brand_id: string | null;
  /** Who gets the tasks; person_id with "person", for_role with "role". */
  gives_to: Receiver;
  person_id: string | null;
  for_role: string | null;
  instructions: string | null;
  /** "15:00:00", in India; null: the end of the working day. */
  due_time: string | null;
  /** The first day; null: from tonight. */
  starts_on: string | null;
  /** All of the above as one text (versionOf). */
  version: string;
}

export type Stored = Omit<TemplateStart, "version">;

/**
 * What a form was filled from. Switching off does not change it, so an open
 * form and the switch beside it do not refuse each other.
 */
export const versionOf = (row: Stored): string =>
  JSON.stringify([
    row.name,
    row.department_id,
    row.service_id,
    row.recurrence,
    row.items,
    row.brand_id,
    row.instructions,
    row.due_time,
    row.starts_on,
    row.gives_to,
    row.person_id,
    row.for_role,
  ]);

export const startOf = (row: Stored): TemplateStart => ({
  id: row.id,
  name: row.name,
  department_id: row.department_id,
  service_id: row.service_id,
  recurrence: row.recurrence,
  items: row.items,
  brand_id: row.brand_id,
  instructions: row.instructions,
  due_time: row.due_time,
  starts_on: row.starts_on,
  gives_to: row.gives_to,
  person_id: row.person_id,
  for_role: row.for_role,
  version: versionOf(row),
});

/** The job makes at most so many tasks of one template. */
export const MOST_TASKS = 50;
const EFFORTS = ENUM_VALUES.effort;

type Item = Record<string, unknown>;

/** An entry the job makes a task of: an object with a title. */
const isTask = (item: unknown): item is Item & { title: string } =>
  typeof item === "object" &&
  item !== null &&
  !Array.isArray(item) &&
  typeof (item as Item).title === "string" &&
  ((item as Item).title as string).trim() !== "";

const listed = (items: unknown): unknown[] =>
  Array.isArray(items) ? items : [];

/** One task in the form. */
export interface TaskDraft {
  /** Its place in the stored list; null for a new one. */
  from: number | null;
  title: string;
  effort: EnumValue<"effort">;
  offset: string;
  reviewer: string;
}

export const NEW_TASK: TaskDraft = {
  from: null,
  title: "",
  effort: "s",
  offset: "0",
  reviewer: "",
};

/** The tasks of a template, read as the job reads them: no effort is s, no offset is 0. */
export function tasksOf(items: unknown): TaskDraft[] {
  return listed(items).flatMap((item, from) => {
    if (!isTask(item)) return [];
    const offset = String(item.offset_days ?? "");
    return [
      {
        from,
        title: item.title.trim(),
        effort: EFFORTS.find((e) => e === item.effort) ?? "s",
        offset: /^[0-9]{1,3}$/.test(offset) ? String(Number(offset)) : "0",
        reviewer:
          typeof item.reviewer_role === "string" ? item.reviewer_role : "",
      },
    ];
  });
}

/** "kept": the rule stays as it is, because the form cannot show it. */
export type When = "" | "day" | "week" | "month" | "kept";

export interface TemplateDraft {
  name: string;
  gives: Receiver;
  /** Empty: the whole company. */
  department: string;
  person: string;
  role: string;
  service: string;
  when: When;
  days: Weekday[];
  date: string;
  brand: string;
  instructions: string;
  /** "15:00"; empty: the end of the working day. */
  time: string;
  start: string;
  tasks: TaskDraft[];
}

export function draftOf(start: TemplateStart | null): TemplateDraft {
  const rhythm = shownInForm(start?.recurrence ?? null);
  const ruled = (start?.recurrence ?? "").trim() !== "";
  const tasks = tasksOf(start?.items);
  return {
    name: start?.name ?? "",
    gives: start?.gives_to ?? "lead",
    department: start?.department_id ?? "",
    person: start?.person_id ?? "",
    role: start?.for_role ?? "",
    service: start?.service_id ?? "",
    when: rhythm?.every ?? (ruled ? "kept" : ""),
    days: rhythm?.every === "week" ? rhythm.days : [],
    date: rhythm?.every === "month" ? String(rhythm.dates[0]) : "",
    brand: start?.brand_id ?? "",
    instructions: start?.instructions ?? "",
    time: (start?.due_time ?? "").slice(0, 5),
    start: start?.starts_on ?? "",
    tasks: tasks.length > 0 ? tasks : [NEW_TASK],
  };
}

/** The rule the draft asks for; null while something is missing. */
export function draftRule(
  draft: Pick<TemplateDraft, "when" | "days" | "date">,
  stored: string | null,
): string | null {
  switch (draft.when) {
    case "day":
      return ruleOf({ every: "day" });
    case "week":
      return draft.days.length > 0
        ? ruleOf({ every: "week", days: draft.days })
        : null;
    case "month":
      return draft.date === ""
        ? null
        : ruleOf({ every: "month", dates: [Number(draft.date)] });
    case "kept":
      return stored;
    case "":
      return null;
  }
}

export const NO_TIME = "Enter a whole time, or leave it empty.";
export const NO_DAY = "Enter a whole date, or leave it empty.";
const WEEKDAY_CODES = WEEKDAYS.map(([code]) => code) as [Weekday, ...Weekday[]];

export const templateSchema = z
  .object({
    id: z.guid().nullable(),
    /** The version the form was filled from; null for a new one. */
    seen: z.string().max(100_000).nullable(),
    name: z
      .string()
      .trim()
      .min(1, "Give it a name.")
      .max(120, "Keep the name under 120 characters."),
    gives: z.enum(RECEIVERS, "Choose who gets the tasks."),
    /** Empty: the whole company. Whether this person may, the database says. */
    department: z
      .union([z.guid("Choose from the list."), z.literal("")])
      .transform((value) => value || null),
    person: z
      .union([z.guid("Choose from the list."), z.literal("")])
      .transform((value) => value || null),
    role: z
      .union([z.enum(APP_ROLES, "Choose from the list."), z.literal("")])
      .transform((value) => value || null),
    service: z
      .union([z.guid(), z.literal("")])
      .transform((value) => value || null),
    when: z.enum(["day", "week", "month", "kept"], "Choose how often."),
    days: z.array(z.enum(WEEKDAY_CODES)).max(7),
    date: z.string(),
    /** Whether this person may use it, and the office hours, are the database's to say. */
    brand: z
      .union([z.guid("Choose from the list."), z.literal("")])
      .transform((value) => value || null),
    instructions: z
      .string()
      .trim()
      .max(2000, "Keep the instructions under 2000 characters.")
      .transform((value) => value || null),
    time: z
      .string()
      .regex(/^(([01][0-9]|2[0-3]):[0-5][0-9])?$/, NO_TIME)
      .transform((value) => value || null),
    start: z
      .string()
      .refine((value) => value === "" || isIsoDay(value), NO_DAY)
      .transform((value) => value || null),
    tasks: z
      .array(
        z.object({
          from: z.number().int().min(0).nullable(),
          title: z
            .string()
            .trim()
            .min(1, "Say what the task is.")
            .max(200, "Keep it under 200 characters."),
          effort: z.enum(EFFORTS, "Choose the effort."),
          offset: z
            .string()
            .trim()
            .regex(/^[0-9]{1,3}$/, "Enter a whole number of days, 0 or more.")
            .transform(Number),
          reviewer: z
            .string()
            .max(60)
            .transform((value) => value || null),
        }),
      )
      .min(1, "Add at least one task.")
      .max(MOST_TASKS, `At most ${MOST_TASKS} tasks.`),
  })
  .superRefine((value, context) => {
    const missing = (path: string, message: string) =>
      context.addIssue({ code: "custom", path: [path], message });
    if (value.gives === "lead" && value.department === null)
      missing("department", "Choose the department.");
    if (value.gives === "person" && value.person === null)
      missing("person", "Choose who gets the tasks.");
    if (value.gives === "role" && value.role === null)
      missing("role", "Choose the role.");
    if (value.when === "week" && value.days.length === 0)
      context.addIssue({
        code: "custom",
        path: ["days"],
        message: "Choose at least one day.",
      });
    const date = Number(value.date);
    if (
      value.when === "month" &&
      !(
        /^-?[0-9]{1,2}$/.test(value.date) &&
        (date === LAST_DAY || (date >= 1 && date <= 31))
      )
    )
      context.addIssue({
        code: "custom",
        path: ["date"],
        message: "Choose the day of the month.",
      });
    if (value.when === "kept" && value.id === null)
      context.addIssue({
        code: "custom",
        path: ["when"],
        message: "Choose how often.",
      });
  });
export type TemplateInput = z.input<typeof templateSchema>;
export type TemplateValues = z.output<typeof templateSchema>;

/** Messages by field: "name", "days", "tasks.2.title". */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const issue of error.issues)
    fields[issue.path.map(String).join(".")] ??= issue.message;
  return fields;
}

/**
 * The list to store. The job knows a task it already made by its place in the
 * list, so entries keep their order, and one that is no task (from an import)
 * stays where it is. Whatever else an entry holds is kept.
 */
export function itemsToStore(
  tasks: TemplateValues["tasks"],
  stored: unknown,
): Item[] {
  const old = listed(stored);
  const out: unknown[] = [];
  let next = 0;
  const others = (until: number) => {
    for (; next < until; next += 1) if (!isTask(old[next])) out.push(old[next]);
  };
  const known = (task: TemplateValues["tasks"][number]) =>
    task.from !== null && isTask(old[task.from]);
  for (const task of [
    ...tasks
      .filter(known)
      .sort((a, b) => (a.from as number) - (b.from as number)),
    ...tasks.filter((task) => !known(task)),
  ]) {
    const was = known(task) ? (old[task.from as number] as Item) : {};
    if (known(task)) {
      others(task.from as number);
      next = Math.max(next, (task.from as number) + 1);
    } else others(old.length);
    const item: Item = {
      ...was,
      title: task.title,
      effort: task.effort,
      offset_days: task.offset,
      reviewer_role: task.reviewer,
    };
    if (task.reviewer === null) delete item.reviewer_role;
    out.push(item);
  }
  others(old.length);
  return out as Item[];
}

export const REVIEWER_ROLES = APP_ROLES.filter((role) => role !== "founder");
