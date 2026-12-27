"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/browser";

/**
 * Supabase Realtime for open chats (docs/03 §2 Live, P1-T09 report A.6).
 *
 * - **Private channels only.** One channel per remark, `thread:<uuid>`, the
 *   only topic the database opens (can_use_realtime_topic): Postgres Changes
 *   for its messages, reactions and status (RLS applies to each change) and Presence for
 *   who is typing. No public channel is ever joined.
 * - **The token first.** `realtime.setAuth(token)` is awaited before the first
 *   subscribe, because a channel joined before it goes out with the anon key
 *   and its Postgres Changes subscription receives nothing (P1-T09 apply).
 * - **Payloads are not content.** A change only tells the chat to read again
 *   through the REST API (RLS); presence only says that a person id is typing,
 *   and the chat shows it only for people it already read from the database,
 *   with the name it read (P1-T09 security I-1).
 * - **Sign-out.** teardownRealtime() removes every channel and closes the
 *   socket (P1-T06r security I-2); the provider calls it on sign-out and when
 *   the signed-in shell unmounts.
 *
 * The client deduplicates channels by topic, so a remark shown in the centred
 * window and in the dock shares one channel: listeners are counted here and
 * the channel is removed with the last one.
 */

export interface ThreadListener {
  /** Something changed on the remark: read it again. */
  onChange: () => void;
  /** Person ids typing on it now (unverified: the chat filters them). */
  onTyping?: (personIds: string[]) => void;
}

interface Entry {
  channel: RealtimeChannel;
  listeners: Set<ThreadListener>;
  typing: boolean;
}

const entries = new Map<string, Entry>();
let authed: Promise<boolean> | null = null;
let meId: string | null = null;

function client() {
  return createClient();
}

/** The person whose chats these are (presence key). Set by the provider. */
export function setRealtimePerson(personId: string | null) {
  meId = personId;
}

/** Sets the user's token on the socket before any join; true when there is one. */
export function ensureRealtimeAuth(): Promise<boolean> {
  if (!authed) {
    authed = (async () => {
      const supabase = client();
      const { data } = await supabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) return false;
      await supabase.realtime.setAuth(token);
      return true;
    })().catch(() => false);
    // Let a failed attempt be retried by the next subscriber.
    void authed.then((ok) => {
      if (!ok) authed = null;
    });
  }
  return authed;
}

function typingIds(channel: RealtimeChannel): string[] {
  const state = channel.presenceState<{
    person_id?: unknown;
    typing?: unknown;
  }>();
  const ids = new Set<string>();
  for (const metas of Object.values(state)) {
    for (const meta of metas) {
      if (
        meta.typing === true &&
        isUuid(meta.person_id) &&
        meta.person_id !== meId
      ) {
        ids.add(meta.person_id.toLowerCase());
      }
    }
  }
  return [...ids];
}

/** Listens to one remark. Returns the function that stops listening. */
export function listenToThread(
  threadId: string,
  listener: ThreadListener,
): () => void {
  if (!isUuid(threadId)) return () => {};
  const topic = `thread:${threadId.toLowerCase()}`;
  let entry = entries.get(topic);
  if (!entry) {
    const supabase = client();
    const channel = supabase.channel(topic, {
      config: { private: true, presence: { key: meId ?? "" } },
    });
    const created: Entry = { channel, listeners: new Set(), typing: false };
    const changed = () => created.listeners.forEach((l) => l.onChange());
    channel
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "thread_messages",
          filter: `thread_id=eq.${threadId}`,
        },
        changed,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "thread_messages",
          filter: `thread_id=eq.${threadId}`,
        },
        changed,
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "threads",
          filter: `id=eq.${threadId}`,
        },
        changed,
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "message_reactions",
          filter: `thread_id=eq.${threadId}`,
        },
        changed,
      )
      .on("presence", { event: "sync" }, () => {
        const ids = typingIds(channel);
        created.listeners.forEach((l) => l.onTyping?.(ids));
      });
    entries.set(topic, created);
    entry = created;
    void ensureRealtimeAuth().then((ok) => {
      // Stopped meanwhile, or signed out: never join with the anon key.
      if (!ok || entries.get(topic) !== created) return;
      channel.subscribe();
    });
  }
  entry.listeners.add(listener);
  const current = entry;
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size === 0 && entries.get(topic) === current) {
      entries.delete(topic);
      void client().removeChannel(current.channel);
    }
  };
}

/** Tells the others on a remark that the person is typing, or stopped. */
export function setTyping(threadId: string, typing: boolean) {
  const entry = entries.get(`thread:${threadId.toLowerCase()}`);
  if (!entry || entry.typing === typing || !meId) return;
  entry.typing = typing;
  void entry.channel.track({ person_id: meId, typing }).catch(() => {});
}

/** Sign-out: every channel removed and the socket closed (P1-T06r security I-2). */
export async function teardownRealtime() {
  entries.clear();
  authed = null;
  const supabase = client();
  try {
    await supabase.removeAllChannels();
  } finally {
    await supabase.realtime.disconnect();
  }
}
