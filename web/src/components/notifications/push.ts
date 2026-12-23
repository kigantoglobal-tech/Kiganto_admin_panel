"use client";

import { activeDeviceFor } from "./data";
import { base64UrlToBytes, isVapidPublicKey } from "./model";
import { pushEndpointAllowed } from "./push-endpoint";

/**
 * Web push in the browser (docs/08 Web Push). The VAPID public key is a
 * public value from NEXT_PUBLIC_VAPID_PUBLIC_KEY; the private key lives only
 * with the dispatch edge function (G-05). The subscription goes to
 * /api/push/subscribe, which stores it as the signed-in person (RLS).
 *
 * A browser subscription belongs to one person (security review M1). This
 * browser remembers whose it is (OWNER_KEY). When someone else, or nobody,
 * is signed in, the subscription is dropped (reconcilePush), so the next
 * person on a shared device never sees the last one's pushes. At sign-out,
 * on every path, the person's row is marked expired first (releaseBrowserPush).
 *
 * "On" means the server has an active row for this browser's endpoint for the
 * signed-in person, not just that the browser holds a subscription (QA D1).
 */

export const PUSH_ENDPOINT = "/api/push/subscribe";
export const SERVICE_WORKER_URL = "/sw.js";
const OWNER_KEY = "kiganto.push.owner";
const SIGN_OUT_WAIT_MS = 1500;

export function vapidPublicKey(): string | null {
  const key = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  return isVapidPublicKey(key) ? key : null;
}

export function pushSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    window.isSecureContext &&
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window
  );
}

export type PushState = "unsupported" | "not_set_up" | "denied" | "off" | "on";
/** Why turning push on did not work. Nothing is stored and the browser keeps no subscription. */
export type PushFailure =
  "taken" | "signed_out" | "try_again" | "unsupported_service" | "failed";

export const PUSH_FAILURE_TEXT: Record<PushFailure, string> = {
  taken: "This browser's push address is in use by another account. Try again.",
  signed_out: "Your session has ended. Sign in again, then turn on push.",
  try_again:
    "Kiganto OS could not save this device just now. Try again in a moment.",
  unsupported_service:
    "This browser uses a push service Kiganto OS does not support.",
  failed: "That did not work. Try again.",
};

export function isPushFailure(value: string): value is PushFailure {
  return value in PUSH_FAILURE_TEXT;
}

// ---- whose subscription this is ---------------------------------------------

interface Owner {
  person: string;
  endpoint: string;
}

function readOwner(): Owner | null {
  try {
    const raw = window.localStorage.getItem(OWNER_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<Owner>;
    return typeof value.person === "string" &&
      typeof value.endpoint === "string"
      ? { person: value.person, endpoint: value.endpoint }
      : null;
  } catch {
    return null;
  }
}

function writeOwner(owner: Owner): void {
  try {
    window.localStorage.setItem(OWNER_KEY, JSON.stringify(owner));
  } catch {
    // Private mode: the next load checks with the server instead.
  }
}

function clearOwner(): void {
  try {
    window.localStorage.removeItem(OWNER_KEY);
  } catch {
    // Nothing kept.
  }
}

/** Whether this browser remembers a push subscription (a cheap, synchronous check). */
export function hasKnownSubscription(): boolean {
  return typeof window !== "undefined" && readOwner() !== null;
}

// ---- the browser's subscription ---------------------------------------------

async function registration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushSupported()) return null;
  try {
    return (
      (await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL)) ??
      null
    );
  } catch {
    return null;
  }
}

/** This browser's subscription, if it has one. */
export async function currentSubscription(): Promise<PushSubscription | null> {
  const reg = await registration();
  if (!reg) return null;
  try {
    return await reg.pushManager.getSubscription();
  } catch {
    return null;
  }
}

/** Stops this browser's subscription at the push service and forgets its owner. */
async function dropBrowser(subscription: PushSubscription): Promise<void> {
  try {
    await subscription.unsubscribe();
  } catch {
    // The push service answers 404 or 410 to dispatch later, which expires the row.
  }
  clearOwner();
}

interface Answer {
  ok: boolean;
  status: number;
}

async function post(body: unknown, keepalive = false): Promise<Answer> {
  try {
    const response = await fetch(PUSH_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      // Signed out, the proxy answers with a redirect to /login: that is a failure, not a page.
      redirect: "manual",
      keepalive,
      body: JSON.stringify(body),
    });
    if (response.type === "opaqueredirect") return { ok: false, status: 401 };
    return { ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  }
}

function failureOf(status: number): PushFailure {
  if (status === 409) return "taken";
  if (status === 401) return "signed_out";
  if (status === 503) return "try_again";
  return "failed";
}

