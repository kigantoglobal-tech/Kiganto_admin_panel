// email-webhook (P5-BREVO, docs/08 Email): what Brevo tells us later about an email it had taken: it came back, or was
// never sent on. A public address, so every call proves itself with the token we gave Brevo (Authorization: Bearer ...).
//
// Four events count, all of them "this email did not arrive":
//   hard_bounce    bounced      the address does not exist, or its server refuses it for good
//   invalid_email  bad_address  not an address
//   blocked        blocked      Brevo does not send there any more (an earlier bounce, a complaint, or blocked by hand)
//   error          not_taken    Brevo could not send it
// The rest is dropped: opens and clicks are never read (privacy), and a soft bounce can still arrive.
// Which email it was stands in X-Mailin-custom, which brevo.ts sets to our own idempotency key. An event without one of
// ours (staging and production can share a Brevo account) does nothing.
//
// Answers 200 when all was handled. Brevo throws an event away after a 4xx or 5xx, but for 429, which it repeats after 10
// minutes, 1, 2 and 8 hours (developers.brevo.com/docs/retry-mechanism). So "try again" is a 429 here: when the database
// did not answer, and when the run that sent the email has not reported it yet. This function calls nobody, so it does
// not depend on LIVE_CALLS.
//
// Pure module: no Deno globals; index.ts wires Supabase.

import { json, MIN_SECRET_LENGTH, sameSecret } from "../_shared/auth.ts";
import { readBody } from "../_shared/http.ts";

export const MAX_BODY = 1024 * 1024;
/** Rows per database call. */
const BATCH = 500;

export type Outcome = "bounced" | "bad_address" | "blocked" | "not_taken";
export interface Failure {
  kind: "notification" | "digest" | "client-report";
  id: string;
  outcome: Outcome;
  /** For a client report, to see that it is about the address the report went to. Never logged. */
  email: string;
}

export interface Deps {
  secret: string | undefined;
  /** Answers how many of them are emails whose sending has not been recorded yet. */
  failures(rows: Failure[]): Promise<number>;
  log(line: string): void;
}

const OUTCOMES: Record<string, Outcome> = {
  hard_bounce: "bounced",
  invalid_email: "bad_address",
  blocked: "blocked",
  error: "not_taken",
};
const OURS =
  /^(?:(notification|digest)-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})-email|(client-report)-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}))$/;

/** What of a payload is ours to act on: one event, or a list of them (a webhook made with "batched"). */
export function readEvents(payload: unknown): Failure[] {
  const out: Failure[] = [];
  for (const entry of Array.isArray(payload) ? payload : [payload]) {
    if (typeof entry !== "object" || entry === null) continue;
    const e = entry as Record<string, unknown>;
    const outcome = typeof e.event === "string" && Object.hasOwn(OUTCOMES, e.event) ? OUTCOMES[e.event] : null;
    const ref = typeof e["X-Mailin-custom"] === "string" ? OURS.exec(e["X-Mailin-custom"].trim()) : null;
    if (!outcome || !ref) continue;
    out.push({
      kind: (ref[1] ?? ref[3]) as Failure["kind"],
      id: ref[2] ?? ref[4],
      outcome,
      email: typeof e.email === "string" ? e.email.slice(0, 320) : "",
    });
  }
  return out;
}

const tryAgain = () => json(429, { error: "try_again" }, { "Retry-After": "600" });

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  const secret = deps.secret ?? "";
  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer /i, "");
  if (secret.length < MIN_SECRET_LENGTH || !(await sameSecret(given, secret))) return json(401, { error: "unauthorized" });
  const body = await readBody(req, MAX_BODY);
  if (body === null) return json(413, { error: "too_large" });
  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return json(400, { error: "bad_json" });
  }
  const rows = readEvents(payload);
  if (rows.length === 0) return json(200, { ok: true });
  try {
    let open = 0;
    for (let i = 0; i < rows.length; i += BATCH) open += await deps.failures(rows.slice(i, i + BATCH));
    deps.log(`[email-webhook] not_delivered=${rows.length} not_recorded_yet=${open}`);
    return open > 0 ? tryAgain() : json(200, { ok: true });
  } catch {
    deps.log("[email-webhook] failed (database)");
    return tryAgain();
  }
}
