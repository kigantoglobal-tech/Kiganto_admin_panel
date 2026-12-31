"use client";

import { useMemo, useSyncExternalStore } from "react";
import type { NewMessage } from "./ChatComposer";

/**
 * Messages that are on their way or did not arrive. They are kept beside the
 * chat and not in it, so one that fails is still there, with Retry, after
 * another chat was opened. In memory only, each person's own, and gone with
 * the sign-out.
 */
export interface Unsent extends NewMessage {
  id: string;
  replyTo: string | null;
  failed: boolean;
}

const NONE: readonly Unsent[] = [];
const kept = new Map<string, readonly Unsent[]>();
const listeners = new Set<() => void>();
const keyOf = (personId: string, chatId: string) => `${personId}|${chatId}`;

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function changeUnsent(
  personId: string,
  chatId: string,
  change: (list: readonly Unsent[]) => readonly Unsent[],
): void {
  const key = keyOf(personId, chatId);
  const next = change(kept.get(key) ?? NONE);
  if (next.length > 0) kept.set(key, next);
  else kept.delete(key);
  listeners.forEach((l) => l());
}

export function clearUnsent(): void {
  kept.clear();
  listeners.forEach((l) => l());
}

export function useUnsent(personId: string, chatId: string): readonly Unsent[] {
  return useSyncExternalStore(
    subscribe,
    () => kept.get(keyOf(personId, chatId)) ?? NONE,
    () => NONE,
  );
}

/** The chats with a message that did not arrive: the list says so. */
export function useUnsentChats(personId: string): ReadonlySet<string> {
  const ids = useSyncExternalStore(
    subscribe,
    () =>
      [...kept]
        .filter(
          ([key, list]) =>
            key.startsWith(`${personId}|`) && list.some((m) => m.failed),
        )
        .map(([key]) => key.slice(personId.length + 1))
        .join(","),
    () => "",
  );
  return useMemo(() => new Set(ids ? ids.split(",") : []), [ids]);
}
