import { z } from "zod";
import { isIsoDay, isoWeekday } from "./dates";

/**
 * The daily update and weekly summary forms (docs/02 F10), shared by the
 * forms and the Server Actions. The database decides the rest: who writes,
 * submitted_at and is_late, no future day, the day frozen once submitted
 * (07_updates, and P1-T04b's guard).
 */

const text = (max: number) =>
  z
    .string()
    .max(max, `Keep it under ${max.toLocaleString("en-IN")} characters.`)
    .transform((value) => {
      const trimmed = value.trim();
      return trimmed === "" ? null : trimmed;
    });

const optionalText = (max: number) => text(max).optional().default("");

/** What the person asked for: keep a draft, submit, or save changes to a submitted update. */
export const INTENTS = ["draft", "submit", "save"] as const;
export type Intent = (typeof INTENTS)[number];

const day = z.string().refine(isIsoDay, "Choose a day.");

export const dailyUpdateSchema = z
  .object({
    work_date: day,
    intent: z.enum(INTENTS),
    completed: optionalText(4000),
    in_progress: optionalText(4000),
    pending: optionalText(4000),
    blocker: optionalText(2000),
    no_blocker: z
      .string()
      .optional()
      .transform((value) => value === "on" || value === "true"),
    next_step: optionalText(2000),
  })
  .superRefine((value, ctx) => {
    if (value.no_blocker && value.blocker) {
      ctx.addIssue({
        code: "custom",
        path: ["blocker"],
        message: "Clear the blocker, or untick No blocker.",
      });
    }
    if (value.intent === "draft") return;
    if (!value.completed) {
      ctx.addIssue({
        code: "custom",
        path: ["completed"],
        message: "Say what you completed today.",
      });
    }
    if (!value.blocker && !value.no_blocker) {
      ctx.addIssue({
        code: "custom",
        path: ["blocker"],
        message: "Describe the blocker, or tick No blocker.",
      });
    }
    if (!value.next_step) {
      ctx.addIssue({
        code: "custom",
        path: ["next_step"],
        message: "Say what comes next.",
      });
    }
  });
export type DailyUpdateInput = z.infer<typeof dailyUpdateSchema>;

/** A department field (departments.daily_update_fields): [{code, label, type, required}]. */
export interface DeptField {
  code: string;
  label: string;
  type: "text" | "number";
  required: boolean;
}

const deptFieldSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().min(1).max(80),
  type: z.string().optional(),
  required: z.boolean().optional(),
});

/** The department's extra fields; anything malformed is left out rather than guessed. */
export function parseDeptFields(value: unknown): DeptField[] {
  if (!Array.isArray(value)) return [];
  const out: DeptField[] = [];
  for (const item of value) {
    const parsed = deptFieldSchema.safeParse(item);
    if (!parsed.success) continue;
    out.push({
      code: parsed.data.code,
      label: parsed.data.label,
      type: parsed.data.type === "number" ? "number" : "text",
      required: parsed.data.required === true,
    });
  }
  return out.slice(0, 20);
}

/**
 * The department fields from the form (`dept.<code>`), checked against the
 * definitions: a number field holds a number, a required one is filled on
 * submit. Returns the jsonb value and the errors by form field name.
 */
export function readDeptFields(
  fields: readonly DeptField[],
  values: Record<string, string>,
  intent: Intent,
): {
  value: Record<string, string | number> | null;
  errors: Record<string, string>;
} {
  const value: Record<string, string | number> = {};
  const errors: Record<string, string> = {};
  for (const field of fields) {
    const name = `dept.${field.code}`;
    const raw = (values[name] ?? "").trim();
    if (raw === "") {
      if (field.required && intent !== "draft")
        errors[name] = `Fill in ${field.label.toLowerCase()}.`;
      continue;
    }
    if (field.type === "number") {
      const n = Number(raw);
      if (!Number.isFinite(n)) {
        errors[name] = `${field.label} is a number.`;
        continue;
      }
      value[field.code] = n;
    } else {
      value[field.code] = raw.slice(0, 500);
    }
  }
  return { value: Object.keys(value).length > 0 ? value : null, errors };
}

const uuid = z.guid("Choose a department.");

export const weeklySummarySchema = z
  .object({
    department_id: uuid,
    week_start: day.refine(
      (value) => isIsoDay(value) && isoWeekday(value) === 1,
      "A week starts on a Monday.",
    ),
    intent: z.enum(INTENTS),
    milestones: optionalText(4000),
    deliverables: optionalText(4000),
    client_issues: optionalText(4000),
    blockers: optionalText(4000),
    next_priorities: optionalText(4000),
    decisions_needed: optionalText(4000),
  })
  .superRefine((value, ctx) => {
    if (value.intent === "draft") return;
    const required: [keyof typeof value, string][] = [
      ["milestones", "Add the milestones done and due."],
      ["deliverables", "Add what was delivered and what is pending."],
      ["next_priorities", "Add next week's priorities."],
    ];
    for (const [name, message] of required) {
      if (!value[name]) ctx.addIssue({ code: "custom", path: [name], message });
    }
  });
export type WeeklySummaryInput = z.infer<typeof weeklySummarySchema>;
