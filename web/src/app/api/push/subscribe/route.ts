import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { getMe, MeUnavailableError } from "@/lib/auth/me";
import { checkSameOrigin } from "@/lib/supabase/same-origin";
import { createClient } from "@/lib/supabase/server";
import { pushEndpointAllowed } from "@/components/notifications/push-endpoint";

/**
 * Stores or retires this browser's web push subscription (docs/08 Web Push).
 *
 * - Only from a page of this app (checkSameOrigin), and only for a signed-in
 *   person (getMe): the row is written as that person with their session, so
 *   push_subscriptions RLS (owner only) decides. No service key (G-05).
 * - subscribe: the person's own row for the endpoint is renewed (keys, user
 *   agent, expired_at cleared), or a new row is added. An endpoint already
 *   stored for someone else is refused with 409, never taken over.
 * - unsubscribe: the person's own row is marked expired. Rows are never
 *   deleted (G-02); dispatch skips expired rows.
 * - The endpoint must be on a known push service (PUSH_HOSTS, the same list
 *   as the database CHECK and dispatch; security review M2).
 * - The body is at most 4 KiB: a larger content-length is refused before the
 *   session is read, and the body is read with a cap, never whole (L2).
 * - Answers carry no database text (G-06).
 */

const MAX_BODY = 4096;

const base64url = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+={0,2}$/);

const endpoint = z.string().refine(pushEndpointAllowed);

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("subscribe"),
    endpoint,
    keys: z.object({ p256dh: base64url, auth: base64url.min(16).max(64) }),
  }),
  z.object({ action: z.literal("unsubscribe"), endpoint }),
]);

type ErrorCode =
  | "forbidden_origin"
  | "signed_out"
  | "bad_request"
  | "too_large"
  | "taken"
  | "try_again";
const STATUS: Record<ErrorCode, number> = {
  forbidden_origin: 403,
  signed_out: 401,
  bad_request: 400,
  too_large: 413,
  taken: 409,
  try_again: 503,
};

function answer(
  body: { ok: true; state: "on" | "off" } | { ok: false; error: ErrorCode },
) {
  return NextResponse.json(body, {
    status: body.ok ? 200 : STATUS[body.error],
    headers: { "Cache-Control": "no-store" },
  });
}

/** The body as text, or "too_large" once more than `max` bytes arrive (the rest is never read). */
async function readCapped(
  request: NextRequest,
  max: number,
): Promise<string | "too_large" | null> {
  const body = request.body;
  if (!body) return null;
  const reader = body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        void reader.cancel().catch(() => {});
        return "too_large";
      }
      chunks.push(value);
    }
  } catch {
    return null;
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    all.set(c, at);
    at += c.byteLength;
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(all);
  } catch {
    return null;
  }
}

export async function POST(request: NextRequest) {
  const origin = checkSameOrigin(request);
  if (!origin.allowed) return answer({ ok: false, error: "forbidden_origin" });
  const declared = Number(request.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_BODY)
    return answer({ ok: false, error: "too_large" });

  let me;
  try {
    me = await getMe();
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return answer({ ok: false, error: "try_again" });
    throw error;
  }
  if (!me) return answer({ ok: false, error: "signed_out" });

  const text = await readCapped(request, MAX_BODY);
  if (text === "too_large") return answer({ ok: false, error: "too_large" });
  if (!text) return answer({ ok: false, error: "bad_request" });
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return answer({ ok: false, error: "bad_request" });
  }
  const parsed = Body.safeParse(json);
  if (!parsed.success) return answer({ ok: false, error: "bad_request" });
  const body = parsed.data;

  const supabase = await createClient();
  const now = new Date().toISOString();

  if (body.action === "unsubscribe") {
    const { error } = await supabase
      .from("push_subscriptions")
      .update({ expired_at: now })
      .eq("endpoint", body.endpoint)
      .is("expired_at", null);
    if (error) return answer({ ok: false, error: "try_again" });
    return answer({ ok: true, state: "off" });
  }

  const userAgent =
    (request.headers.get("user-agent") ?? "").slice(0, 300) || null;
  const renewed = await supabase
    .from("push_subscriptions")
    .update({
      p256dh: body.keys.p256dh,
      auth: body.keys.auth,
      user_agent: userAgent,
      expired_at: null,
    })
    .eq("endpoint", body.endpoint)
    .select("id");
  if (renewed.error) return answer({ ok: false, error: "try_again" });
  if ((renewed.data ?? []).length > 0) return answer({ ok: true, state: "on" });

  const added = await supabase.from("push_subscriptions").insert({
    person_id: me.person.id,
    endpoint: body.endpoint,
    p256dh: body.keys.p256dh,
    auth: body.keys.auth,
    user_agent: userAgent,
  });
  if (added.error) {
    // The endpoint is stored for another person (unique endpoint, a row this person cannot see).
    if (added.error.code === "23505")
      return answer({ ok: false, error: "taken" });
    return answer({ ok: false, error: "try_again" });
  }
  return answer({ ok: true, state: "on" });
}
