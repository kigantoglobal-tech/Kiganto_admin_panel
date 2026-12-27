import { z } from "zod";
import { ENUM_VALUES, type EnumValue } from "@/lib/enums";
import { formatDateTime, formatTime, istDateKey } from "@/lib/format";

/** Forms and plain words of /calendar (docs/02 F16). Pure: used by the actions and the forms. */

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

/** A datetime-local value, read as India time (G-09), to an instant. */
export function istLocalToIso(value: string): string | null {
  if (!LOCAL.test(value)) return null;
  const ms = Date.parse(`${value}:00+05:30`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** An instant as a datetime-local value in India time. */
export function isoToIstLocal(value: string): string {
  return new Date(Date.parse(value) + 330 * 60_000).toISOString().slice(0, 16);
}

/** Has the meeting begun? The database checks it again when it is marked done. */
export function hasStarted(startsAt: string, now = Date.now()): boolean {
  return Date.parse(startsAt) <= now;
}

const optionalId = z
  .string()
  .trim()
  .default("")
  .refine((v) => v === "" || UUID.test(v), "Choose one from the list.")
  .transform((v) => (v === "" ? null : v));
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .default("")
    .transform((v) => (v === "" ? null : v));

export interface Invited {
  id: string;
  required: boolean;
}

/** The hidden "people" field: [{id, required}]. Anything else is nobody. */
export function parsePeople(value: string | undefined): Invited[] {
  try {
    const parsed = z
      .array(z.object({ id: z.string().regex(UUID), required: z.boolean() }))
      .max(50)
      .safeParse(JSON.parse(value ?? "[]"));
    return parsed.success ? parsed.data : [];
  } catch {
    return [];
  }
}

export const meetingSchema = z
  .object({
    id: optionalId,
    kind: z.enum(ENUM_VALUES.meeting_kind, "Choose what kind of meeting."),
    title: z
      .string()
      .trim()
      .min(1, "Give the meeting a title.")
      .max(200, "At most 200 characters."),
    starts: z.string().regex(LOCAL, "Pick the date and start time."),
    ends: z.string().regex(LOCAL, "Pick the date and end time."),
    brand_id: optionalId,
    opportunity_id: optionalId,
    project_id: optionalId,
    location: optionalText(300),
    agenda: optionalText(4000),
    people: z.string().default("[]").transform(parsePeople),
    guests: z
      .string()
      .default("")
      .transform((v) => [
        ...new Set(
          v
            .split(/[\s,;]+/)
            .filter(Boolean)
            .map((g) => g.toLowerCase()),
        ),
      ])
      .refine(
        (list) => list.every((g) => z.email().safeParse(g).success),
        "Check the guest emails: one per line.",
      )
      .refine((list) => list.length <= 50, "At most 50 guests."),
    conflict_reason: optionalText(500),
  })
  .refine((v) => v.ends > v.starts, {
    path: ["ends"],
    message: "The end must be after the start.",
  })
  .refine(
    (v) =>
      v.kind !== "client_call" ||
      v.brand_id !== null ||
      v.opportunity_id !== null,
    {
      path: ["brand_id"],
      message: "A client call is linked to a brand or an opportunity.",
    },
  );

export type MeetingInput = z.output<typeof meetingSchema>;

/**
 * What the shown clashes were about: the time and the required people. A
 * reason counts only for clashes the person was shown: after a new time or a
 * new person nothing counts as shown, and save_meeting itself refuses a clash
 * that has turned up since.
 */
export function conflictKey(
  v: Pick<MeetingInput, "starts" | "ends" | "people">,
): string {
  const required = v.people.filter((p) => p.required).map((p) => p.id);
  return [v.starts, v.ends, ...required.sort()].join("|");
}

export interface Conflict {
  person_id: string;
  busy_from: string;
  busy_to: string;
  /** Null unless the reader may see that meeting: then it is only "busy". */
  meeting_id: string | null;
  title: string | null;
}

/** "11:00 am to 12:00 pm", with the day of the end when it is another one. */
export function timeRange(from: string, to: string): string {
  return istDateKey(from) === istDateKey(to)
    ? `${formatTime(from)} to ${formatTime(to)}`
    : `${formatTime(from)} to ${formatDateTime(to)}`;
}

export function conflictText(c: Conflict, name: string): string {
  // For a window over 24 hours the database says only that they are busy in it.
  if (!c.title && Date.parse(c.busy_to) - Date.parse(c.busy_from) > 86_400_000)
    return `${name} is busy at some point from ${formatDateTime(c.busy_from)} to ${formatDateTime(c.busy_to)}.`;
  const day = formatDateTime(c.busy_from).split(",")[0];
  const what = c.title ? `in "${c.title}"` : "busy";
  return `${name} is ${what} on ${day}, ${timeRange(c.busy_from, c.busy_to)}.`;
}

export function meetingErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  if (/meeting of a planned call/.test(text))
    return "This is the meeting of a planned call, so it stays a client call on the same deal or brand.";
  if (/only the organiser/.test(text))
    return "Only the organiser can change this meeting.";
  if (/only a scheduled meeting|cancelled meeting is final/.test(text))
    return "This meeting is no longer scheduled. Book a new one.";
  if (/colleagues as people/.test(text))
    return "One of the guests works here. Add them under People, so their time is checked.";
  if (/guest email/.test(text)) return "One of the guest emails is not valid.";
  if (/lasts at most/.test(text)) return "A meeting lasts at most 7 days.";
  if (/done only after/.test(text))
    return "A meeting can be marked done once it has started.";
  if (/interview keeps its name/.test(text))
    return "An interview keeps its name and has no agenda or outcome here: feedback goes on the candidate's page.";
  if (/do not name the candidate/.test(text))
    return "Do not name the candidate in the place or the reason: people who may not see them read it.";
  if (/salary does not go/.test(text))
    return "Salary does not go in the panel. Leave it out.";
  if (/PAN or Aadhaar number/.test(text))
    return "This looks like a card, account, PAN or Aadhaar number. Leave it out.";
  if (/interview has no guests/.test(text))
    return "An interview has no guests here. Tell the candidate yourself.";
  if (/not on this meeting/.test(text))
    return "You are not on this meeting, or it is no longer scheduled.";
  if (error?.code === "42501")
    return "You cannot link the meeting to that brand, opportunity or project, or change this meeting.";
  if (["23514", "22023", "23502", "22P02"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return "The meeting could not be saved. Try again in a moment.";
}

export const KIND_LABEL: Record<EnumValue<"meeting_kind">, string> = {
  client_call: "Client call",
  internal: "Internal",
  shoot: "Shoot",
  interview: "Interview",
  review: "Review",
  other: "Other",
};
