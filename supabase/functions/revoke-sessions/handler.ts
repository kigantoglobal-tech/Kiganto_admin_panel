// revoke-sessions (P1-T06, docs/02 F1 and F24): ends every session of people who have exited.
//
// The exit itself already ends sessions in the database (trigger kiganto_end_sessions_on_exit, in
// supabase/migrations/*_13_auth_hook.sql), and the scheduled sweep runs in SQL: P1-T12's cron calls
// public.revoke_exited_sessions() directly (LOG.md P1-T06 decision 5). This function is the same sweep
// on demand, for:
//   * a signed-in person whose people.role may end sessions (HR, Founder, Business Head), with their
//     own JWT. The role is read from the database (public.my_role(), G-04), never from the token;
//   * a server caller with a signed timestamp in x-cron-signature for "revoke-sessions" (the scheme of
//     _shared/auth.ts: HMAC-SHA256 of "<t>.revoke-sessions" with the function secret CRON_SECRET, good
//     for about a minute). Off unless CRON_SECRET is set (32 characters or more). pg_cron does not call
//     this function. The secret itself, in the old x-cron-secret header, is refused (P1-T07 round 2,
//     security L-3): CRON_SECRET is a live project secret since P1-T12, shared with dispatch and digest.
// Everything else gets 401 (no or bad credentials) or 403 (signed in, wrong role).
//
// It never takes a person or user id from the caller: it only ever ends the sessions of people whose
// employment_status is already exited (public.revoke_exited_sessions()), so no caller can use it to
// sign out someone who is still employed. Running it twice changes nothing the second time.
//
// Pure module: no Deno globals and no network, so handler.test.ts drives it with fakes (mock mode).
// index.ts wires the real Supabase clients.

import { CRON_SECRET_HEADER, CRON_SIGNATURE_HEADER, isSignedCronCall, MIN_SECRET_LENGTH } from "../_shared/auth.ts";

export { CRON_SECRET_HEADER, CRON_SIGNATURE_HEADER, MIN_SECRET_LENGTH };

/** The function name signed in x-cron-signature. */
export const FUNCTION_NAME = "revoke-sessions";

/** people.role values that may end sessions on demand (docs/04: exits are HR's, with top cover). */
export const ROLES_THAT_MAY_REVOKE: readonly string[] = [
  "hr",
  "founder",
  "business_head",
];

export type RevokedRow = { person_id: string; sessions_ended: number };

export interface Deps {
  /** The shared secret for the cron route (function secret CRON_SECRET), if set. */
  cronSecret: string | undefined;
  /**
   * people.role of the caller behind this Authorization header, or null when the token is not a
   * valid session or the person is not linked or has exited. Throws only when the check itself
   * could not run (network, database down).
   */
  roleOf(authorization: string): Promise<string | null>;
  /** Runs public.revoke_exited_sessions() with the service role. */
  revokeExited(): Promise<RevokedRow[]>;
  /** One line, no tokens, no emails, no request bodies. */
  log(line: string): void;
  /** The current unix time in seconds (tests pass a fixed one). */
  nowS?: () => number;
}

type Caller =
  | { kind: "cron" }
  | { kind: "person" }
  | { kind: "unauthenticated" }
  | { kind: "forbidden" }
  | { kind: "check_failed" };

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") {
    return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  }

  const caller = await identify(req, deps);
  switch (caller.kind) {
    case "unauthenticated":
      return json(401, { error: "unauthorized" });
    case "forbidden":
      return json(403, { error: "forbidden" });
    case "check_failed":
      deps.log("[revoke-sessions] caller check failed");
      return json(503, { error: "try_again" });
  }

  let rows: RevokedRow[];
  try {
    rows = await deps.revokeExited();
  } catch {
    deps.log(`[revoke-sessions] ${caller.kind}: sweep failed`);
    return json(500, { error: "revoke_failed" });
  }
  const sessionsEnded = rows.reduce(
    (total, row) =>
      total + (Number.isFinite(row.sessions_ended) ? row.sessions_ended : 0),
    0,
  );
  deps.log(
    `[revoke-sessions] ${caller.kind}: ${rows.length} people, ${sessionsEnded} sessions ended`,
  );
  return json(200, { ok: true, people: rows.length, sessions_ended: sessionsEnded });
}

async function identify(req: Request, deps: Deps): Promise<Caller> {
  // The raw secret is never accepted any more, and a request offering it is refused outright.
  if (req.headers.get(CRON_SECRET_HEADER) !== null) return { kind: "unauthenticated" };
  if (req.headers.get(CRON_SIGNATURE_HEADER) !== null) {
    // A request that offers a cron signature is judged on it alone.
    return (await isSignedCronCall(req, deps.cronSecret, FUNCTION_NAME, deps.nowS?.()))
      ? { kind: "cron" }
      : { kind: "unauthenticated" };
  }

  const authorization = req.headers.get("authorization") ?? "";
  const match = /^Bearer\s+(\S+)$/i.exec(authorization.trim());
  if (!match) return { kind: "unauthenticated" };

  let role: string | null;
  try {
    role = await deps.roleOf(`Bearer ${match[1]}`);
  } catch {
    return { kind: "check_failed" };
  }
  if (role === null) return { kind: "unauthenticated" };
  return ROLES_THAT_MAY_REVOKE.includes(role)
    ? { kind: "person" }
    : { kind: "forbidden" };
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

/**
 * Runs `attempt` with a per-try timeout, up to `tries` times, waiting `baseMs`, then 2x, then 4x
 * between tries (backend-engineer rule: 15 s timeout, 3 retries with backoff). Safe here because
 * every call it wraps is idempotent.
 */
export async function withRetry<T>(
  attempt: (signal: AbortSignal) => Promise<T>,
  options: {
    tries?: number;
    timeoutMs?: number;
    baseMs?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
): Promise<T> {
  const tries = options.tries ?? 3;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const baseMs = options.baseMs ?? 500;
  const sleep =
    options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastError: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await attempt(AbortSignal.timeout(timeoutMs));
    } catch (error) {
      lastError = error;
      if (i < tries - 1) await sleep(baseMs * 2 ** i);
    }
  }
  throw lastError;
}

function json(
  status: number,
  body: Record<string, unknown>,
  headers: Record<string, string> = {},
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
      ...headers,
    },
  });
}
