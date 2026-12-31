/**
 * Notifications UI: types and pure rules (P1-T11; docs/03 §4 bell, Inbox and
 * toasts, §6 quiet hours; docs/09 §5). Nothing here talks to the database or
 * the DOM, so all of it is unit tested (model.test.ts). The database decides
 * every row a person may read or change (RLS, G-04); these rules only pick
 * what to show.
 */
import type { Database } from "@/types/database";
import { kindSpec } from "./kinds";

type Enums = Database["public"]["Enums"];
export type NotifPriority = Enums["notif_priority"];

/**
 * The columns the UI reads. The delivery columns (push_state, email_detail and
 * the rest) are dispatch's and are never selected.
 */
export const NOTIFICATION_COLUMNS =
  "id, kind, reason, title, body, link_path, link_query, record_type, record_id, thread_id, alert_id, actor_id, on_behalf_of, priority, group_key, seen_at, read_at, done_at, snoozed_until, created_at";

export interface NotificationRow {
  id: string;
  kind: string;
  reason: string;
  title: string;
  body: string | null;
  link_path: string;
  link_query: string | null;
  record_type: string | null;
  record_id: string | null;
  thread_id: string | null;
  alert_id: string | null;
  actor_id: string | null;
  /** Set when the notification reached a delegate for someone away (P1-T17): the bell shows "For <name>". */
  on_behalf_of?: string | null;
  priority: NotifPriority | null;
  group_key: string | null;
  seen_at: string | null;
  read_at: string | null;
  done_at: string | null;
  snoozed_until: string | null;
  created_at: string;
}

/** The four columns a person may change on their own notifications (07_threads column grants). */
export type ReadStatePatch = Partial<
  Pick<NotificationRow, "read_at" | "seen_at" | "done_at" | "snoozed_until">
>;

// ---------------------------------------------------------------------------
// Reason chips (docs/03 §4 Bell: Assigned · Mentioned · Reply · Alert · Escalated · Review · Access)
// ---------------------------------------------------------------------------

const ALERT_KINDS: ReadonlySet<string> = new Set([
  "remark_overdue",
  "meeting_conflict",
  "call_claim_needed",
]);

export function reasonChip(
  row: Pick<NotificationRow, "kind" | "reason">,
): string {
  if (row.kind.startsWith("alert_") || ALERT_KINDS.has(row.kind)) {
    return row.reason === "escalated" ? "Escalated" : "Alert";
  }
  if (row.kind === "chat_message") return "Chat";
  switch (row.reason) {
    case "assigned":
      return "Assigned";
    case "mentioned":
      return "Mentioned";
    case "reply":
      return "Reply";
    // Whoever watches a chat gets its replies, and whoever watches deals their amounts.
    case "watching":
      return row.kind.startsWith("remark_") ? "Reply" : "Update";
    case "escalated":
      return "Escalated";
    case "review":
      return "Review";
    case "access":
      return "Access";
    case "digest":
      return "Digest";
    default:
      return "Update";
  }
}

/** Not done, and not snoozed past `now`. */
export function isActive(
  row: Pick<NotificationRow, "done_at" | "snoozed_until">,
  now: Date = new Date(),
): boolean {
  if (row.done_at) return false;
  return (
    !row.snoozed_until || new Date(row.snoozed_until).getTime() <= now.getTime()
  );
}

/** The chat between people a notification is about (Q-51), or null. */
export function chatIdOf(
  row: Pick<NotificationRow, "record_type" | "record_id">,
): string | null {
  return row.record_type === "chat" ? row.record_id : null;
}

/** A remark or a chat between people lives in Chats; everything else in Updates (docs/03 §4). */
export function isChat(
  row: Pick<NotificationRow, "thread_id" | "record_type" | "record_id">,
): boolean {
  return !!row.thread_id || chatIdOf(row) !== null;
}

