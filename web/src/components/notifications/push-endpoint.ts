/**
 * Which push endpoints Kiganto OS stores and calls (security review M2).
 *
 * One list, three copies: spec/spec.py PUSH_HOSTS (the database CHECK
 * push_subscriptions_endpoint_allowed, generated into spec/push_endpoint.sql
 * and spec/push_hosts.json), dispatch (supabase/functions/_shared/webpush.ts
 * PUSH_HOSTS) and this file. push-endpoint.test.ts fails when they differ.
 *
 * The rule is the database's: https, at most 1000 characters, a PUSH_HOSTS
 * host or a subdomain of one, port 443 or none, then a path with no space,
 * control character or backslash. No user name or password.
 *
 * Used by /api/push/subscribe (server) and by push.ts before a subscription
 * is sent (browser), so a browser on an unknown push service is told so.
 */

export const PUSH_HOSTS: readonly string[] = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "push.services.mozilla.com",
  "push.apple.com",
  "notify.windows.com",
];

export const PUSH_ENDPOINT_MAX = 1000;

// Mirrors the database pattern: scheme, host labels, optional :443, then "/".
const BAD_CHARS = /[\s\u0000-\u001f\u007f\\]/;
const SHAPE = /^https:\/\/([a-z0-9-]+\.)*[a-z0-9-]+(:443)?\//i;

export function pushEndpointAllowed(value: unknown): value is string {
  if (typeof value !== "string") return false;
  if (value.length === 0 || value.length > PUSH_ENDPOINT_MAX) return false;
  if (BAD_CHARS.test(value) || !SHAPE.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || url.username || url.password) return false;
  if (url.port && url.port !== "443") return false;
  const host = url.hostname.toLowerCase();
  return PUSH_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
}
