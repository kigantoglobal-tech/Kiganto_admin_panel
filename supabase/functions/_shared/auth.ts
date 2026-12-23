// Shared caller check for edge functions that pg_cron calls through pg_net (P1-T12): the request must
// carry the shared secret in x-cron-secret, equal to the function secret CRON_SECRET. Everything else
// gets 401. Same rule as revoke-sessions (P1-T06): a secret shorter than 32 characters, or none, turns
// the route off (fail closed). Pure module: no Deno globals, no network.

export const CRON_SECRET_HEADER = "x-cron-secret";

/** Shortest shared secret accepted. A shorter or unset secret refuses every caller. */
export const MIN_SECRET_LENGTH = 32;

/** True when the request carries the configured cron secret. */
export async function isCronCaller(req: Request, cronSecret: string | undefined): Promise<boolean> {
  const given = req.headers.get(CRON_SECRET_HEADER);
  const expected = cronSecret ?? "";
  if (given === null || expected.length < MIN_SECRET_LENGTH) return false;
  return await sameSecret(given, expected);
}

/**
 * Compares two secrets in time that does not depend on where they differ: both are hashed with
 * SHA-256 first, so the comparison always walks 32 bytes.
 */
export async function sameSecret(given: string, expected: string): Promise<boolean> {
  const encoder = new TextEncoder();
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

/** The common start of a cron-only function: POST and the cron secret, or the error response. */
export async function refuseUnlessCron(
  req: Request,
  cronSecret: string | undefined,
): Promise<Response | null> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  if (!(await isCronCaller(req, cronSecret))) return json(401, { error: "unauthorized" });
  return null;
}