/** The message a notification leads to (msg=<id> in its link), or null. */
export function messageOf(
  row: Pick<NotificationRow, "link_query">,
): string | null {
  const m = /(?:^|&)msg=([0-9a-f-]{36})(?:&|$)/i.exec(row.link_query ?? "");
  return m ? m[1] : null;
}

// ---------------------------------------------------------------------------
// Grouping (docs/03 §4: repeated updates are one line, by group_key; N5)
// ---------------------------------------------------------------------------

export interface NotificationLine {
  /** group_key, or the row's own id when it has none. */
  key: string;
  /** Newest first. */
  rows: NotificationRow[];
  newest: NotificationRow;
  count: number;
  unread: boolean;
  unseen: boolean;
  /** "Ravi T. and 2 others replied on Urban Threads" when several people did it. */
  title: string;
}

/**
 * Groups rows by group_key (rows with none stand alone), newest group first.
 * `names` maps actor ids to the names the database gave; with more than one
 * actor in a group, the newest actor's name at the start of the title becomes
 * "<name> and N other(s)".
 */
export function groupNotifications(
  rows: readonly NotificationRow[],
  names: ReadonlyMap<string, string> = new Map(),
): NotificationLine[] {
  const sorted = [...rows].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
  const groups = new Map<string, NotificationRow[]>();
  for (const row of sorted) {
    const key = row.group_key ? `g:${row.group_key}` : `n:${row.id}`;
    const list = groups.get(key);
    if (list) list.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.entries()].map(([key, list]) => {
    const newest = list[0];
    const actors = [
      ...new Set(list.map((r) => r.actor_id).filter((a): a is string => !!a)),
    ];
    let title = newest.title;
    const name = newest.actor_id ? names.get(newest.actor_id) : undefined;
    if (actors.length > 1 && name && title.startsWith(`${name} `)) {
      const others = actors.length - 1;
      title = `${name} and ${others} other${others === 1 ? "" : "s"}${title.slice(name.length)}`;
    }
    return {
      key,
      rows: list,
      newest,
      count: list.length,
      unread: list.some((r) => r.read_at === null),
      unseen: list.some((r) => r.seen_at === null),
      title,
    };
  });
}

/** What a line says beyond its visible text, for screen readers: ", 5 updates, unread". */
export function lineExtra(
  line: Pick<NotificationLine, "count" | "unread">,
): string {
  return `${line.count > 1 ? `, ${line.count} updates` : ""}${line.unread ? ", unread" : ""}`;
}

/** "Mentioned. Ravi T. replied on Urban Threads, 5 updates, unread, 3 minutes ago". */
export function lineName(line: NotificationLine, when: string): string {
  const parts = [`${reasonChip(line.newest)}.`, line.title];
  if (line.count > 1) parts.push(`, ${line.count} updates`);
  if (line.unread) parts.push(", unread");
  parts.push(`, ${when}`);
  return parts.join(" ").replace(/ ,/g, ",");
}

// ---------------------------------------------------------------------------
// Quiet hours and toasts (docs/03 §4 Toasts, §6 Quiet hours; TODO(Q-40) 21:00-08:00)
// ---------------------------------------------------------------------------

export const DEFAULT_QUIET = { start: "21:00", end: "08:00" } as const;

