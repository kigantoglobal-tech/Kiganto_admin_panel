import { z } from "zod";
import { istToday, UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { HTTPS_LINK } from "./model";

/** What each Studio form sends. An empty choice is null: missing stays missing (G-10). */
const blank = (value: string) => (value.trim() === "" ? null : value.trim());

const id = z.string().regex(UUID, "Choose from the list.");
const optionalId = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || UUID.test(v), "Choose from the list.");
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const optionalDate = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || DATE.test(v), "Pick a date.");
const text = (max: number) =>
  z
    .string()
    .max(max, `At most ${max.toLocaleString("en-IN")} characters.`)
    .default("")
    .transform(blank);
const optionalLink = z
  .string()
  .max(2000, "At most 2,000 characters.")
  .default("")
  .transform(blank)
  .refine(
    (v) => v === null || HTTPS_LINK.test(v),
    "Add a full link, starting with https://, with no password in it.",
  );
const checkbox = z
  .literal("on")
  .optional()
  .transform((v) => v === "on");
const title = z
  .string()
  .trim()
  .min(1, "Give the item a title.")
  .max(200, "At most 200 characters.");

const plan = {
  type: z.enum(ENUM_VALUES.studio_type, "Choose a type."),
  category_id: optionalId,
  shoot_date: optionalDate,
  location: text(200),
  due_on: z.string().regex(DATE, "Pick the due date."),
};

export const newItemSchema = z.object({
  ...plan,
  brand_id: z.string().regex(UUID, "Choose a brand."),
  title,
  owner_id: z.string().regex(UUID, "Choose an owner."),
  shot_list_url: optionalLink,
});

/**
 * The saved values the form was filled from (ItemForms, `Seen`). A save sends
 * only what the person changed since. Unreadable counts as nothing seen.
 */
const seen = z
  .string()
  .max(20000)
  .default("{}")
  .transform((value): Record<string, unknown> => {
    try {
      const parsed: unknown = JSON.parse(value);
      return parsed && typeof parsed === "object" ? { ...parsed } : {};
    } catch {
      return {};
    }
  });

export const planSchema = z.object({
  ...plan,
  id,
  seen,
  owner_id: z.string().regex(UUID, "Choose an owner."),
  sow_item_id: optionalId,
});

/** `confirm` is "1" when the form shows the checkbox: an absent box is then "not ready". */
export const briefSchema = z.object({
  id,
  seen,
  title,
  shot_list_url: optionalLink,
  confirm: z.literal("1").optional(),
  brief_ready: checkbox,
});

export const stageSchema = z.object({
  id,
  to: z.enum(ENUM_VALUES.studio_stage),
});

export const filesSchema = z.object({ id, seen, asset_url: optionalLink });

export const checkSchema = z
  .object({
    id,
    seen,
    delivered: z.literal("1").optional(),
    delivered_on: optionalDate,
    // "1" when the form shows the box: someone who worked on the item does not see it.
    checks_files: z.literal("1").optional(),
    handover_ok: checkbox,
    rework: checkbox,
    rework_reason: text(1000),
  })
  .refine((v) => !v.rework || v.rework_reason !== null, {
    path: ["rework_reason"],
    message: "Say why it needed rework.",
  })
  .refine((v) => !v.delivered || v.delivered_on !== null, {
    path: ["delivered_on"],
    message: "Pick the delivery day.",
  });

export const reviewSchema = z
  .object({
    id,
    decision: z.enum(ENUM_VALUES.review_decision, "Choose a decision."),
    score: z
      .enum(["", "1", "2", "3", "4", "5"])
      .default("")
      .transform((v) => (v === "" ? null : Number(v))),
    note: text(2000),
    // Holds the files link the page showed: an approval is of what the person saw.
    seen,
  })
  .refine((v) => v.decision === "approved" || v.note !== null, {
    path: ["note"],
    message: "Say what to change.",
  });

export const handoverSchema = z.object({
  id,
  to_department_id: z.string().regex(UUID, "Choose the receiving department."),
  due_on: z.string().regex(DATE, "Pick the agreed date."),
});

/** A request to replace an ad: accepted, or closed with the finished item that is the new ad. */
export const acceptReplacementSchema = z.object({ id });
export const deliverReplacementSchema = z.object({
  id,
  studio_item_id: z.string().regex(UUID, "Choose the finished item."),
  due_on: z
    .string()
    .regex(DATE, "Pick the agreed date.")
    .refine((day) => day >= istToday(), "Pick today or a later day."),
  notes_complete: checkbox,
});

const name = z
  .string()
  .trim()
  .min(1, "Give the category a name.")
  .max(80, "At most 80 characters.");

export const newCategorySchema = z.object({ name });
export const categorySchema = z.object({ id, name, active: checkbox });

/** "Food photography" becomes food_photography, the shape of the seeded codes. */
export function categoryCode(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}
