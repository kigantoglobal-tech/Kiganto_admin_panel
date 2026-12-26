// whatsapp-webhook entry point: wires handler.ts to Supabase. config.jsonc sets verify_jwt = false: Meta signs its calls
// with the app secret (x-hub-signature-256), and handler.ts refuses every other caller.
//
// Settings (never in code, G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (given by Supabase), and
//   WHATSAPP_APP_SECRET    the Meta app's secret, for the signature
//   WHATSAPP_VERIFY_TOKEN  a text of 32 characters or more that we make up, for the handshake
// Without the first every POST gets 401, without the second every GET 403.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { withRetry } from "../_shared/retry.ts";
import { handle } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[whatsapp-webhook] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const call = (name: string, args: Record<string, unknown>) =>
    withRetry(async (signal) => {
      const { data, error } = await db.rpc(name, args).abortSignal(signal);
      if (error) throw new Error(`${name} failed (${error.code ?? "?"})`);
      return typeof data === "number" ? data : 0;
    }, { tries: 2, timeoutMs: 5_000 });
  return handle(req, {
    appSecret: Deno.env.get("WHATSAPP_APP_SECRET"),
    verifyToken: Deno.env.get("WHATSAPP_VERIFY_TOKEN"),
    updates: (rows) => call("whatsapp_delivery_updates", { p_updates: rows }),
    stops: (rows) => call("whatsapp_stop", { p_stops: rows }),
    starts: (rows) => call("whatsapp_start", { p_starts: rows }),
    log: (line) => console.log(line),
  });
});