/** Minutes since midnight of "HH:MM" or "HH:MM:SS"; null when it is not a time. */
export function minutesOf(time: string | null | undefined): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(time ?? "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const IST_OFFSET_MS = 330 * 60_000;

/** Minutes since midnight in IST (no daylight saving). */
export function istMinutes(now: Date): number {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  return ist.getUTCHours() * 60 + ist.getUTCMinutes();
}

/**
 * Is `now` inside the person's quiet hours (IST)? The same rule as the
 * database's delivery.in_quiet: equal start and end means no quiet hours, a
 * start after the end runs over midnight. Unreadable times fall back to the
 * defaults.
 */
export function inQuietHours(
  now: Date,
  start: string | null | undefined,
  end: string | null | undefined,
): boolean {
  const s = minutesOf(start) ?? (minutesOf(DEFAULT_QUIET.start) as number);
  const e = minutesOf(end) ?? (minutesOf(DEFAULT_QUIET.end) as number);
  if (s === e) return false;
  const t = istMinutes(now);
  return s > e ? t >= s || t < e : t >= s && t < e;
}

/** A toast for a high or critical notification that just arrived, never in quiet hours or for my own action. */
export function shouldToast(
  row: Pick<NotificationRow, "priority" | "actor_id" | "read_at" | "done_at">,
  context: { me: string; quiet: boolean },
): boolean {
  if (context.quiet) return false;
  if (row.actor_id === context.me) return false;
  if (row.read_at || row.done_at) return false;
  return row.priority === "high" || row.priority === "critical";
}

export const TOAST_MS = 6_000;

// ---------------------------------------------------------------------------
// Snooze (docs/03 §4: 1 hour, tomorrow 9:00, next Monday, custom)
// ---------------------------------------------------------------------------

/** The instant of hh:mm IST on the IST calendar day `days` after `now`'s. */
function istAt(now: Date, days: number, hour: number, minute = 0): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const utc = Date.UTC(
    ist.getUTCFullYear(),
    ist.getUTCMonth(),
    ist.getUTCDate() + days,
    hour,
    minute,
  );
  return new Date(utc - IST_OFFSET_MS);
}

export function snoozeOptions(now: Date = new Date()): {
  id: "hour" | "tomorrow" | "monday";
  label: string;
  until: Date;
}[] {
  const istDay = new Date(now.getTime() + IST_OFFSET_MS).getUTCDay(); // 0 Sunday
  const toMonday = (8 - istDay) % 7 || 7;
  return [
    {
      id: "hour",
      label: "In 1 hour",
      until: new Date(now.getTime() + 3_600_000),
    },
    { id: "tomorrow", label: "Tomorrow, 9:00 am", until: istAt(now, 1, 9) },
    {
      id: "monday",
      label: "Next Monday, 9:00 am",
      until: istAt(now, toMonday, 9),
    },
  ];
}

/** A datetime-local value ("2026-12-24T10:30") read as IST; null when malformed or not in the future. */
export function istLocalToDate(
  value: string,
  now: Date = new Date(),
): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value);
  if (!m) return null;
  const [y, mo, d, h, mi] = m.slice(1).map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h > 23 || mi > 59) return null;
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi) - IST_OFFSET_MS);
  if (Number.isNaN(date.getTime()) || date.getTime() <= now.getTime())
    return null;
  return date;
}

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

/**
 * Where a notification's Go to leads: its link_path and link_query, only as a
 * path on this site ("/x?y"). Anything else (an absolute URL, "//host", a
 * backslash, control characters) is "/".
 */
export function notificationHref(
  row: Pick<NotificationRow, "link_path" | "link_query">,
): string {
  const path = row.link_path ?? "/";
  const unsafe = /[\\\u0000-\u001f\u007f]/;
  if (!path.startsWith("/") || path.startsWith("//") || unsafe.test(path))
    return "/";
  const query = (row.link_query ?? "").replace(/^\?/, "");
  if (query && (unsafe.test(query) || query.includes("#"))) return path;
  return query ? `${path}?${query}` : path;
}

// ---------------------------------------------------------------------------
// Web push (docs/08 Web Push, docs/07 §1 PWA)
// ---------------------------------------------------------------------------

/** A VAPID public key: an uncompressed P-256 point, 65 bytes, as base64url (87 characters). */
export function isVapidPublicKey(
  key: string | undefined | null,
): key is string {
  return (
    typeof key === "string" &&
    /^[A-Za-z0-9_-]{87}$/.test(key) &&
    key.startsWith("B")
  );
}

export function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(Math.ceil(value.length / 4) * 4, "=");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

/** "Chrome on Windows" from a user agent, for the device list. */
export function deviceName(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  const browser = /Edg\//.test(ua)
    ? "Edge"
    : /Firefox\//.test(ua)
      ? "Firefox"
      : /Chrome\//.test(ua)
        ? "Chrome"
        : /Safari\//.test(ua)
          ? "Safari"
          : "A browser";
  const os = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Mac OS X|Macintosh/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : null;
  return os ? `${browser} on ${os}` : browser;
}

