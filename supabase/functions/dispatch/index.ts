// dispatch entry point: wires handler.ts to Supabase and the channel adapters. See handler.ts for what it
// does. config.jsonc sets verify_jwt = false for this function: pg_cron's call carries a signature made with the
// shared secret (x-cron-signature), not a JWT, and handler.ts refuses every other caller.
//
// Secrets (never in code, G-06):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  provided by Supabase to every function
//   CRON_SECRET  shared secret pg_cron signs x-cron-signature with (32+ characters; never sent); the same value is in the
//                Vault secret kiganto_cron_secret. Unset: every call gets 401.
//   LIVE_CALLS, APP_URL, EMAIL_PROVIDER, EMAIL_FROM, EMAIL_DAILY_LIMIT, BREVO_API_KEY, GMAIL_*, RESEND_API_KEY, VAPID_*: see
//                ../_shared/config.ts. Without them every channel is off: nothing leaves the
//                function, and what falls due is recorded as provider_off (never sent later).

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { channelsFromEnv } from "../_shared/config.ts";
import { withRetry } from "../_shared/retry.ts";
import { type ClaimedItem, handle, type SendReport } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Made once per isolate, so the Gmail access token is reused across requests until it expires.
const channels = channelsFromEnv((name) => Deno.env.get(name), fetch);

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[dispatch] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return handle(req, {
    cronSecret: Deno.env.get("CRON_SECRET"),
    ...channels,
    // A claim is not repeated on failure: a lost answer leaves its rows claimed until the lease ends.
    claim: async (limit, live) => {
      const { data, error } = await db.rpc("dispatch_claim", {
        p_channels: live,
        p_limit: limit,
        p_email_daily: channels.emailDailyLimit,
      }).abortSignal(AbortSignal.timeout(15_000));
      if (error) throw new Error(`dispatch_claim failed (${error.code ?? "?"})`);
      return (Array.isArray(data) ? data : []) as ClaimedItem[];
    },
    // Reports are safe to repeat (each applies only to the claim it answers).
    report: (results: SendReport[]) =>
      results.length === 0 ? Promise.resolve(0) : withRetry(async (signal) => {
        const { data, error } = await db.rpc("dispatch_report", { p_results: results, p_job: "dispatch" }).abortSignal(signal);
        if (error) throw new Error(`dispatch_report failed (${error.code ?? "?"})`);
        return typeof data === "number" ? data : 0;
      }),
    log: (line) => console.log(line),
  });
});
