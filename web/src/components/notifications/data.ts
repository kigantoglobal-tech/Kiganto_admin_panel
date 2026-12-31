"use client";

import {
  type AlertSubject,
  readSubjectsOfIds,
  wholeTitle,
} from "@/components/alerts/subject-names";
import { ruleText } from "@/lib/format";
import { createClient } from "@/lib/supabase/browser";
import {
  NOTIFICATION_COLUMNS,
  type NotificationRow,
  type PreferenceRow,
  type ReadStatePatch,
} from "./model";

/**
 * Every browser read and write of the notifications UI, as the signed-in
 * person (publishable key and session, G-05). notifications_select returns
 * only the person's own rows, and the column grants let them change only
 * read_at, seen_at, done_at and snoozed_until (07_threads, 14_cron). Errors
 * carry no database text (G-06).
 */

export class NotificationsError extends Error {
  override name = "NotificationsError";
}

function db() {
  return createClient();
}

/** Null: asked for, but not readable or not found. */
export type KnownSubjects = Map<string, AlertSubject | null>;

/**
 * A message about an alert names its brand and task, as the alert does in the
 * lists, and has its times as the panel writes them. `known` keeps the names,
 * so the read of every minute asks only for alerts that are new.
 */
async function named(
  rows: readonly NotificationRow[],
  known: KnownSubjects,
): Promise<NotificationRow[]> {
  const ids = [
    ...new Set(
      rows.flatMap((row) =>
        row.alert_id && !known.has(row.alert_id) ? [row.alert_id] : [],
      ),
    ),
  ];
  try {
    const found = await readSubjectsOfIds(db(), ids);
    for (const id of ids) known.set(id, found.get(id) ?? null);
  } catch {
    // The names are extra: without them the messages have their own titles.
  }
  return rows.map((row) =>
    row.alert_id
      ? {
          ...row,
          title: ruleText(wholeTitle(row.title, known.get(row.alert_id))),
          body: row.body && ruleText(row.body),
        }
      : row,
  );
}

/** The person's newest notifications that are not done and not snoozed now. */
export async function loadActive(
  limit = 100,
  known: KnownSubjects = new Map(),
): Promise<NotificationRow[]> {
  const now = new Date().toISOString();
  const { data, error } = await db()
    .from("notifications")
    .select(NOTIFICATION_COLUMNS)
    .is("done_at", null)
    .or(`snoozed_until.is.null,snoozed_until.lte.${now}`)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new NotificationsError("Notifications could not be loaded.");
  return named((data ?? []) as NotificationRow[], known);
}

/** How many of them the person has not seen yet (the bell's count). */
export async function unseenCount(): Promise<number> {
  const now = new Date().toISOString();
  const { count, error } = await db()
    .from("notifications")
    .select("id", { count: "exact", head: true })
    .is("seen_at", null)
    .is("done_at", null)
    .or(`snoozed_until.is.null,snoozed_until.lte.${now}`);
  if (error) throw new NotificationsError("The count could not be loaded.");
  return count ?? 0;
}

/** Unread notifications on remarks, by remark (the Inbox chat rows). */
export async function unreadByThread(): Promise<
  Map<string, NotificationRow[]>
> {
  const { data, error } = await db()
    .from("notifications")
    .select(NOTIFICATION_COLUMNS)
    .is("read_at", null)
    .not("thread_id", "is", null)
    .order("created_at", { ascending: false })
    .limit(1000);
  if (error) throw new NotificationsError("Unread counts could not be loaded.");
  const out = new Map<string, NotificationRow[]>();
  for (const row of (data ?? []) as NotificationRow[]) {
    if (!row.thread_id) continue;
    const list = out.get(row.thread_id);
    if (list) list.push(row);
    else out.set(row.thread_id, [row]);
  }
  return out;
}

/** The newest notification of these remarks, read or not (U: mark a conversation unread). */
export async function newestForThreads(
  threadIds: readonly string[],
): Promise<string | null> {
  if (threadIds.length === 0) return null;
  const { data, error } = await db()
    .from("notifications")
    .select("id")
    .in("thread_id", threadIds.slice(0, 100) as string[])
    .order("created_at", { ascending: false })
    .limit(1);
  if (error)
    throw new NotificationsError("That did not work. Nothing was changed.");
  return data?.[0]?.id ?? null;
}

/** Changes the read state of the person's own notifications (at most 500 at a time). */
export async function patchNotifications(
  ids: readonly string[],
  patch: ReadStatePatch,
): Promise<void> {
  if (ids.length === 0) return;
  const { error } = await db()
    .from("notifications")
    .update(patch)
    .in("id", ids.slice(0, 500) as string[]);
  if (error)
    throw new NotificationsError("That did not work. Nothing was changed.");
}

/** Mark all seen: every unseen notification of the person. */
export async function markAllSeen(): Promise<void> {
  const { error } = await db()
    .from("notifications")
    .update({ seen_at: new Date().toISOString() })
    .is("seen_at", null);
  if (error)
    throw new NotificationsError("That did not work. Nothing was changed.");
}

/** Mark all read (the Inbox header): every unread notification of the person. */
export async function markAllRead(): Promise<void> {
  const now = new Date().toISOString();
  const { error } = await db()
    .from("notifications")
    .update({ read_at: now })
    .is("read_at", null);
  if (error)
    throw new NotificationsError("That did not work. Nothing was changed.");
  const seen = await db()
    .from("notifications")
    .update({ seen_at: now })
    .is("seen_at", null);
  if (seen.error) throw new NotificationsError("That did not work. Try again.");
}

