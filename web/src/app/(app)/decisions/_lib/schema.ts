import { z } from "zod";
import { istToday, UUID } from "./registers";

/** Form schemas of the decision actions (a "use server" file exports only async functions). */

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .transform((value) => (value === "" ? null : value));

export const raiseDecisionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(1, "Say what needs deciding.")
    .max(200, "At most 200 characters."),
  context: text(4000),
  options: text(4000),
  recommendation: text(4000),
  impact_if_delayed: text(2000),
  decider_id: z
    .string()
    .regex(UUID, "Choose the Founder or the Business Head."),
  required_by: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date it is needed by."),
  brand_id: z
    .string()
    .trim()
    .transform((value) => (value === "" ? null : value))
    .refine(
      (value) => value === null || UUID.test(value),
      "Choose a brand from the list.",
    ),
});

export const decideSchema = z
  .object({
    id: z.string().regex(UUID),
    /** updated_at of the decision the form was filled from. */
    seen: z.string().min(1),
    status: z.enum(["decided", "deferred", "cancelled", "open"]),
    decision: text(4000),
    /** The new day, read only when it is deferred. */
    required_by: z.string().trim().optional(),
  })
  .refine((v) => v.status !== "decided" || v.decision !== null, {
    path: ["decision"],
    message: "Write what was decided.",
  })
  .refine(
    (v) =>
      v.status !== "deferred" ||
      (/^\d{4}-\d{2}-\d{2}$/.test(v.required_by ?? "") &&
        (v.required_by ?? "") > istToday()),
    {
      path: ["required_by"],
      message: "Pick the new day it is needed by, after today.",
    },
  );
