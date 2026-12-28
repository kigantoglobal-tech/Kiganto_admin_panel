// daily-client-report entry point: wires handler.ts to Supabase. config.jsonc sets verify_jwt = false: the database's
// call carries a signature made with the shared secret (x-cron-signature), and handler.ts refuses every other caller.
//
// Settings (never in code, G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (given by Supabase), CRON_SECRET, and for
// email LIVE_CALLS, APP_URL, EMAIL_PROVIDER, EMAIL_FROM and its keys (../_shared/config.ts). WhatsApp's token is in
// Vault. Without LIVE_CALLS=1 nothing leaves the function.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { channelsFromEnv } from "../_shared/config.ts";
import { withRetry } from "../_shared/retry.ts";
import { createSyncStore, liveFromEnv, type RpcClient } from "../_shared/runner.ts";
import { type ClaimedReport, handle, whatsAppLine } from "./handler.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const { email, emailDailyLimit } = channelsFromEnv(env, fetch);

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[daily-client-report] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return handle(req, {
    cronSecret: env("CRON_SECRET"),
    email,
    whatsapp: liveFromEnv(env) ? whatsAppLine(createSyncStore(db as unknown as RpcClient), fetch) : null,
    // Not repeated on failure: a lost answer leaves its messages held until the lease ends, then given up.
    claim: async (channels, limit) => {
      const { data, error } = await db.rpc("client_report_claim", {
        p_channels: channels,
        p_limit: limit,
        p_email_daily: emailDailyLimit,
      })
        .abortSignal(AbortSignal.timeout(15_000));
      if (error) throw new Error(`client_report_claim failed (${error.code ?? "?"})`);
      return (Array.isArray(data) ? data : []) as ClaimedReport[];
    },
    // Safe to repeat: each result applies only to the claim it answers.
    report: (results) =>
      withRetry(async (signal) => {
        const { data, error } = await db.rpc("client_report_result", { p_results: results }).abortSignal(signal);
        if (error) throw new Error(`client_report_result failed (${error.code ?? "?"})`);
        return typeof data === "number" ? data : 0;
      }),
    log: (line) => console.log(line),
  });
});