// ---------------------------------------------------------------------------
// Preferences (notification_preferences; how delivery.plan reads them, P1-T12)
// ---------------------------------------------------------------------------

export interface PreferenceRow {
  kind: string;
  push: boolean | null;
  email: boolean | null;
  whatsapp: boolean | null;
}

export interface ChannelState {
  /** What the person gets now. */
  on: boolean;
  /** The toggle cannot change it; `why` says so. */
  locked: boolean;
  why: string | null;
}

export interface KindChannels {
  push: ChannelState;
  email: ChannelState;
  whatsapp: ChannelState;
}

/**
 * The switches of one kind, as delivery.plan applies them: a kind without push
 * never pushes; critical items always push and email whatever the switch says;
 * email is on by default for "now" and "if unread" kinds and off for "digest"
 * and "none" ones; WhatsApp is only for critical items of kinds that have it,
 * and only for people who opt in.
 */
export function channelsFor(
  kind: string,
  pref: PreferenceRow | null,
): KindChannels {
  const spec = kindSpec(kind);
  const critical = spec?.priority === "critical";
  const pushDefault = spec?.push ?? false;
  // delivery.plan sends no email about a chat, whatever is chosen here (Q-51).
  const chat = kind.startsWith("chat_");
  const emailDefault = spec
    ? ["now", "if_unread", "by_severity"].includes(spec.email)
    : false;
  return {
    push: !pushDefault
      ? { on: false, locked: true, why: "Not sent by push" }
      : critical
        ? { on: true, locked: true, why: "Critical: always sent" }
        : { on: pref?.push ?? true, locked: false, why: null },
    email: chat
      ? { on: false, locked: true, why: "Not sent by email" }
      : critical
        ? { on: true, locked: true, why: "Critical: always sent" }
        : { on: pref?.email ?? emailDefault, locked: false, why: null },
    whatsapp: !spec?.whatsapp
      ? { on: false, locked: true, why: "Not sent on WhatsApp" }
      : { on: pref?.whatsapp ?? false, locked: false, why: null },
  };
}

/** The rows as they were before a failed change: each changed row goes back, newest first. */
export function restoreRows(
  list: readonly NotificationRow[],
  before: readonly NotificationRow[],
): NotificationRow[] {
  const back = new Map(before.map((r) => [r.id, r]));
  const kept = list.filter((r) => !back.has(r.id));
  return [...kept, ...back.values()].sort((a, b) =>
    b.created_at.localeCompare(a.created_at),
  );
}

/**
 * What the bell follows in the dock: which chats are in it and whether each is
 * folded. Go to and Pin change it, so the bell steps aside; the dock's first
 * read after hydration (a new, equal array) does not, so a bell opened by a
 * click that lands just after hydration stays open (e2e N5 in CI).
 */
export function dockSignature(
  dock: readonly {
    key: {
      recordType: string;
      recordId: string | null;
      pageKey: string | null;
      anchor: string | null;
    };
    folded: boolean;
  }[],
): string {
  return dock
    .map(
      (i) =>
        `${[i.key.recordType, i.key.recordId ?? "", i.key.pageKey ?? "", i.key.anchor ?? ""].join("|")}:${i.folded ? "folded" : "open"}`,
    )
    .join("\n");
}

/**
 * The "For <name>" chip of a notification a delegate gets for the person
 * they cover (P1-T17, docs/02 F17), or null. Without the name (not loaded,
 * or not readable) it says "For someone you cover", never an id.
 */
export function onBehalfChip(
  row: Pick<NotificationRow, "on_behalf_of">,
  names: ReadonlyMap<string, string>,
): string | null {
  if (!row.on_behalf_of) return null;
  const name = names.get(row.on_behalf_of);
  return name ? `For ${name}` : "For someone you cover";
}
