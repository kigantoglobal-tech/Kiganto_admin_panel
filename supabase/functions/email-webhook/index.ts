// email-webhook entry point: wires handler.ts to Supabase. config.jsonc sets verify_jwt = false: Brevo sends the token
// we gave it (Authorization: Bearer ...), and handler.ts refuses every other caller.
//
// Settings (never in code, G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (given by Supabase), and
//   BREVO_WEBHOOK_SECRET  a text of 32 characters or more that we make up; the same one is the webhook's token at Brevo
// Without it every call gets 401.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { withRetry } from "../_shared/retry.ts";
import { handle } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[email-webhook] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return handle(req, {
    secret: Deno.env.get("BREVO_WEBHOOK_SECRET"),
    failures: (rows) =>
      withRetry(async (signal) => {
        const { data, error } = await db.rpc("email_not_delivered", { p_updates: rows }).abortSignal(signal);
        if (error) throw new Error(`email_not_delivered failed (${error.code ?? "?"})`);
        return typeof data === "number" ? data : 0;
      }, { tries: 2, timeoutMs: 5_000 }),
    log: (line) => console.log(line),
  });
});
