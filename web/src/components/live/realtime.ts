"use client";

import { ensureRealtimeAuth } from "@/components/threads/realtime";
import { createClient } from "@/lib/supabase/browser";
import type { Hints } from "./engine";
import type { LivePage } from "./pages";

/**
 * The private channel `live:<page>` (migration 52_live): an empty "changed"
 * when something on pages of this kind changed. The database lets only roles
 * that have the page receive on it, and nobody send. Nothing in a message is
 * read: the page asks the database again, and RLS decides what it shows.
 */

/** One leaves before the next joins: the client gives back a channel of the same name that is still closing. */
let leaving: Promise<unknown> = Promise.resolve();

export function listenToPage(page: LivePage, on: Hints): () => void {
  let stopped = false;
  let leave = () => {};
  void (async () => {
    await leaving;
    if (stopped) return;
    if (!(await ensureRealtimeAuth())) {
      if (!stopped) on.lost();
      return;
    }
    if (stopped) return;
    const supabase = createClient();
    const channel = supabase.channel(`live:${page}`, {
      config: { private: true, broadcast: { self: false } },
    });
    leave = () => {
      leaving = supabase.removeChannel(channel).catch(() => {});
    };
    channel
      .on("broadcast", { event: "changed" }, () => {
        if (!stopped) on.hint();
      })
      .subscribe((status) => {
        if (stopped) return;
        // After an error the client joins again by itself, and says so here.
        if (status === "SUBSCRIBED") on.joined();
        else on.lost();
      });
  })();
  return () => {
    stopped = true;
    leave();
  };
}
