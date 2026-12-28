import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { fromLocalTime, HTTPS_LINK, isDay, textToPoints } from "./model";

/** What each content form sends. An empty field is null: missing stays missing (G-10). */
const blank = (value: string) => (value.trim() === "" ? null : value.trim());
const id = z.string().regex(UUID, "Load the page again and try once more.");
const choice = (words: string) => z.string().regex(UUID, words);
const optionalChoice = z
  .string()
  .default("")
  .transform(blank)
  .refine((v) => v === null || UUID.test(v), "Choose from the list.");
const most = (max: number) =>
  `At most ${max.toLocaleString("en-IN")} characters.`;
const optionalText = (max: number) =>
  z.string().max(max, most(max)).default("").transform(blank);
const required = (words: string, max: number) =>
  z.string().trim().min(1, words).max(max, most(max));
const link = optionalText(2000).refine(
  (v) => v === null || HTTPS_LINK.test(v),
  "Add a full link, starting with https://, with no password in it.",
);
const time = (value: string, ctx: z.RefinementCtx) => {
  const iso = fromLocalTime(value);
  if (iso === null) {
    ctx.addIssue({ code: "custom", message: "Pick a date and a time." });
    return z.NEVER;
  }
  return iso;
};
const version = z.coerce.number().int().min(1);

const post = {
  title: required("Give the post a working title.", 200),
  format: z.enum(ENUM_VALUES.content_format, "Choose a format."),
  social_account_id: optionalChoice,
  planned_publish_at: z.string().transform(time),
  caption: optionalText(5000),
  studio_item_id: optionalChoice,
  asset_url: link,
  sow_item_id: optionalChoice,
};

export const newPostSchema = z.object({
  brand_id: choice("Choose a brand."),
  owner_id: optionalChoice,
  designer_id: optionalChoice,
  title: post.title,
  format: post.format,
  planned_publish_at: post.planned_publish_at,
  caption: post.caption,
});
/** The short form beside the calendar: the day and the time in two fields. */
export const shortPostSchema = z.object({
  brand_id: choice("Choose a brand."),
  title: post.title,
  format: post.format,
  social_account_id: optionalChoice,
  day: z.string().refine(isDay, "Pick a day."),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Pick a time."),
});
export const postSchema = z.object({ id, ...post });
export const peopleSchema = z.object({
  id,
  owner_id: choice("Choose an owner."),
  designer_id: optionalChoice,
});
export const moveSchema = z.object({
  id,
  from: z.enum(ENUM_VALUES.content_status),
  to: z.enum(ENUM_VALUES.content_status),
});
export const liveSchema = z.object({
  id,
  published_url: link,
  published_at: z
    .string()
    .default("")
    .transform((v, ctx) => (v === "" ? null : time(v, ctx))),
});
export const correctSchema = z.object({
  id,
  publish_correct: z.string().transform((v) => v === "on"),
});
/** The answers come as answer:<code>. */
export const qcSchema = z.object({
  id,
  version,
  template_id: id,
  qc_late_reason: optionalText(500),
});
export const reviewSchema = z.object({
  id,
  version,
  decision: z.enum(["approved", "changes_requested"], "Choose an answer."),
  note: optionalText(2000),
});
export const accountSchema = z.object({
  handle: required("Enter the handle.", 200),
  posts_per_month_target: z
    .string()
    .default("")
    .transform((value, ctx) => {
      if (value.trim() === "") return null;
      if (!/^\d{1,3}$/.test(value.trim()) || Number(value) > 500) {
        ctx.addIssue({
          code: "custom",
          message: "Enter a whole number up to 500.",
        });
        return z.NEVER;
      }
      return Number(value);
    }),
  owner_id: optionalChoice,
});
export const newAccountSchema = accountSchema.extend({
  brand_id: choice("Choose a brand."),
  platform: z.enum(ENUM_VALUES.social_platform, "Choose a platform."),
});
const points = z
  .string()
  .max(12_000, most(12_000))
  .refine((v) => {
    const all = textToPoints(v);
    return all.length >= 1 && all.length <= 40 && all.some((p) => p.required);
  }, "Write 1 to 40 points, one on each line, and at least one without a question mark in front.")
  .refine(
    (v) => textToPoints(v).every((p) => p.question.length <= 300),
    "A point has at most 300 characters.",
  );
export const templateSchema = z.object({
  id,
  name: required("Name the checklist.", 120),
  points,
});
export const newTemplateSchema = templateSchema.omit({ id: true });
