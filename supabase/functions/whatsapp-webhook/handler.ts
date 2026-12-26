// whatsapp-webhook (P3-T09, docs/08): what WhatsApp tells us. A public address, so every call proves itself:
//   GET   the handshake Meta makes once: the verify token has to be ours, and its challenge is given back.
//   POST  x-hub-signature-256 is the HMAC-SHA256 of the raw body with the app secret. It is checked over the bytes as
//         they came, before anything is parsed. Without a secret that is long enough every call is refused.
//
// Two things are read, and each goes to one narrow function (service_role only):
//   statuses  delivered, read or failed, of a message we sent: public.whatsapp_delivery_updates
//   messages  a STOP: public.whatsapp_stop turns WhatsApp off for every contact with that number. A number nobody
//             has is ignored. Any other message is dropped: its text is not stored, logged or shown to anyone.
// Answers 200 when all was handled, also when nothing was ours; 500 when the database did not answer, so that Meta
// sends it again (both functions may run twice). This function calls nobody, so it does not depend on LIVE_CALLS.
//
// Pure module: no Deno globals; index.ts wires Supabase.

import { json, MIN_SECRET_LENGTH, sameSecret } from "../_shared/auth.ts";

/** Meta sends at most 3 MB. */
export const MAX_BODY = 3 * 1024 * 1024;
/** Rows per database call. */
const BATCH = 1000;

export interface StatusUpdate {
  id: string;
  status: "delivered" | "read" | "failed";
  at: string;
  code?: string;
}
export interface Stop {
  number: string;
  at: string;
}

export interface Deps {
  /** The Meta app's secret, 32 characters. */
  appSecret: string | undefined;
  verifyToken: string | undefined;
  updates(rows: StatusUpdate[]): Promise<number>;
  stops(rows: Stop[]): Promise<number>;
  log(line: string): void;
}

const encoder = new TextEncoder();

export async function bodySignature(secret: string, body: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = await crypto.subtle.sign("HMAC", key, body);
  return `sha256=${Array.from(new Uint8Array(mac), (b) => b.toString(16).padStart(2, "0")).join("")}`;
}

/** The body's bytes, or null when it is larger than allowed (whatever its header says). */
async function readBody(req: Request): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(req.headers.get("content-length") ?? 0) > MAX_BODY) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = req.body?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BODY) {
      await reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const STOPS = new Set([
  "stop", "stop all", "stopall", "stop it", "stop this", "stop messages", "stop sending", "stop sending messages",
  "unsubscribe", "opt out", "optout", "cancel", "end", "quit", "band karo", "band karein", "बंद", "बंद करो", "बंद करें", "रोकें",
]);
/** The whole message is a request to stop, in English or Hindi. "Stop the summer campaign" is not. */
export function isStop(text: string): boolean {
  if (text.length > 60) return false;
  const words = text.toLowerCase().replace(/[^\p{L}\p{M}]+/gu, " ").trim();
  return STOPS.has(words.replace(/^(please|pls) | (please|pls)$/g, ""));
}

type Json = Record<string, unknown>;
const list = (value: unknown): Json[] =>
  Array.isArray(value) ? value.filter((v): v is Json => typeof v === "object" && v !== null) : [];
const object = (value: unknown): Json => (typeof value === "object" && value !== null ? (value as Json) : {});
const isTime = (value: unknown): value is string => typeof value === "string" && /^\d{1,11}$/.test(value);

/** What of a payload is ours to act on. Anything that does not look as documented is left out. */
export function readPayload(payload: unknown): { updates: StatusUpdate[]; stops: Stop[] } {
  const updates: StatusUpdate[] = [];
  const stops: Stop[] = [];
  const root = object(payload);
  if (root.object !== "whatsapp_business_account") return { updates, stops };
  for (const change of list(root.entry).flatMap((e) => list(e.changes))) {
    if (change.field !== "messages") continue;
    const value = object(change.value);
    for (const s of list(value.statuses)) {
      if (typeof s.id !== "string" || s.id.length > 500 || !isTime(s.timestamp)) continue;
      if (s.status === "delivered" || s.status === "read") {
        updates.push({ id: s.id, status: s.status, at: s.timestamp });
      } else if (s.status === "failed") {
        const code = Number(list(s.errors)[0]?.code);
        const known = Number.isInteger(code) && code > 0 && code < 1_000_000;
        updates.push({ id: s.id, status: "failed", at: s.timestamp, ...(known ? { code: String(code) } : {}) });
      }
    }
    for (const m of list(value.messages)) {
      if (typeof m.from !== "string" || !/^[1-9]\d{7,14}$/.test(m.from) || !isTime(m.timestamp)) continue;
      // Typed, or a quick reply button of the template.
      const said = [object(m.text).body, object(m.button).payload, object(m.button).text];
      if (said.some((t) => typeof t === "string" && isStop(t))) stops.push({ number: m.from, at: m.timestamp });
    }
  }
  return { updates, stops };
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === "GET") return await handshake(req, deps);
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "GET, POST" });
  const secret = deps.appSecret ?? "";
  const given = req.headers.get("x-hub-signature-256") ?? "";
  if (secret.length < MIN_SECRET_LENGTH || !/^sha256=[0-9a-f]{64}$/.test(given)) return json(401, { error: "unauthorized" });
  const body = await readBody(req);
  if (body === null) return json(413, { error: "too_large" });
  if (!(await sameSecret(given, await bodySignature(secret, body)))) return json(401, { error: "unauthorized" });

  let payload: unknown;
  try {
    payload = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(body));
  } catch {
    return json(400, { error: "bad_json" });
  }
  const { updates, stops } = readPayload(payload);
  try {
    let known = 0;
    let stopped = 0;
    // A STOP first: it has to count even when the rest fails.
    for (let i = 0; i < stops.length; i += BATCH) stopped += await deps.stops(stops.slice(i, i + BATCH));
    for (let i = 0; i < updates.length; i += BATCH) known += await deps.updates(updates.slice(i, i + BATCH));
    if (updates.length + stops.length > 0) {
      deps.log(`[whatsapp-webhook] updates=${updates.length} known=${known} stops=${stops.length} stopped=${stopped}`);
    }
    return json(200, { ok: true });
  } catch {
    deps.log("[whatsapp-webhook] failed (database)");
    return json(500, { error: "try_again" });
  }
}

async function handshake(req: Request, deps: Deps): Promise<Response> {
  const query = new URL(req.url).searchParams;
  const ours = deps.verifyToken ?? "";
  const challenge = query.get("hub.challenge") ?? "";
  if (
    query.get("hub.mode") !== "subscribe" || ours.length < MIN_SECRET_LENGTH || !/^[\w-]{1,200}$/.test(challenge) ||
    !(await sameSecret(query.get("hub.verify_token") ?? "", ours))
  ) {
    return json(403, { error: "forbidden" });
  }
  return new Response(challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" },
  });
}
