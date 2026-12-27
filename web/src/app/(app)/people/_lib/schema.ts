import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { isIsoDay } from "@/app/(app)/updates/_lib/dates";
import { ENUM_VALUES } from "@/lib/enums";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { LEAVE_KINDS } from "./model";

/** Form schemas of the people actions, and plain words for a refused save. Messages never repeat a value. */

const id = z.string().regex(UUID, "Open the page again.");
const day = (message: string) =>
  z.string().trim().refine(isIsoDay, { message });
const optionalDay = z
  .string()
  .trim()
  .transform((v) => (v === "" ? null : v))
  .refine((v) => v === null || isIsoDay(v), "Pick a date.");
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .transform((v) => (v === "" ? null : v));

export const askLeaveSchema = z
  .object({
    from_date: day("Pick the first day."),
    to_date: day("Pick the last day."),
    kind: z.enum(LEAVE_KINDS, "Choose the kind of leave."),
    reason: optionalText(500),
  })
  .refine((v) => v.to_date >= v.from_date, {
    path: ["to_date"],
    message: "The last day is on or after the first day.",
  });

export const leaveMoveSchema = z.object({
  id,
  /** The version the person was looking at: a changed request is not decided unseen. */
  seen: z.string().min(1, "Open the page again."),
  to: z.enum(["approved", "declined", "cancelled"]),
});

const WHO = "Nothing was sent. Choose who reads it.";
export const askHrSchema = z
  .object({
    summary: z
      .string()
      .trim()
      .min(1, "Say what you need.")
      .max(1000, "At most 1,000 characters."),
    /** Who reads it; it does not change once it is sent (docs/04 §3 note 15). */
    readers: z.enum(["hr", "founder"], WHO),
    /** The radio that is ticked on the page. It must say the same. */
    readers_shown: z.string().optional(),
  })
  .refine((said) => said.readers === said.readers_shown, {
    path: ["readers"],
    message: WHO,
  });

export const giveToHrSchema = z.object({
  id,
  seen: z.string().min(1, "Open the page again."),
  sure: z.literal("yes", "Say that you have read the warning."),
});

export const hrMoveSchema = z.object({
  id,
  seen: z.string().min(1, "Open the page again."),
  to: z.enum(["in_progress", "resolved", "cancelled"]),
});

export const assignPolicySchema = z.object({
  policy: z
    .string()
    .trim()
    .min(1, "Name the policy.")
    .max(200, "At most 200 characters."),
  /** "everyone", "department:<id>" or "person:<id>". */
  who: z
    .string()
    .refine(
      (v) =>
        v === "everyone" ||
        (/^(department|person):/.test(v) &&
          UUID.test(v.slice(v.indexOf(":") + 1))),
      "Choose who it is for.",
    ),
});

export const idSchema = z.object({ id });

// ------------------------------------------------------------------- person

/** Whole points from 0 to 200; empty stays missing (G-10), never 0. */
const points = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || (/^\d{1,3}$/.test(v) && Number(v) <= 200),
    "Enter whole points, 0 to 200.",
  )
  .transform((v) => (v === "" ? null : Number(v)));

/** HR's fields on a person. Role, department, unit and leaving are made elsewhere. */
export const personSchema = z
  .object({
    full_name: z
      .string()
      .trim()
      .min(1, "Enter the full name.")
      .max(120, "At most 120 characters."),
    display_name: optionalText(80),
    designation: optionalText(120),
    employee_code: optionalText(20),
    work_phone: optionalText(30).refine(
      (v) => v === null || /^\+?[0-9][0-9 ()-]{5,28}$/.test(v),
      "Check the phone number.",
    ),
    location: optionalText(120),
    /** Not recorded stays not recorded (G-10). */
    employment_type: z
      .string()
      .transform((v) => (v === "" ? null : v))
      .pipe(z.enum(ENUM_VALUES.employment_type).nullable()),
    employment_status: z.enum(
      ["onboarding", "active", "on_leave", "notice"],
      "Choose the status.",
    ),
    joined_on: optionalDay,
    probation_ends_on: optionalDay,
    manager_id: z
      .string()
      .transform((v) => (v === "" ? null : v))
      .refine((v) => v === null || UUID.test(v), "Choose from the list."),
    capacity_points_per_week: points,
    daily_update_required: z.boolean(),
    working_days: z
      .array(z.number().int().min(1).max(7))
      .min(1, "Tick at least one working day."),
  })
  .refine(
    (v) =>
      !v.joined_on ||
      !v.probation_ends_on ||
      v.probation_ends_on >= v.joined_on,
    {
      path: ["probation_ends_on"],
      message: "Probation ends after the joining date.",
    },
  );
