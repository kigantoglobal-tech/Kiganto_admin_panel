// Shared caller check for edge functions that pg_cron calls through pg_net (P1-T12; signed in P1-T07,
// P1-T12 security L-1). private.call_edge_function (migration *_07_cron_signature.sql) sends
//   x-cron-signature: t=<unix seconds>,v1=<hex HMAC-SHA256(CRON_SECRET, "<t>.<function name>")>
// and never the secret itself: pg_net keeps request headers in a queue table that Supabase grants to
// PUBLIC until its worker sends them. A signature is good for one function and about a minute. A secret
// shorter than 32 characters, or none, turns the route off (fail closed). The old x-cron-secret header is
// no longer accepted here. Pure module: no Deno globals, no network.

export const CRON_SIGNATURE_HEADER = "x-cron-signature";
/** The P1-T12 header that carried the secret itself; refused by dispatch and digest since P1-T07. */
export const CRON_SECRET_HEADER = "x-cron-secret";

/** Shortest shared secret accepted. A shorter or unset secret refuses every caller. */
export const MIN_SECRET_LENGTH = 32;
/** Oldest signature accepted, in seconds (pg_net sends within about a second of the commit). */
export const MAX_SIGNATURE_AGE_S = 60;
/** How far ahead of this clock a signature's time may be (clock skew), in seconds. */
export const MAX_SIGNATURE_SKEW_S = 30;

const encoder = new TextEncoder();

function hex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The header value for function `name` at unix time `t` (the same as SQL private.cron_signature). */
export async function cronSignature(secret: string, t: number, name: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const mac = await crypto.subtle.sign("HMAC", key, encoder.encode(`${t}.${name}`));
  return `t=${t},v1=${hex(mac)}`;
}

/**
 * True when the request carries a fresh signature for this function made with the configured secret.
 * `nowS` is the current unix time in seconds (tests pass a fixed one).
 */
export async function isSignedCronCall(
  req: Request,
  cronSecret: string | undefined,
  name: string,
  nowS: number = Math.floor(Date.now() / 1000),
): Promise<boolean> {
  const given = req.headers.get(CRON_SIGNATURE_HEADER);
  const secret = cronSecret ?? "";
  if (given === null || secret.length < MIN_SECRET_LENGTH) return false;
  const m = /^t=([0-9]{1,12}),v1=([0-9a-f]{64})$/.exec(given.trim());
  if (m === null) return false;
  const t = Number(m[1]);
  if (!Number.isSafeInteger(t) || nowS - t > MAX_SIGNATURE_AGE_S || t - nowS > MAX_SIGNATURE_SKEW_S) return false;
  return await sameSecret(given.trim(), await cronSignature(secret, t, name));
}

/**
 * Compares two secrets in time that does not depend on where they differ: both are hashed with
 * SHA-256 first, so the comparison always walks 32 bytes.
 */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const [a, b] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(given)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected)),
  ]);
  const x = new Uint8Array(a);
  const y = new Uint8Array(b);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

export function json(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

/** The common start of a cron-only function: POST and a fresh signature for it, or the error response. */
export async function refuseUnlessCron(
  req: Request,
  cronSecret: string | undefined,
  name: string,
  nowS?: number,
): Promise<Response | null> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  if (!(await isSignedCronCall(req, cronSecret, name, nowS))) return json(401, { error: "unauthorized" });
  return null;
}
