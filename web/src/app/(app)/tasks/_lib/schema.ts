import { z } from "zod";
import { ENUM_VALUES } from "@/lib/enums";

/**
 * The task forms' schemas, shared by the forms and the Server Actions
 * (docs/09 §6: the same zod schema validates the Server Action). Messages
 * are plain words.
 */

const id = z.guid();
const optionalId = z
  .union([id, z.literal("")])
  .optional()
  .transform((value) => (value ? value : null));

const optionalText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((value) => (value ? value : null));

/** "YYYY-MM-DDTHH:MM", a wall-clock time in India (an <input type="datetime-local">). */
export const IST_LOCAL = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/;

/** When the office closes (settings.working_hours, Q-12): what a due time starts with. */
export const OFFICE_CLOSES = "19:30";

/** An IST wall-clock time "YYYY-MM-DDTHH:MM" as a UTC ISO string; null when it is not a real time. */
export function istLocalToIso(value: string): string | null {
  const match = IST_LOCAL.exec(value);
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const utc = Date.UTC(y, mo - 1, d, h, mi) - 330 * 60_000;
  const check = new Date(Date.UTC(y, mo - 1, d, h, mi));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== mo - 1 ||
    check.getUTCDate() !== d ||
    h > 23 ||
    mi > 59
  ) {
    return null;
  }
  return new Date(utc).toISOString();
}

/** A UTC instant as the IST wall-clock value of a datetime-local input. */
export function isoToIstLocal(value: Date): string {
  const ist = new Date(value.getTime() + 330 * 60_000);
  return ist.toISOString().slice(0, 16);
}

/** What a new task is due by: the next day, when the office closes (IST). */
export function defaultDue(now: Date): string {
  const tomorrow = isoToIstLocal(new Date(now.getTime() + 24 * 60 * 60 * 1000));
  return `${tomorrow.slice(0, 10)}T${OFFICE_CLOSES}`;
}

const taskFields = {
  title: z
    .string()
    .trim()
    .min(1, "Add a title: the action to take.")
    .max(200, "Keep the title under 200 characters."),
  description: optionalText(2000, "Keep the outcome under 2000 characters."),
  assignee_id: z.guid("Choose who will do the work."),
  reviewer_id: optionalId,
  brand_id: optionalId,
  project_id: optionalId,
  priority: z.enum(ENUM_VALUES.priority, "Choose a priority."),
  effort: z.enum(ENUM_VALUES.effort, "Choose the effort."),
  due: z
    .string()
    .regex(IST_LOCAL, "Add a due date and time.")
    .refine(
      (value) => istLocalToIso(value) !== null,
      "Add a real due date and time.",
    ),
};

/** can_be_task_reviewer refuses it too; here it stands at the field. */
const OWN_REVIEWER = {
  path: ["reviewer_id"],
  message: "The reviewer is somebody other than the assignee.",
};
const reviewedByAnother = (task: {
  assignee_id: string;
  reviewer_id: string | null;
}) => task.reviewer_id !== task.assignee_id;

export const newTaskSchema = z
  .object({
    ...taskFields,
    department_id: z.guid("Choose the department the work belongs to."),
    /** The line of the brand's SOW it delivers (P2-T04). */
    sow_item_id: optionalId,
    /** The decision it follows from (docs/02 F22, KPI BH-06). */
    decision_id: optionalId,
    /** A process improvement (KPI OPS-06). */
    improvement: z
      .literal("on")
      .optional()
      .transform((value) => value === "on"),
  })
  .refine(reviewedByAnother, OWN_REVIEWER);

/** The form field that says the form stands above the list of tasks, which then opens the new one. */
export const FROM_LIST = "from_list";

/** The form field with the tasks of the same title the person was told about: this is none of them. */
export const NOT_THESE = "not_these";

export type NewTaskInput = z.input<typeof newTaskSchema>;
export type NewTask = z.output<typeof newTaskSchema>;

/** What "Edit the task" can change, as its form holds it: text, "" for nothing chosen, the due time in India. */
export const EDIT_FIELDS = [
  "title",
  "description",
  "brand_id",
  "project_id",
  "assignee_id",
  "reviewer_id",
  "due",
  "priority",
  "effort",
] as const;
export type EditFields = Record<(typeof EDIT_FIELDS)[number], string>;

export const editTaskSchema = z
  .object(taskFields)
  .refine(reviewedByAnother, OWN_REVIEWER);

/** The stored task as the form holds it. */
export function editFieldsOf(task: {
  title: string;
  description: string | null;
  brand_id: string | null;
  project_id: string | null;
  assignee_id: string;
  reviewer_id: string | null;
  due_at: string;
  priority: string;
  effort: string;
}): EditFields {
  return {
    title: plainText(task.title),
    description: plainText(task.description),
    brand_id: task.brand_id ?? "",
    project_id: task.project_id ?? "",
    assignee_id: task.assignee_id,
    reviewer_id: task.reviewer_id ?? "",
    due: isoToIstLocal(new Date(task.due_at)),
    priority: task.priority,
    effort: task.effort,
  };
}

/** Text as it is compared: a browser sends line ends as CR LF. */
export function plainText(value: string | null): string {
  return (value ?? "").replace(/\r\n?/g, "\n").trim();
}

export const moveSchema = z
  .object({
    task_id: id,
    key: z.string().min(1).max(40),
    to: z.enum(ENUM_VALUES.task_status),
    note: optionalText(2000, "Keep the note under 2000 characters."),
    needed_from: optionalId,
    score: z
      .union([z.coerce.number().int().min(1).max(5), z.literal("")])
      .optional()
      .transform((value) =>
        value === "" || value === undefined ? null : value,
      ),
    deliverable_url: z
      .union([
        // http(s) only (security L-4; the database checks the same, tasks_deliverable_url_http).
        z.url({
          protocol: /^https?$/,
          error: "Add a full link, starting with https://",
        }),
        z.literal(""),
      ])
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .superRefine((value, ctx) => {
    if (value.to === "blocked" && !value.note) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a reason for blocking.",
      });
    }
    if (value.to === "blocked" && !value.needed_from) {
      ctx.addIssue({
        code: "custom",
        path: ["needed_from"],
        message: "Choose the person who can unblock it.",
      });
    }
    if (value.to === "cancelled" && !value.note) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a reason for cancelling.",
      });
    }
    if (value.to === "changes_requested" && !value.note) {
      ctx.addIssue({
        code: "custom",
        path: ["note"],
        message: "Add a note saying what to change.",
      });
    }
  });

export const sowLineSchema = z.object({
  task_id: id,
  sow_item_id: optionalId,
  /** The line the form was filled with; empty when there was none. */
  seen: optionalId,
});

export type MoveInput = z.input<typeof moveSchema>;
