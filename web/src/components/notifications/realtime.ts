"use client";

import type { RealtimeChannel } from "@supabase/supabase-js";
import { ensureRealtimeAuth } from "@/components/threads/realtime";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/browser";

/**
 * The person's own private channel, `person:<people.id>` (11b_realtime_person).
 *
 * - **Private, and the token first.** The channel is joined with
 *   `private: true` only after `realtime.setAuth(token)` has run (the threads
 *   module's ensureRealtimeAuth), so it never joins with the anon key. The
 *   database lets only that person receive on it and nobody send on it.
 * - **Hints, not content.** A message only says "read again" ("notifications",
 *   "remarks" or "chats"); the listener reads through the REST API, where RLS decides.
 *   Nothing in the payload is shown or trusted.
 * - **Sign-out.** The threads layer's teardownRealtime() removes every channel;
 *   a later listener notices the channel is gone and joins a new one.
 */

export type PersonHint = "notifications" | "remarks" | "chats";

interface Entry {
  personId: string;
  channel: RealtimeChannel;
  listeners: Set<(hint: PersonHint) => void>;
}

let entry: Entry | null = null;

function client() {
  return createClient();
}

/** Reads a hint's `what`, and nothing else; anything unexpected is a plain "read everything again". */
export function hintOf(payload: unknown): PersonHint {
  const what =
    payload && typeof payload === "object"
      ? (payload as { payload?: { what?: unknown } }).payload?.what
      : undefined;
  return what === "remarks" || what === "chats" ? what : "notifications";
}

function alive(e: Entry): boolean {
  try {
    return client().getChannels().includes(e.channel);
  } catch {
    return false;
  }
}

/** Listens on person:<id>. Returns the function that stops listening. */
export function listenToPerson(
  personId: string,
  listener: (hint: PersonHint) => void,
): () => void {
  if (!isUuid(personId)) return () => {};
  const id = personId.toLowerCase();
  if (entry && (entry.personId !== id || !alive(entry))) {
    const old = entry;
    entry = null;
    void client()
      .removeChannel(old.channel)
      .catch(() => {});
  }
  if (!entry) {
    const channel = client().channel(`person:${id}`, {
      config: { private: true, broadcast: { self: false } },
    });
    const created: Entry = { personId: id, channel, listeners: new Set() };
    channel.on("broadcast", { event: "changed" }, (message: unknown) => {
      const hint = hintOf(message);
      created.listeners.forEach((l) => l(hint));
    });
    entry = created;
    void ensureRealtimeAuth().then((ok) => {
      // Stopped meanwhile, or signed out: never join with the anon key.
      if (!ok || entry !== created) return;
      channel.subscribe();
    });
  }
  const current = entry;
  current.listeners.add(listener);
  return () => {
    current.listeners.delete(listener);
    if (current.listeners.size === 0 && entry === current) {
      entry = null;
      void client()
        .removeChannel(current.channel)
        .catch(() => {});
    }
  };
}
