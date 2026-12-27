import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { isIsoDay } from "@/app/(app)/updates/_lib/dates";
import { ENUM_VALUES } from "@/lib/enums";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { RECOMMENDATIONS } from "./model";

/** Form schemas of the hiring actions, and plain words for a refused save. Messages never repeat a value. */

export const AGAIN = "Open the page again.";
const id = z.string().regex(UUID, AGAIN);
const optionalId = z
  .string()
  .default("")
  .refine((v) => v === "" || UUID.test(v), "Choose from the list.")
  .transform((v) => (v === "" ? null : v));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .default("")
    .transform((v) => (v === "" ? null : v));
const requiredText = (max: number, message: string) =>
  z.string().trim().min(1, message).max(max, `At most ${max} characters.`);
const optionalDay = z
  .string()
  .trim()
  .default("")
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || isIsoDay(v), "Pick a date.");

export const requisitionSchema = z.object({
  department_id: z.string().regex(UUID, "Choose the department."),
  role_title: requiredText(120, "Name the role."),
  skills: optionalText(500),
  urgency: z.enum(ENUM_VALUES.priority, "Choose the urgency."),
  reason: optionalText(1000),
});

/** After approval only the skills and the urgency change (guard_requisitions). */
export const approvedRequisitionSchema = requisitionSchema.pick({
  skills: true,
  urgency: true,
});

export const idSchema = z.object({ id });

export const decideSchema = z
  .object({
    id,
    version: z.string().min(1, AGAIN),
    to: z.enum(["approve", "decline"], AGAIN),
    note: optionalText(500),
  })
  .refine((v) => v.to === "approve" || v.note !== null, {
    path: ["note"],
    message: "Say why it is declined.",
  });

const status = z.enum(ENUM_VALUES.requisition_status, AGAIN);
export const statusSchema = z
  .object({ id, version: status, to: status, note: optionalText(500) })
  .refine(
    (v) =>
      v.note !== null ||
      v.version === "draft" ||
      !["on_hold", "cancelled"].includes(v.to),
    { path: ["note"], message: "Say why." },
  );

export const candidateSchema = z.object({
  name: requiredText(120, "Enter the name."),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "At most 254 characters.")
    .default("")
    .refine(
      (v) => v === "" || z.email().safeParse(v).success,
      "Check the email.",
    )
    .transform((v) => (v === "" ? null : v)),
  source: optionalText(200),
  owner_id: optionalId,
  consent_on: optionalDay,
});
export type CandidateFields = z.output<typeof candidateSchema>;

const stage = z.enum(ENUM_VALUES.candidate_stage, "Choose the next step.");
export const moveSchema = z.object({
  id,
  version: stage,
  to: stage,
  note: optionalText(500),
  day: optionalDay,
});

export const cancelInterviewSchema = z.object({
  id,
  version: z.string().min(1, AGAIN),
});

export const askInterviewSchema = z.object({
  id,
  day: optionalDay.refine((v) => v !== null, "Pick a date."),
});

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
export const bookSchema = z
  .object({
    candidate_id: id,
    interview_id: optionalId,
    /** What the form of an existing interview was filled from. */
    version: optionalText(100),
    starts: z.string().regex(LOCAL, "Pick the date and start time."),
    ends: z.string().regex(LOCAL, "Pick the date and end time."),
    location: optionalText(300),
    people: z
      .array(z.string().regex(UUID, AGAIN))
      .min(1, "Tick who interviews.")
      .max(10, "At most 10 interviewers."),
    conflict_reason: optionalText(500),
  })
  .refine((v) => v.ends > v.starts, {
    path: ["ends"],
    message: "The end must be after the start.",
  });

export const feedbackSchema = z.object({
  id,
  recommendation: z.enum(RECOMMENDATIONS, "Choose your recommendation."),
  notes: requiredText(2000, "Say what you saw."),
});

// ------------------------------------------------------------------- errors

export interface DbError {
  code?: string | null;
  message?: string | null;
}

export const STALE =
  "This was changed after you opened it. Nothing was saved over it.";

/** Only the database's own fixed messages are turned into text (G-06). */
const KNOWN: readonly [RegExp, string][] = [
  SAVED_BEFORE_RULE,
  [
    /PAN or Aadhaar number/,
    "This looks like a card, account, PAN or Aadhaar number. Leave it out.",
  ],
  [
    /salary does not go in the panel/,
    "Salary does not go in the panel. Leave it out.",
  ],
  [/changed since you opened|moved since you opened/, STALE],
  [/already decided/, "This was already decided. Look at it again."],
  [
    /filled once someone accepted/,
    "Mark it filled once someone accepted. Record the answer to every open offer first.",
  ],
  [
    /do not name the candidate/,
    "Do not name the candidate in the place or the reason: people who may not see them read it.",
  ],
  [
    /has started or is not booked/,
    "This interview has started or is no longer booked.",
  ],
  [
    /stay as approved/,
    "The department, role and reason stay as approved. Raise a new requisition to change them.",
  ],
  [/closed requisition/, "This requisition is closed."],
  [/requisition is not open/, "The requisition is not open."],
  [
    /details were cleared/,
    "This candidate's details were cleared, so nothing more is recorded.",
  ],
  [
    /when they agreed that we keep/,
    "Record first when they agreed that we keep their details.",
  ],
  [/corrected, not emptied/, "Correct the day they agreed; it stays filled."],
  [
    /day they agreed is not in the future/,
    "The day they agreed is today or earlier.",
  ],
  [/email is already on/, "This email is already on this requisition."],
  [/email is not valid/, "Check the email."],
  [/not a next step/, "That is not a next step from here. Look at it again."],
  [/offer day is not/, "The offer day is today or earlier."],
  [/give the joining day/, "Give the joining day, on or after the offer."],
  [/joining day is today/, "The joining day is today or earlier."],
  [
    /interview day is not in the past|day that is not in the past/,
    "Pick a day that is not in the past.",
  ],
  [
    /already waiting to be booked/,
    "An interview is already waiting to be booked.",
  ],
  [
    /not at the interview stage/,
    "Interviews are booked at the interview stage of an open requisition.",
  ],
  [
    /request is gone|booked or dropped/,
    "This was booked or dropped meanwhile. Look at it again.",
  ],
  [
    /someone who may see this candidate/,
    "One of the interviewers may not see this candidate. Choose from the list.",
  ],
  [/only the organiser/, "Only the person who booked it changes it."],
  [
    /only a scheduled meeting/,
    "This interview is no longer booked. Book a new one.",
  ],
  [
    /once the interview has started/,
    "Feedback is given once the interview has started.",
  ],
  [
    /not an interviewer here|already sent/,
    "You already sent your feedback, or you are not an interviewer here.",
  ],
  [/recruiter is someone/, "Choose a recruiter from the list."],
  [/say why/, "Say why."],
  [/too long/, "One of the texts is too long."],
];

export function hiringErrorMessage(error: DbError | null): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501") return "You cannot make this change.";
  if (["22023", "23514", "23502", "22P02"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return "The change could not be saved. Try again in a moment.";
}
