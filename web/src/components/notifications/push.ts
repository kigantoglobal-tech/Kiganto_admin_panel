"use client";

import { base64UrlToBytes, isVapidPublicKey } from "./model";

/**
 * Web push in the browser (docs/08 Web Push). The VAPID public key is a
 * public value from NEXT_PUBLIC_VAPID_PUBLIC_KEY; the private key lives only
 * with the dispatch edge function (G-05). The subscription goes to
 * /api/push/subscribe, which stores it as the signed-in person (RLS).
 */

export const PUSH_ENDPOINT = "/api/push/subscribe";
export const SERVICE_WORKER_URL = "/sw.js";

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

export async function pushState(): Promise<PushState> {
  if (!pushSupported()) return "unsupported";
  if (!vapidPublicKey()) return "not_set_up";
  if (Notification.permission === "denied") return "denied";
  return (await currentSubscription()) ? "on" : "off";
}

async function post(body: unknown): Promise<boolean> {
  try {
    const response = await fetch(PUSH_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      // Signed out, the proxy answers with a redirect to /login: that is a failure, not a page.
      redirect: "manual",
      body: JSON.stringify(body),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/** Asks for permission, subscribes this browser and stores the subscription. */
export async function turnOnPush(): Promise<PushState | "failed"> {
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
    const subscription =
      (await reg.pushManager.getSubscription()) ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: base64UrlToBytes(key),
      }));
    const json = subscription.toJSON();
    const ok = await post({
      action: "subscribe",
      endpoint: json.endpoint,
      keys: { p256dh: json.keys?.p256dh, auth: json.keys?.auth },
    });
    return ok ? "on" : "failed";
  } catch {
    return "failed";
  }
}

/** Unsubscribes this browser and marks its row expired (rows are never deleted, G-02). */
export async function turnOffPush(): Promise<boolean> {
  const subscription = await currentSubscription();
  if (!subscription) return true;
  const endpoint = subscription.endpoint;
  try {
    await subscription.unsubscribe();
  } catch {
    // The row is still marked expired below.
  }
  return post({ action: "unsubscribe", endpoint });
}

/** Sign-out: this browser stops receiving this person's pushes. */
export async function forgetBrowserPush(): Promise<void> {
  const subscription = await currentSubscription();
  if (!subscription) return;
  try {
    // keepalive lets the request finish while the sign-out navigates away.
    void fetch(PUSH_ENDPOINT, {
      method: "POST",
      headers: { "content-type": "application/json" },
      credentials: "same-origin",
      keepalive: true,
      body: JSON.stringify({
        action: "unsubscribe",
        endpoint: subscription.endpoint,
      }),
    }).catch(() => {});
    await subscription.unsubscribe();
  } catch {
    // Nothing else to do: dispatch marks the row expired on the push service's 404 or 410.
  }
}
