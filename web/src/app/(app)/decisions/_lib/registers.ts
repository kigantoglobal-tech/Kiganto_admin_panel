import { requireMe } from "@/lib/auth/require-me";
import { formatDate, istDateKey } from "@/lib/format";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import { daysBetween } from "./days";

export { daysBetween };

/**
 * Shared by the three registers of P1-T16 (/handoffs, /blockers,
 * /decisions): people embeds, alert badges, days and the remark key of a
 * row. Every read is the signed-in person's (G-04, G-05).
 */

export interface PersonRef {
  id: string;
  name: string;
}

export interface PersonEmbed {
  id: string;
  full_name: string;
  display_name: string | null;
}

export function person(
  value: PersonEmbed | null | undefined,
): PersonRef | null {
  if (!value) return null;
  return { id: value.id, name: value.display_name || value.full_name };
}

export const PERSON_EMBED = "id, full_name, display_name";

export type SearchParams = Promise<
  Record<string, string | string[] | undefined>
>;

export function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Today in Asia/Kolkata as YYYY-MM-DD (G-09: dates of the registers are IST dates). */
export function istToday(now: Date = new Date()): string {
  return istDateKey(now);
}

/** How long ago a record was raised, in days (IST calendar days), as words. */
export function ageText(createdAt: string, now: Date = new Date()): string {
  const days = daysBetween(istDateKey(createdAt), istToday(now));
  if (days <= 0) return "Today";
  return days === 1 ? "1 day" : `${days} days`;
}

/** A date column (YYYY-MM-DD) for people: "Wed 24 Dec". */
export function dayText(
  value: string | null | undefined,
  missing = "Not set",
): string {
  return formatDate(value || null, { missing });
}

export interface AlertBadgeCount {
  recordId: string;
  open: number;
  severity: string;
  /** The newest of them, which the badge opens. */
  alertId?: string;
}

/**
 * Open alerts on these records (public.alert_badges_for, P1-T13: RLS decides
 * which alerts count; G-16, never computed here). An empty map on failure: a
 * badge is a hint and the row still shows.
 */
export async function loadRecordAlerts(
  recordType: "blocker" | "handoff" | "decision",
  ids: readonly string[],
): Promise<Map<string, AlertBadgeCount>> {
  await requireMe();
  const map = new Map<string, AlertBadgeCount>();
  const keys = [...new Set(ids)].slice(0, 500);
  if (keys.length === 0) return map;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("alert_badges_for", {
    p_keys: keys.map((id) => ({ record_type: recordType, record_id: id })),
  });
  if (error || !Array.isArray(data)) return map;
  for (const row of data) {
    map.set(row.record_id, {
      recordId: row.record_id,
      open: row.open_count,
      severity: row.top_severity,
      alertId: row.newest_alert_id,
    });
  }
  return map;
}

/**
 * Where a row's remarks live. Handoffs, blockers and decisions are not a
 * remark record type (spec threads.record_type), so a row's remarks sit on
 * the record it belongs to, anchored to the row (docs/03 §1 anchors): the
 * task, else the project, else the brand, else a page.
 */
export interface RemarkKey {
  recordType: "task" | "project" | "brand" | "page";
  recordId: string | null;
  pageKey: string | null;
  anchor: string | null;
  startPageKey: string;
}

export function remarkKey(input: {
  anchorKind: "blocker" | "handoff" | "decision";
  id: string;
  taskId?: string | null;
  projectId?: string | null;
  brand?: { id: string; slug: string } | null;
  page: string;
}): RemarkKey {
  const anchor = `${input.anchorKind}:${input.id}`;
  if (input.taskId) {
    return {
      recordType: "task",
      recordId: input.taskId,
      pageKey: null,
      anchor,
      startPageKey: "tasks",
    };
  }
  if (input.projectId) {
    return {
      recordType: "project",
      recordId: input.projectId,
      pageKey: null,
      anchor,
      startPageKey: "tasks",
    };
  }
  if (input.brand) {
    return {
      recordType: "brand",
      recordId: input.brand.id,
      pageKey: null,
      anchor,
      startPageKey: `brand:${input.brand.slug}`,
    };
  }
  return {
    recordType: "page",
    recordId: null,
    pageKey: input.page,
    anchor,
    startPageKey: input.page,
  };
}

/**
 * Plain words for a refused register write. Only the database's own fixed
 * messages are matched; anything else gets a general sentence (G-06).
 */
const KNOWN: readonly [RegExp, string][] = [
  SAVED_BEFORE_RULE,
  [/handoffs_decline_reason_given/, "Say why you decline the handoff."],
  [
    /a reason is given only when the receiving side declines/,
    "A reason is given only when the receiving side declines.",
  ],
  [
    /status moves only from requested/,
    "A handoff moves from requested to accepted or declined, then to done.",
  ],
  [
    /agreed date is frozen/,
    "The agreed date cannot change once the handoff is accepted, declined or done.",
  ],
  [
    /only the requesting side moves the agreed date/,
    "Only the requesting side moves the agreed date.",
  ],
  [
    /notes_complete is confirmed by the receiving side/,
    "Only the receiving side confirms the notes.",
  ],
  [
    /decider_id: names the Founder or the Business Head/,
    "The decider is the Founder or the Business Head.",
  ],
  [
    /only the Founder or the Business Head decides/,
    "Only the Founder or the Business Head decides.",
  ],
  [
    /choose somebody who works here/,
    "This person has left. Choose somebody who works here.",
  ],
  [
    /choose somebody of Sales or Sales Operations/,
    "Choose somebody of Sales or Sales Operations: the task of this handoff is for them.",
  ],
  [
    /due time is over already/,
    "This due time is over already. Choose a later one.",
  ],
  [/this handoff is closed/, "This handoff is closed already."],
  [
    /only the receiving side accepts a handoff|no handoff you can accept/,
    "Only the receiving side accepts a handoff and makes its task, never whoever asked.",
  ],
];

/** An update that names the version the form was filled with, and found no such row. */
export const NOT_SAVED_OVER =
  "Nothing was saved: somebody else changed this after you opened it, or you can no longer change it.";

export function registerErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
  what: string,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) {
    if (pattern.test(text)) return words;
  }
  if (error?.code === "42501")
    return `You cannot make this change to this ${what}.`;
  if (
    error?.code === "23514" ||
    error?.code === "22023" ||
    error?.code === "23502"
  ) {
    return "Some details are missing or not valid. Check the form and try again.";
  }
  return `The ${what} could not be saved. Try again in a moment.`;
}
