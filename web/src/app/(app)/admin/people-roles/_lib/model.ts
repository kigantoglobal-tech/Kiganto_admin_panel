import { z } from "zod";
import { APP_ROLES, type AppRole } from "@/lib/enums";

/**
 * People and roles (docs/09 §4, docs/04 §1 and §7): who opens the page and
 * what its forms offer. The database checks every change again
 * (20261226090000_32_people_changes); this only hides what it would refuse.
 */

const BASIC: readonly AppRole[] = ["employee", "sales_exec", "talent"];
const TOP: readonly AppRole[] = ["founder", "business_head"];

/** The Portal Admin reads; the Founder, the Business Head and HR change. */
export function peopleRolesAccess(role: AppRole): "none" | "read" | "change" {
  if ([...TOP, "hr"].includes(role)) return "change";
  return role === "portal_admin" ? "read" : "none";
}

/** Why the reader may not change this person, or null when they may. */
export function whyNot(
  me: { id: string; role: AppRole },
  person: { id: string; role: AppRole },
): string | null {
  if (peopleRolesAccess(me.role) !== "change")
    return "You can look here, but not change anyone. The Founder, the Business Head and HR do that.";
  if (me.id === person.id)
    return "Nobody changes their own role, place, manager or last day. Ask the Founder, the Business Head or HR.";
  if (me.role !== "founder" && TOP.includes(person.role))
    return "Only the Founder changes the Founder's or the Business Head's record.";
  return null;
}

/** The roles the reader may give this person; one entry means it stays. */
export function rolesToGive(viewer: AppRole, now: AppRole): AppRole[] {
  const may =
    viewer === "founder"
      ? APP_ROLES
      : viewer === "business_head"
        ? APP_ROLES.filter((role) => !TOP.includes(role))
        : viewer === "hr" && BASIC.includes(now)
          ? BASIC
          : [now];
  return APP_ROLES.filter((role) => role === now || may.includes(role));
}

/** HR sets the manager of an employee, a sales executive or talent only. */
export function setsManager(viewer: AppRole, now: AppRole): boolean {
  return viewer !== "hr" || BASIC.includes(now);
}

/** HR does not move a Team Lead or the head of a unit. */
export function setsPlace(viewer: AppRole, now: AppRole): boolean {
  return (
    viewer !== "hr" ||
    !["team_lead", "digital_marketing_head", "operations_head"].includes(now)
  );
}

/** Who brings somebody back after an exit: for a post HR may not give, the Business Head or the Founder. */
export function bringsBack(viewer: AppRole, role: AppRole): boolean {
  return viewer !== "hr" || BASIC.includes(role);
}

const DAY_MS = 86_400_000;

/** Since when somebody could have signed in: "Joined Mon 14 Dec, 14 days ago". */
export function joinedText(
  joined: string | null,
  today: string,
  date: (day: string) => string,
): string {
  if (!joined) return "Joining date not entered";
  const days = Math.round((Date.parse(today) - Date.parse(joined)) / DAY_MS);
  if (days < 0) return `Starts ${date(joined)}`;
  if (days === 0) return "Joined today";
  return `Joined ${date(joined)}, ${days === 1 ? "1 day" : `${days} days`} ago`;
}

export interface Unit {
  id: string;
  code: string;
  name: string;
  departments: { id: string; name: string }[];
}

/** One field for unit and department, so the two always fit together. */
export const placeValue = (unit: string, department: string | null) =>
  department ? `${unit}/${department}` : unit;

const GUID = "[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}";
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a day")
  .or(z.literal(""))
  .transform((v) => v || null);

export const placeSchema = z.object({
  id: z.guid(),
  role: z.enum(APP_ROLES),
  place: z
    .string()
    .regex(new RegExp(`^${GUID}(?:/${GUID})?$`, "i"), "Choose a place")
    .transform((v) => {
      const [unit, department] = v.split("/");
      return { unit: unit!, department: department ?? null };
    }),
  manager_id: z
    .guid("Choose a manager")
    .or(z.literal(""))
    .transform((v) => v || null),
});
export const placeWas = z.object({
  role: z.string(),
  unit_id: z.string(),
  department_id: z.string().nullable(),
  manager_id: z.string().nullable(),
});

export const exitSchema = z.object({
  id: z.guid(),
  exit_on: day,
  left: z.literal("on").optional(),
  confirmed: z.literal("on").optional(),
  back: z.literal("yes").optional(),
});
export const exitWas = z.object({
  exit_on: z.string().nullable(),
  employment_status: z.string(),
});

export const remitSchema = z.object({
  id: z.guid(),
  scope: z
    .string()
    .regex(
      new RegExp(`^(unit|department):${GUID}$`, "i"),
      "Choose what to oversee",
    ),
  reason: z
    .string()
    .trim()
    .min(1, "Say why")
    .max(500, "Keep it under 500 characters"),
});
