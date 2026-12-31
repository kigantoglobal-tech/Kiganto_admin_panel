// sheets-webhook (P5 sheets, Q-49): Google's notice that a connected sheet changed (Drive files.watch). It carries no data
// and we read none from it: it only says "look at this sheet". The headers name the channel we opened and give back the token
// we chose for it; the database works the token out again (private.sheet_channel_token) and, when it is the same, has the
// sheet read at once. A notice that is not ours changes nothing and gets the same answer, so that nobody learns anything by
// trying. Nothing is logged but the outcome. Pure module: the database call is passed in.

import { json } from "../_shared/auth.ts";

export interface Deps {
  /** public.sheet_touched(channel, token): false when the two do not belong together. */
  touched(channel: string, token: string): Promise<boolean>;
  log(line: string): void;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function handle(req: Request, deps: Deps): Promise<Response> {
  await req.body?.cancel().catch(() => {});
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" }, { Allow: "POST" });
  const channel = req.headers.get("x-goog-channel-id") ?? "";
  const token = req.headers.get("x-goog-channel-token") ?? "";
  const state = req.headers.get("x-goog-resource-state") ?? "";
  // "sync" is Google's first word on a new channel: nothing changed.
  if (state === "sync" || !UUID.test(channel) || !/^[0-9a-f]{64}$/.test(token)) return json(200, { ok: true });
  try {
    if (!(await deps.touched(channel, token))) deps.log("[sheets-webhook] not one of our channels");
  } catch (error) {
    // The minute's own look finds the change; Google need not send this again.
    deps.log(`[sheets-webhook] ${error instanceof Error ? error.message.slice(0, 80) : "failed"}`);
  }
  return json(200, { ok: true });
}
