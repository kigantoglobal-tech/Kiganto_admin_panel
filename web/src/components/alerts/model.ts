/**
 * The alert window: types and pure rules (P4-T12; docs/03 §5, docs/09
 * AlertPopover). The database decides what a person may do with an alert and
 * what its ladder is (public.alert_window); nothing here works out an alert
 * (G-16). These functions only put its answer into words.
 */
import { alertHref } from "@/components/home/model";
import { snoozeOptions } from "@/components/notifications/model";
import { keyId } from "@/components/threads/model";
import type { EnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";

export interface AlertEvent {
  id: string;
  kind: string;
  at: string;
  note: string | null;
  /** Null for the alert engine. */
  by: string | null;
}

export interface AlertLadderStep {
  level: number;
  /** The alert has climbed this step. */
  reached: boolean;
  /** When it falls due, a snooze and "I'm on it" counted. */
  at: string;
  /** The posts the rule names, e.g. "team_lead". */
  to: string[];
  /** Who holds them now. */
  people: string[];
}

export interface AlertRights {
  act: boolean;
  acknowledge: boolean;
  snooze: boolean;
  wake: boolean;
  note: boolean;
  resolve: boolean;
  hand_over: boolean;
  comment: boolean;
  make_task: boolean;
}

/** What public.alert_window(id) returns. */
export interface AlertDetails {
  id: string;
  /** Changes when someone acts on the alert; sent back with an action. */
  version: string;
  rule_code: string;
  rule: string | null;
  severity: EnumValue<"severity">;
  state: EnumValue<"alert_state">;
  live: boolean;
  title: string;
  detail: string;
  record_type: string;
  record_id: string | null;
  brand_id: string | null;
  record_open: boolean;
  record_label: string | null;
  link_path: string;
  link_query: string | null;
  first_seen_at: string;
  last_seen_at: string;
  owner_id: string;
  owner: string;
  mine: boolean;
  /** The owner the rule names, when someone handed the alert over. */
  rule_owner: string | null;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  ack_note: string | null;
  snoozed_until: string | null;
  level: number;
  resolved_at: string | null;
  resolved_by: string | null;
  resolution_note: string | null;
  clears_itself: boolean;
  /** The latest a snooze may end now; null when its time is used up. */
  snooze_until: string | null;
  may: AlertRights;
  told: {
    name: string;
    at: string;
    escalated: boolean;
    /** The person they cover, when it reached them as a delegate. */
    covers: string | null;
  }[];
  ladder: AlertLadderStep[];
  task: { id: string; key: string | null } | null;
  /** Who a task from this alert may be given to: its owner, or me. */
  task_for: { id: string; name: string }[];
  /** I could make a task, but this alert makes none: more people would read it. */
  no_task: boolean;
  events: AlertEvent[];
  /** Other live alerts on the same record. */
  others: { id: string; title: string; severity: EnumValue<"severity"> }[];
}

export type AlertAction =
  "acknowledge" | "snooze" | "wake" | "resolve" | "note" | "hand_over";

const NOUNS: Readonly<Record<string, string>> = {
  thread: "remark",
  opportunity: "deal",
  integration_connection: "connection",
  monthly_deliverable: "deliverable",
  department: "page",
  person: "page",
};

/** The record's type in plain words, for any type: "client issue", "deal". */
export function recordNoun(recordType: string): string {
  return NOUNS[recordType] ?? recordType.replaceAll("_", " ");
}

/** The alert's page without the alert itself: what Go to opens. */
export function recordHref(
  alert: Pick<AlertDetails, "link_path" | "link_query">,
): string {
  const query = (alert.link_query ?? "")
    .split("&")
    .filter((part) => part && !part.startsWith("alert="))
    .join("&");
  return alertHref(alert.link_path, query || null);
}

/**
 * What Go to and a link outline: the record's row, which sits on its brand
 * when it is not a remark record itself (a client issue). Else the alert's own
 * line in a strip; but not when the link names an item (?issue=, ?line=): the
 * page brings that one into view, and the strip at the top would take it away.
 */
export function alertTargets(
  alert: Pick<
    AlertDetails,
    "id" | "record_type" | "record_id" | "brand_id" | "link_path" | "link_query"
  >,
): string[] {
  const { record_type, record_id, brand_id } = alert;
  const key = (
    recordType: string,
    recordId: string,
    anchor: string | null = null,
  ) => keyId({ recordType, recordId, pageKey: null, anchor });
  return [
    ...(record_id ? [key(record_type, record_id)] : []),
    ...(record_id && brand_id
      ? [key("brand", brand_id, `${record_type}:${record_id}`)]
      : []),
    ...(recordHref(alert).includes("?") ? [] : [key("alert", alert.id)]),
  ];
}

/** "Hema T. is on it": one line of the history. */
export function eventText(event: AlertEvent): string {
  const who = event.by ?? "Someone";
  switch (event.kind) {
    case "raised":
      return "Raised by the rule";
    case "escalated":
      return "Escalated";
    case "acknowledged":
      return `${who} is on it`;
    case "snoozed":
      return event.by ? `${who} snoozed it` : "The snooze was shortened";
    case "resolved":
      return `${who} resolved it`;
    case "auto_resolved":
      return "Cleared itself";
    case "reopened":
      return event.by ? `${who} opened it again` : "Open again";
    case "owner_changed":
      return "The owner changed";
    case "handed_over":
      return `${who} handed it over`;
    case "note":
      return `${who} added a note`;
    case "task_made":
      return `${who} made a task`;
    default:
      return event.kind.replaceAll("_", " ");
  }
}

const POSTS: Readonly<Record<string, string>> = {
  manager: "their manager",
  hr: "HR",
};

function post(target: string): string {
  return POSTS[target] ?? `the ${target.replaceAll("_", " ")}`;
}

/** "Meera and Jai", "Meera, Jai and Hema". */
export function list(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? "")
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

/** Who is told next, and when; null for a closed alert or at the top of the ladder. */
export function nextStep(
  alert: Pick<AlertDetails, "live" | "ladder">,
  now: Date = new Date(),
): string | null {
  const step = alert.live ? alert.ladder.find((s) => !s.reached) : undefined;
  if (!step) return null;
  const who = step.people.length
    ? list(step.people)
    : `${list(step.to.map(post))} (nobody holds that post now)`;
  const when =
    new Date(step.at).getTime() <= now.getTime()
      ? "at the next check"
      : `on ${formatDateTime(step.at)}`;
  return `${who}, ${when}, if it is still open`;
}

/** Where it stands, in one or two sentences, for the box at the top. */
export function standing(alert: AlertDetails): string | null {
  switch (alert.state) {
    case "acknowledged":
      return `${alert.acknowledged_by ?? "Someone"} is on it${alert.ack_note ? `: ${alert.ack_note}` : "."}`;
    case "snoozed":
      return `Snoozed until ${formatDateTime(alert.snoozed_until)}. It opens again then if it is still true.`;
    case "resolved":
      return `${alert.resolved_by ?? "Someone"} resolved it on ${formatDateTime(alert.resolved_at)}${alert.resolution_note ? `: ${alert.resolution_note}` : "."}`;
    case "auto_resolved":
      return `This alert cleared itself on ${formatDateTime(alert.resolved_at)}. ${(alert.resolution_note ?? "").replace(/^Cleared: (.)/, (_, c: string) => c.toUpperCase())}`.trim();
    default:
      return null;
  }
}

/** Why someone who may act on it is not offered "I'm on it" or Snooze. */
export function withheld(alert: AlertDetails): string | null {
  if (!alert.live) return null;
  if (!alert.may.act)
    return "You can read this alert. Only the person it is with, the people above them and whoever covers for them can act on it.";
  if (
    alert.level > 0 &&
    !alert.may.snooze &&
    !alert.may.acknowledge &&
    alert.state !== "acknowledged"
  )
    return "It was escalated, so the person it was escalated to, or someone above, says who is on it or snoozes it.";
  if (alert.may.acknowledge && alert.snooze_until === null)
    return "Its snooze time is used up.";
  return null;
}

/** Why Create task is not offered to someone who makes tasks. */
export function noTask(
  alert: Pick<AlertDetails, "no_task" | "record_type">,
): string | null {
  if (!alert.no_task) return null;
  return alert.record_type === "thread"
    ? "To make a task of it, open the remark and choose Make a task."
    : "No task is made from this alert, because more people read a task than may read what it is about.";
}

/** The snooze times that fit what is left of the limit; the last one is the limit. */
export function snoozeChoices(
  snoozeUntil: string,
  now: Date = new Date(),
): { id: string; label: string; until: Date }[] {
  const limit = new Date(snoozeUntil);
  return [
    ...snoozeOptions(now).filter((o) => o.until < limit),
    { id: "limit", label: "As long as allowed", until: limit },
  ];
}

/** Our own fixed messages, in plain words (G-06: no other database text is shown). */
const OWN =
  /^(You cannot act on this alert|You cover this alert|This alert |Say |Pick when|Only an open |High and critical alerts|Alerts can be|Hand the alert|Give the task|People who cannot read this alert|.{1,80} cannot open this alert's record)/;

export function alertErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  if (OWN.test(text)) return /[.!?)]$/.test(text) ? text : `${text}.`;
  if (error?.code === "42501") return "You cannot do this with this alert.";
  return "That did not work. Nothing was changed. Try again in a moment.";
}
