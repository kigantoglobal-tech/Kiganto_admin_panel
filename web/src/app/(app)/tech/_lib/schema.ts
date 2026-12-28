import { z } from "zod";
import { istLocalToIso } from "@/app/(app)/calendar/_lib/schema";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { DEFECT_STATUSES } from "./model";

/**
 * What each AI and Tech form sends. An empty choice is null: missing stays
 * missing (G-10). A field the form did not show is undefined and is not
 * written, so a person never overwrites what they were not offered.
 */
const blank = (value: string) => (value.trim() === "" ? null : value.trim());
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const id = z.string().regex(UUID, "Open the record again.");
/** A hidden field that holds what the page showed, as JSON. */
const shown = z
  .string("Open the record again.")
  .transform((value, ctx): Record<string, unknown> => {
    try {
      const read: unknown = JSON.parse(value);
      if (read && typeof read === "object" && !Array.isArray(read))
        return read as Record<string, unknown>;
    } catch {
      // Not JSON: refused below.
    }
    ctx.addIssue({ code: "custom", message: "Open the record again." });
    return z.NEVER;
  });
const choose = (what: string) => z.string().regex(UUID, `Choose ${what}.`);
const optionalId = z
  .string()
  .transform(blank)
  .refine((v) => v === null || UUID.test(v), "Choose from the list.");
const date = z.string().regex(DATE, "Pick a date.");
const optionalDate = z
  .string()
  .transform(blank)
  .refine((v) => v === null || DATE.test(v), "Pick a date.");
const instant = z.string().transform((value, ctx) => {
  const iso = istLocalToIso(value);
  if (iso) return iso;
  ctx.addIssue({ code: "custom", message: "Pick a date and a time." });
  return z.NEVER;
});
const optionalInstant = z.string().transform((value, ctx) => {
  if (value.trim() === "") return null;
  const iso = istLocalToIso(value);
  if (iso) return iso;
  ctx.addIssue({ code: "custom", message: "Pick a date and a time." });
  return z.NEVER;
});
const words = (max: number, missing: string) =>
  z
    .string()
    .trim()
    .min(1, missing)
    .max(max, `At most ${max.toLocaleString("en-IN")} characters.`);
const text = (max: number) =>
  z
    .string()
    .max(max, `At most ${max.toLocaleString("en-IN")} characters.`)
    .transform(blank);
const NUMBER = /^-?\d{1,12}(\.\d{1,8})?$/;
const number = z
  .string()
  .trim()
  .regex(NUMBER, "Enter a number, such as 0.91 or 1800.")
  .transform(Number);
const optionalNumber = z
  .string()
  .transform(blank)
  .refine(
    (v) => v === null || NUMBER.test(v),
    "Enter a number, such as 0.91 or 1800.",
  )
  .transform((v) => (v === null ? null : Number(v)));
const severity = z.enum(ENUM_VALUES.severity, "Choose a severity.");
/** A tick box is sent only when ticked, so `shown` says that the form had it. */
const tick = z
  .literal("on")
  .optional()
  .transform((v) => v === "on");

const endAfterStart = (v: {
  start_on?: string | null;
  target_end_on?: string | null;
}) => !v.start_on || !v.target_end_on || v.target_end_on >= v.start_on;
const END_MESSAGE = {
  path: ["target_end_on"],
  message: "The target end is on or after the start.",
};

const step = z.object({ name: words(200, "Name the step."), due_on: date });
/** The first milestones of a new project, as StepDates sends them; none when the form had no such box. */
const steps = z
  .string()
  .optional()
  .transform((value, ctx) => {
    let sent: unknown = [];
    try {
      sent = JSON.parse(value || "[]");
    } catch {
      sent = null;
    }
    const read = z.array(step).max(20).safeParse(sent);
    if (read.success) return read.data;
    ctx.addIssue({
      code: "custom",
      message: "Give each step a due day, or take out the tick.",
    });
    return z.NEVER;
  });

export const newProjectSchema = z
  .object({
    page: z.enum(["projects", "tech"]).optional().default("tech"),
    /** The code of the department. */
    team: z.string().regex(/^[a-z_]{1,40}$/, "Choose the team."),
    name: words(200, "Give the project a name."),
    kind: z.enum(ENUM_VALUES.project_kind, "Choose what it is."),
    brand_id: optionalId,
    owner_id: choose("an owner"),
    status: z.enum(
      ["proposal_drafting", "planning", "active"],
      "Choose where it starts.",
    ),
    start_on: optionalDate,
    target_end_on: optionalDate,
    steps,
    description: text(4000),
  })
  .refine(endAfterStart, END_MESSAGE)
  .refine(
    (v) => v.steps.every((s, i) => !i || s.due_on >= v.steps[i - 1].due_on),
    {
      path: ["steps"],
      message: "Each step is due on or after the one before it.",
    },
  )
  .refine(
    (v) =>
      v.steps.every(
        (s) =>
          (!v.start_on || s.due_on >= v.start_on) &&
          (!v.target_end_on || s.due_on <= v.target_end_on),
      ),
    {
      path: ["steps"],
      message: "The steps are due between the start and the target end.",
    },
  );

