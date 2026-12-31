import { useSyncExternalStore } from "react";

/**
 * Whether this browser has a connection and a session, for the banner of the
 * app shell (docs/09 §3) and for the words of a save without an answer.
 *
 * Next.js has an experimental `useOffline` that also sends a failed Server
 * Action again by itself. It is not used: it takes every failed request for
 * one that never arrived, so a lost answer would save a record twice.
 */
export type Connection = "ok" | "offline" | "signed-out";

/** Any address that needs a session will do; this one does nothing else (app/api/session). */
const SESSION_CHECK = "/api/session";
const PATIENCE_MS = 5000;

let signedOut = false;
const listeners = new Set<() => void>();

function setSignedOut(next: boolean) {
  if (next === signedOut) return;
  signedOut = next;
  for (const listener of listeners) listener();
}

/** Asks whether the session still counts. The proxy sends a signed-out request to /login. */
export async function checkSession(): Promise<
  "signed-in" | "signed-out" | "unknown"
> {
  if (!navigator.onLine) return "unknown";
  try {
    const answer = await fetch(SESSION_CHECK, {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(PATIENCE_MS),
    });
    if (answer.type !== "opaqueredirect" && !answer.ok) return "unknown";
    const out = answer.type === "opaqueredirect";
    setSignedOut(out);
    return out ? "signed-out" : "signed-in";
  } catch {
    return "unknown";
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("online", listener);
  window.addEventListener("offline", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("online", listener);
    window.removeEventListener("offline", listener);
  };
}

/** What is known now, without asking. */
export const connectionNow = (): Connection =>
  !navigator.onLine ? "offline" : signedOut ? "signed-out" : "ok";

export function useConnection(): Connection {
  return useSyncExternalStore(subscribe, connectionNow, () => "ok");
}