/** Names of people, for "Ravi T. and 2 others" lines (the people directory every signed-in person reads). */
export async function namesOf(
  ids: Iterable<string>,
): Promise<Map<string, string>> {
  const list = [...new Set(ids)].slice(0, 200);
  const out = new Map<string, string>();
  if (list.length === 0) return out;
  const { data } = await db()
    .from("people")
    .select("id, display_name, full_name")
    .in("id", list);
  for (const p of data ?? []) out.set(p.id, p.display_name || p.full_name);
  return out;
}

// ---------------------------------------------------------------------------
// Settings: preferences, quiet hours, devices (owner-only rows)
// ---------------------------------------------------------------------------

export interface QuietHours {
  quietStart: string | null;
  quietEnd: string | null;
  digestTime: string | null;
}

export async function loadQuietHours(personId: string): Promise<QuietHours> {
  const { data, error } = await db()
    .from("person_settings")
    .select("quiet_start, quiet_end, digest_time")
    .eq("person_id", personId)
    .maybeSingle();
  if (error)
    throw new NotificationsError("Your quiet hours could not be loaded.");
  return {
    quietStart: data?.quiet_start ?? null,
    quietEnd: data?.quiet_end ?? null,
    digestTime: data?.digest_time ?? null,
  };
}

export async function saveQuietHours(
  personId: string,
  value: { quietStart: string; quietEnd: string; digestTime: string },
): Promise<void> {
  const { error } = await db().from("person_settings").upsert(
    {
      person_id: personId,
      quiet_start: value.quietStart,
      quiet_end: value.quietEnd,
      digest_time: value.digestTime,
    },
    { onConflict: "person_id" },
  );
  if (error) throw new NotificationsError("Your quiet hours were not saved.");
}

export async function loadPreferences(
  personId: string,
): Promise<Map<string, PreferenceRow>> {
  const { data, error } = await db()
    .from("notification_preferences")
    .select("kind, push, email, whatsapp")
    .eq("person_id", personId);
  if (error)
    throw new NotificationsError(
      "Your notification settings could not be loaded.",
    );
  return new Map((data ?? []).map((r) => [r.kind, r as PreferenceRow]));
}

export async function savePreference(
  personId: string,
  row: PreferenceRow,
): Promise<void> {
  const { error } = await db().from("notification_preferences").upsert(
    {
      person_id: personId,
      kind: row.kind,
      in_app: true,
      push: row.push,
      email: row.email,
      whatsapp: row.whatsapp,
    },
    { onConflict: "person_id,kind" },
  );
  if (error) throw new NotificationsError("That setting was not saved.");
}

export interface DeviceRow {
  id: string;
  endpoint: string;
  user_agent: string | null;
  created_at: string;
  expired_at: string | null;
}

export async function loadDevices(): Promise<DeviceRow[]> {
  const { data, error } = await db()
    .from("push_subscriptions")
    .select("id, endpoint, user_agent, created_at, expired_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new NotificationsError("Your devices could not be loaded.");
  return (data ?? []) as DeviceRow[];
}

/** Whether the person has an active (not expired) row for this endpoint (RLS: own rows only). */
export async function activeDeviceFor(endpoint: string): Promise<boolean> {
  const { data, error } = await db()
    .from("push_subscriptions")
    .select("id")
    .eq("endpoint", endpoint)
    .is("expired_at", null)
    .limit(1);
  if (error) throw new NotificationsError("Your devices could not be loaded.");
  return (data ?? []).length > 0;
}

// ---------------------------------------------------------------------------
// Inbox: message search and the people of a conversation
// ---------------------------------------------------------------------------

/** Remarks whose messages contain the text (RLS: only remarks the person can read). */
export async function searchMessages(pattern: string): Promise<Set<string>> {
  const { data, error } = await db()
    .from("thread_messages")
    .select("thread_id")
    .eq("kind", "message")
    .is("removed_at", null)
    .ilike("body", pattern)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) throw new NotificationsError("Messages could not be searched.");
  return new Set((data ?? []).map((m) => m.thread_id));
}

export interface ConversationPerson {
  id: string;
  name: string;
  roles: string[];
}

/** The people in these remarks and their part (raiser, assignee, watcher, mentioned). */
export async function peopleOfThreads(
  threadIds: readonly string[],
): Promise<{ people: ConversationPerson[]; raisers: Map<string, string> }> {
  const raisers = new Map<string, string>();
  if (threadIds.length === 0) return { people: [], raisers };
  const { data, error } = await db()
    .from("thread_participants")
    .select("thread_id, person_id, role")
    .in("thread_id", threadIds.slice(0, 100) as string[]);
  if (error)
    throw new NotificationsError(
      "The people in this conversation could not be loaded.",
    );
  const roles = new Map<string, Set<string>>();
  for (const p of data ?? []) {
    const set = roles.get(p.person_id) ?? new Set<string>();
    set.add(p.role);
    roles.set(p.person_id, set);
    if (p.role === "raiser") raisers.set(p.thread_id, p.person_id);
  }
  const names = await namesOf(roles.keys());
  return {
    people: [...roles.entries()]
      .map(([id, set]) => ({
        id,
        name: names.get(id) ?? "Someone",
        roles: [...set],
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
    raisers,
  };
}