/**
 * This device's push state for the signed-in person. "on" only when the
 * server lists this browser's endpoint as an active row of theirs; `devices`
 * (their rows, from Settings) saves a second read. Throws when the server
 * cannot be asked.
 */
export async function pushState(
  devices?: readonly { endpoint: string; expired_at: string | null }[],
): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (!vapidPublicKey()) return "not_set_up";
  if (Notification.permission === "denied") return "denied";
  const subscription = await currentSubscription();
  if (!subscription) return "off";
  const stored = devices
    ? devices.some((d) => d.endpoint === subscription.endpoint && !d.expired_at)
    : await activeDeviceFor(subscription.endpoint);
  return stored ? "on" : "off";
}

/**
 * Asks for permission, subscribes this browser and stores the subscription
 * as `personId`. A subscription this browser holds for someone else is never
 * reused. When the store fails, the browser subscription is undone, so the
 * state stays "off" and Turn on can be tried again (QA D1). A 409 (the
 * endpoint is stored for another person) means: unsubscribe, subscribe again
 * (a new endpoint), store that.
 */
export async function turnOnPush(
  personId: string,
): Promise<PushState | PushFailure> {
  const key = vapidPublicKey();
  if (!pushSupported()) return "unsupported";
  if (!key) return "not_set_up";
  const permission = await Notification.requestPermission();
  if (permission !== "granted")
    return permission === "denied" ? "denied" : "off";
  try {
    const reg =
      (await navigator.serviceWorker.getRegistration(SERVICE_WORKER_URL)) ??
      (await navigator.serviceWorker.register(SERVICE_WORKER_URL, {
        scope: "/",
      }));
    await navigator.serviceWorker.ready;
    let subscription = await reg.pushManager.getSubscription();
    const owner = readOwner();
    if (subscription && owner && owner.person !== personId) {
      await dropBrowser(subscription);
      subscription = null;
    }
    for (let attempt = 0; attempt < 2; attempt += 1) {
      subscription ??= await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(key),
      });
      const json = subscription.toJSON();
      if (!pushEndpointAllowed(json.endpoint)) {
        await dropBrowser(subscription);
        return "unsupported_service";
      }
      const answer = await post({
        action: "subscribe",
        endpoint: json.endpoint,
        keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
      });
      if (answer.ok) {
        writeOwner({ person: personId, endpoint: json.endpoint });
        return "on";
      }
      // Nothing is stored, so this browser keeps no subscription either.
      await dropBrowser(subscription);
      subscription = null;
      if (answer.status !== 409) return failureOf(answer.status);
    }
    return "taken";
  } catch {
    // Turn on is offered only while the state is "off": whatever is left is not stored.
    const left = await currentSubscription();
    if (left) await dropBrowser(left);
    return "failed";
  }
}

/**
 * Turns push off on this device: the person's row is marked expired (never
 * deleted, G-02) and the browser subscription is stopped. Returns false when
 * the row could not be marked; the browser is off either way.
 */
export async function turnOffPush(): Promise<boolean> {
  const subscription = await currentSubscription();
  if (!subscription) {
    clearOwner();
    return true;
  }
  const answer = await post({
    action: "unsubscribe",
    endpoint: subscription.endpoint,
  });
  await dropBrowser(subscription);
  return answer.ok;
}

/**
 * On every load of the signed-in app (personId) and of the sign-in page
 * (null): a subscription this browser holds for someone else, or while
 * nobody is signed in, is dropped (M1). One from before the owner was kept
 * is adopted only when the server lists it as the person's own active row.
 */
export async function reconcilePush(personId: string | null): Promise<void> {
  if (!pushSupported()) return;
  const subscription = await currentSubscription();
  if (!subscription) {
    clearOwner();
    return;
  }
  const owner = readOwner();
  if (personId && owner?.person === personId) return;
  if (personId && !owner) {
    try {
      if (await activeDeviceFor(subscription.endpoint)) {
        writeOwner({ person: personId, endpoint: subscription.endpoint });
        return;
      }
    } catch {
      // The server cannot be asked now: decide on the next load.
      return;
    }
  }
  // Someone else's, or nobody is signed in. The row is the other person's, so
  // this session cannot mark it (owner-only RLS); stopping the subscription
  // makes the push service answer 404 or 410 to dispatch, which expires it.
  await dropBrowser(subscription);
}

/**
 * Sign-out, on every path (the shell's menus, /no-access): the person's row is
 * marked expired while the session still exists, then the browser
 * subscription is stopped. Best effort, never longer than SIGN_OUT_WAIT_MS.
 */
export async function releaseBrowserPush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) {
    clearOwner();
    return;
  }
  await Promise.race([
    post({ action: "unsubscribe", endpoint: subscription.endpoint }, true),
    new Promise((resolve) => setTimeout(resolve, SIGN_OUT_WAIT_MS)),
  ]);
  await dropBrowser(subscription);
}