export const projectSchema = z
  .object({
    id,
    seen: shown,
    name: words(200, "Give the project a name."),
    owner_id: choose("an owner"),
    start_on: optionalDate,
    target_end_on: optionalDate,
    health: z.enum(ENUM_VALUES.health, "Choose a colour."),
    health_reason: text(500),
    description: text(4000),
  })
  .refine(endAfterStart, END_MESSAGE)
  .refine((v) => v.health === "green" || v.health_reason !== null, {
    path: ["health_reason"],
    message: "Say why the project is amber or red.",
  });

export const projectStepSchema = z.object({
  id,
  to: z.enum(ENUM_VALUES.project_status, "Choose a step."),
  /** Where the project stood on the page; the step is taken only from there. */
  from: z.enum(ENUM_VALUES.project_status).optional(),
});
export const askApprovalSchema = z.object({
  id,
  approver_id: choose("an approver"),
});
export const decisionSchema = z
  .object({
    id,
    seen: shown,
    decision: z.enum(["approve", "return"], "Choose approve or return."),
    /** The window in the list approves only, so it has no such field. */
    note: text(2000)
      .optional()
      .transform((v) => v ?? null),
  })
  .refine((v) => v.decision === "approve" || v.note !== null, {
    path: ["note"],
    message: "Say what to change.",
  });
export const docsSchema = z.object({ id, docs_complete: tick });

export const milestoneSchema = z.object({
  project_id: id,
  name: words(200, "Give the milestone a name."),
  due_on: date,
  acceptance_criteria: text(2000),
});
/** The form of an accepted milestone has no due day: it does not change any more. */
export const milestoneEditSchema = z.object({
  id,
  seen: shown,
  name: words(200, "Give the milestone a name."),
  due_on: date.optional(),
});
export const milestoneStepSchema = z.object({
  id,
  to: z.enum(ENUM_VALUES.milestone_status, "Choose a step."),
});
export const memberSchema = z.object({
  project_id: id,
  person_id: choose("a person"),
  role: text(100),
});

export const newDefectSchema = z.object({
  project_id: id,
  title: words(300, "Say what goes wrong."),
  severity,
  reported_on: date,
  owner_id: optionalId,
});
export const defectSchema = z.object({
  id,
  seen: shown,
  title: words(300, "Say what goes wrong."),
  severity: severity.optional(),
  reported_on: date.optional(),
  owner_id: optionalId.optional(),
  resolved_on: date.optional(),
});
export const defectStepSchema = z.object({
  id,
  to: z.enum(DEFECT_STATUSES, "Choose a step."),
});

export const newReleaseSchema = z.object({
  project_id: id,
  version: words(60, "Give the version."),
  released_at: instant,
  notes: text(4000),
});
export const releaseSchema = z
  .object({
    id,
    seen: shown,
    version: words(60, "Give the version."),
    released_at: instant,
    notes: text(4000),
    leads: z.literal("yes").optional(),
    rolled_back: tick,
  })
  .transform(({ leads, rolled_back, ...rest }) =>
    leads ? { ...rest, rolled_back } : rest,
  );

const restoredAfterStart = (v: {
  started_at?: string;
  restored_at?: string | null;
}) => !v.started_at || !v.restored_at || v.restored_at >= v.started_at;
const RESTORED_MESSAGE = {
  path: ["restored_at"],
  message: "It was restored after it started. Check the two times.",
};
export const newIncidentSchema = z
  .object({
    project_id: id,
    severity,
    started_at: instant,
    restored_at: optionalInstant,
    cause: text(2000).optional(),
    release_id: optionalId.optional(),
  })
  .refine(restoredAfterStart, RESTORED_MESSAGE);
export const incidentSchema = z
  .object({
    id,
    seen: shown,
    severity: severity.optional(),
    started_at: instant.optional(),
    restored_at: optionalInstant.optional(),
    cause: text(2000).optional(),
    release_id: optionalId.optional(),
  })
  .refine(restoredAfterStart, RESTORED_MESSAGE);

export const newEvaluationSchema = z.object({
  project_id: id,
  metric: words(80, "Name the metric."),
  value: number,
  target: optionalNumber.optional(),
  run_at: instant,
  release_id: optionalId,
});
export const evaluationSchema = z.object({
  id,
  seen: shown,
  metric: words(80, "Name the metric."),
  value: number,
  target: optionalNumber,
  run_at: instant,
  release_id: optionalId,
});
