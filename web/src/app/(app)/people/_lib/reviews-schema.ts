import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { isIsoDay } from "@/app/(app)/updates/_lib/dates";
import {
  COMMENT_MAX,
  GOAL_MAX,
  GOALS_MAX,
  REASON_MAX,
  REVIEW_STALE,
  SCORES,
  TEXT_MAX,
} from "./reviews";
import { type DbError, peopleErrorMessage } from "./schema";

/** Form schemas of the review actions, and plain words for a refused save. Messages never repeat a text. */

const id = z.string().regex(UUID, "Open the page again.");
const long = z
  .string()
  .max(TEXT_MAX, `At most ${TEXT_MAX.toLocaleString("en-IN")} characters.`);

export const saveReviewSchema = z.object({
  id,
  seen: z.string().min(1).max(64),
  leaving: z.boolean().optional(),
  text: z.object({
    score: z
      .number()
      .refine((n) => (SCORES as readonly number[]).includes(n))
      .nullable(),
    strengths: long,
    improvements: long,
    goals: z
      .array(
        z.object({
          goal: z
            .string()
            .max(GOAL_MAX, `A goal is at most ${GOAL_MAX} characters.`),
          due_on: z
            .string()
            .refine((v) => v.startsWith("20") && isIsoDay(v), "Pick a date.")
            .nullable(),
        }),
      )
      .max(GOALS_MAX, `At most ${GOALS_MAX} goals.`),
    reason: z.string().max(REASON_MAX, `At most ${REASON_MAX} characters.`),
  }),
});

export const shareReviewSchema = z.object({
  id,
  seen: z.string().min(1).max(64),
});

export const startReviewsSchema = z.object({
  cycle: z.string().regex(/^20\d{2}-Q[1-4]$/, "Choose the quarter."),
  due_on: z
    .string()
    .trim()
    .refine((v) => isIsoDay(v), "Pick the day they are due."),
  who: z
    .string()
    .refine((v) => v === "everyone" || UUID.test(v), "Choose who it is for."),
});

export const acknowledgeReviewSchema = z.object({
  id,
  comment: z.string().max(COMMENT_MAX, `At most ${COMMENT_MAX} characters.`),
});

export const correctReviewSchema = z.object({
  id,
  reason: z
    .string()
    .trim()
    .min(1, "Say what was wrong. The person reads it.")
    .max(REASON_MAX, `At most ${REASON_MAX} characters.`),
});

export const manageReviewSchema = z.object({
  id,
  reviewer_id: z.string().regex(UUID, "Choose the reviewer."),
  due_on: z
    .string()
    .trim()
    .refine((v) => v.startsWith("20") && isIsoDay(v), "Pick a date."),
});

// -------------------------------------------------------------------- errors

const KNOWN: readonly [RegExp, string][] = [
  [/changed after this page was opened/, REVIEW_STALE],
  [
    /not a draft any more|stays as it is/,
    "This review was shared or cancelled meanwhile, so its text stays as it is. Open the page again.",
  ],
  [
    /you do not write this review|only the reviewer/,
    "You do not write this review any more. HR may have named another reviewer.",
  ],
  [
    /this person has left/,
    "This person has left, so they could not read it. HR can cancel the review.",
  ],
  [
    /this period has not started/,
    "This period has not started yet, so there is nothing to review.",
  ],
  [
    /write a score/,
    "Choose a score, and write what went well or what to improve.",
  ],
  [/every goal needs/, "Give every goal a text and a date."],
  [/say why the review is corrected/, "Say why the review is corrected."],
  [
    /a newer version replaced/,
    "A newer version replaced this one. Open that one and acknowledge it.",
  ],
  [
    /nothing to acknowledge/,
    "This review is already acknowledged, or it is not yours.",
  ],
  [
    /newest shared version is corrected/,
    "Somebody is already correcting this review, or a newer version was shared.",
  ],
  [/HR cancels a review/, "HR cancels a review."],
  [/a quarter that has started/, "Choose a quarter that has started."],
  [/a day from today on/, "Pick a day from today on, within a year."],
];

export function reviewErrorMessage(error: DbError | null): string {
  for (const [pattern, words] of KNOWN)
    if (pattern.test(error?.message ?? "")) return words;
  return peopleErrorMessage(error);
}

export const isStaleReview = (error: DbError | null) =>
  /changed after this page was opened/.test(error?.message ?? "");