export type PersonFields = z.output<typeof personSchema>;

export const capacitySchema = z.object({
  capacity_points_per_week: points.refine(
    (v) => v !== null,
    "Enter whole points, 0 to 200.",
  ),
});

export const privateSchema = z.object({
  id,
  version: z.string().min(1, "Open the page again."),
  // The same rules as setup.private_row, which decides. Empty clears the field.
  personal_email: z
    .string()
    .trim()
    .max(254, "At most 254 characters.")
    .refine(
      (v) => v === "" || /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v),
      "Check the personal email.",
    ),
  personal_phone: z
    .string()
    .trim()
    .refine(
      (v) => v === "" || /^\+?[0-9][0-9 ()-]{5,24}$/.test(v),
      "Check the personal phone number.",
    ),
  date_of_birth: z
    .string()
    .trim()
    .refine((v) => v === "" || isIsoDay(v), "Pick a date."),
  emergency_contact: z.string().trim().max(200, "At most 200 characters."),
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
  [/overlap another request/, "These dates overlap another request of yours."],
  [
    /no working day in these dates/,
    "There is no working day in these dates, so no leave is needed.",
  ],
  [
    /last day is before the first/,
    "The last day is on or after the first day.",
  ],
  [/at most a year/, "Ask for at most a year at a time."],
  [
    /before the joining date or after the last working day/,
    "These dates are before the joining date or after the last working day.",
  ],
  [
    /only HR, the Business Head or the Founder cancels leave that has started/,
    "This leave has started, so HR, the Business Head or the Founder changes it.",
  ],
  [
    /another HR person ticks your documents/,
    "Another HR person ticks your own documents.",
  ],
  [/leave is asked for in HRMS/, "Leave is asked for in HRMS now."],
  [
    /no Founder can sign in now/,
    "It was not sent: no Founder can sign in now, so nobody would read it.",
  ],
  [
    /20 requests of one person/,
    "You have 20 requests that still wait. Withdraw one, or wait for an answer.",
  ],
  [/HR requests are raised in HRMS/, "Requests to HR are raised in HRMS now."],
  [
    /PAN or Aadhaar number/,
    "This looks like a card, account, PAN or Aadhaar number. Leave it out.",
  ],
  [/changed since you opened them/, STALE],
  [/decided request is not re-opened/, "This request was already decided."],
  [/nobody to assign it to/, "There is nobody to assign it to."],
  [
    /people_employee_code_key/,
    "Another person already has this employee code.",
  ],
  [
    /always has a manager/,
    "An active person needs a manager. Choose one, then save.",
  ],
  [
    /must hold a managing post/,
    "The manager must be a head or a Team Lead, and not someone below you.",
  ],
  [/Check the personal email/, "Check the personal email."],
  [/Check the personal phone/, "Check the personal phone number."],
  [/Check the date of birth/, "Check the date of birth."],
];

export function peopleErrorMessage(error: DbError | null): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501") return "You cannot make this change.";
  if (error?.code === "23514" || error?.code === "22023")
    return "Some details are missing or not valid. Check the form and try again.";
  return "The change could not be saved. Try again in a moment.";
}
