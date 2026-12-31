// attachment-check (P1-T07, P1-T10 review L-2): the server reads an attached file's first bytes and
// confirms its type before anyone but the uploader can read it or a message can attach it.
//
// Flow (web/src/components/threads/data.ts uploadAttachment): the browser uploads the file to Storage,
// inserts its public.attachments row (the insert guard takes mime and size from the stored object, i.e.
// what the uploader declared), then POSTs { path } here with the person's own JWT.
//
//   1. The attachments row is read AS THE CALLER (RLS): someone who cannot see the remark gets 404.
//   2. The first bytes are read AS THE CALLER through Storage with a Range request. Storage RLS lets only
//      the uploader read a file that is not checked yet, so nobody else can make this function read it.
//   3. _shared/sniff.ts (the same rules as the browser's mime.ts) names the real type. If it is allowed
//      and equals the declared mime, the service role sets attachments.checked_mime (the only writer:
//      the insert guard clears it for a signed-in insert and attachments_update is false for everyone).
//   4. Otherwise the answer is 422 and the stored object is removed with the service role. The row stays
//      unchecked: only its uploader could read it, and no message can attach it
//      (thread_messages_21_attachment, migration 20261224202000).
//
// verify_jwt stays on (config.jsonc): the gateway checks the JWT, and step 1 checks it again through RLS.

import { json } from "../_shared/auth.ts";
import { readBody } from "../_shared/http.ts";
import { sniffMime } from "../_shared/sniff.ts";

/** Bytes read from the start of the file: what mime.ts reads in the browser. */
export const HEAD_BYTES = 1024;

/** Bytes of a request that are read at most: it holds one path. */
export const MAX_BODY = 4096;

/** thread/<remark uuid>/<file uuid>/<file name>, or chat/<chat uuid>/...: the only shapes the bucket's insert policies accept. */
const PATH_RE =
  /^(?:thread|chat)\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[A-Za-z0-9._ -]{1,120}$/;

export interface AttachmentRow {
  name: string;
  /** What the uploader declared (the stored object's Content-Type, copied by the insert guard). */
  mime: string | null;
  checked_mime: string | null;
}

export interface Deps {
  /** The attachments row for this path, read with the caller's JWT (RLS); null when not visible. */
  readAttachment(authorization: string, path: string): Promise<AttachmentRow | null>;
  /** Up to `bytes` bytes from the start of the stored file, read with the caller's JWT; null when Storage refuses. */
  readHead(authorization: string, path: string, bytes: number): Promise<Uint8Array | null>;
  /** Service role: sets checked_mime = mime on the row if mime still equals `mime` and it is unchecked. */
  markChecked(path: string, mime: string): Promise<void>;
  /** Service role: removes the stored object whose bytes did not match. */
  removeObject(path: string): Promise<void>;
  /** Origins the browser may call from (APP_URL, and localhost when APP_URL is unset). */
  allowedOrigin(origin: string): boolean;
  log(line: string): void;
}

function cors(req: Request, deps: Deps): Record<string, string> {
  const origin = req.headers.get("Origin") ?? "";
  if (!origin || !deps.allowedOrigin(origin)) return {};
  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** The browser-facing message when the bytes do not match what was declared. */
export const MISMATCH_MESSAGE = "This file's contents don't match its type, so it was not attached.";

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const headers = cors(req, deps);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST", ...headers });

  const authorization = req.headers.get("Authorization") ?? "";
  if (!/^Bearer [A-Za-z0-9._~+/=-]+$/.test(authorization)) return json(401, { error: "unauthorized" }, headers);

  let path: unknown;
  try {
    const body = await readBody(req, MAX_BODY);
    if (!body) return json(413, { error: "too_large", message: "Send only the path of the uploaded file." }, headers);
    path = (JSON.parse(new TextDecoder().decode(body)) as { path?: unknown } | null)?.path;
  } catch {
    path = undefined;
  }
  if (typeof path !== "string" || !PATH_RE.test(path)) {
    return json(400, { error: "bad_request", message: "Send the path of the uploaded file." }, headers);
  }

  // The step in progress, logged as a fixed code when it fails: never error.message, which can carry the
  // Storage URL with the remark id and the file name (P1-T07 round 2, security L-4).
  let step: "read_row" | "read_head" | "mark_checked" | "remove_object" = "read_row";
  try {
    const row = await deps.readAttachment(authorization, path);
    if (!row) return json(404, { error: "not_found", message: "Attach the file first." }, headers);
    if (row.checked_mime !== null) {
      return row.checked_mime === row.mime
        ? json(200, { checked_mime: row.checked_mime }, headers)
        : json(422, { error: "type_mismatch", message: MISMATCH_MESSAGE }, headers);
    }

    step = "read_head";
    const head = await deps.readHead(authorization, path, HEAD_BYTES);
    if (!head) return json(404, { error: "not_found", message: "The uploaded file could not be read." }, headers);

    const sniffed = sniffMime(head, row.name);
    if (sniffed.ok && row.mime !== null && sniffed.mime === row.mime) {
      step = "mark_checked";
      await deps.markChecked(path, sniffed.mime);
      return json(200, { checked_mime: sniffed.mime }, headers);
    }

    // Never the path or the file name in the log line (they are the person's words): only what was compared.
    deps.log(`[attachment-check] refused: declared ${row.mime ?? "none"}, read ${sniffed.ok ? sniffed.mime : "not allowed"}`);
    step = "remove_object";
    await deps.removeObject(path);
    return json(422, {
      error: "type_mismatch",
      message: sniffed.ok ? MISMATCH_MESSAGE : sniffed.reason,
    }, headers);
  } catch {
    deps.log(`[attachment-check] failed: ${step}`);
    return json(503, { error: "unavailable", message: "The file could not be checked. Try again." }, headers);
  }
}

/** Reads at most `limit` bytes from a body and cancels the rest (Storage may ignore Range). */
export async function readAtMost(body: ReadableStream<Uint8Array> | null, limit: number): Promise<Uint8Array> {
  const out = new Uint8Array(limit);
  let filled = 0;
  if (!body) return out.subarray(0, 0);
  const reader = body.getReader();
  try {
    while (filled < limit) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const take = Math.min(value.length, limit - filled);
      out.set(value.subarray(0, take), filled);
      filled += take;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return out.subarray(0, filled);
}

/** APP_URL's https origin; with APP_URL unset (local), http://localhost and http://127.0.0.1 on any port. */
export function originCheck(appUrl: string | undefined): (origin: string) => boolean {
  let app: string | null = null;
  try {
    const url = new URL(appUrl ?? "");
    if (url.protocol === "https:" && !url.username && !url.password) app = url.origin;
  } catch {
    app = null;
  }
  return (origin) =>
    app !== null ? origin === app : /^http:\/\/(localhost|127\.0\.0\.1)(:[0-9]{1,5})?$/.test(origin);
}
