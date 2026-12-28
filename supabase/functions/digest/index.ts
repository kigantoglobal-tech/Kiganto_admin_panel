// digest entry point: wires handler.ts to Supabase and the email adapter. See handler.ts for what it
// does. config.jsonc sets verify_jwt = false for this function: pg_cron's call carries a signature made with the
// shared secret (x-cron-signature), not a JWT, and handler.ts refuses every other caller.
//
// Secrets (never in code, G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase),
// CRON_SECRET (as for dispatch), and LIVE_CALLS, APP_URL, EMAIL_PROVIDER, EMAIL_FROM, EMAIL_DAILY_LIMIT and
// BREVO_API_KEY, GMAIL_* or RESEND_API_KEY (../_shared/config.ts).
// Without them email is off: the function claims nothing and nothing leaves it; the digests due now are
// recorded as provider_off, with a sync_runs row and a warning in the log.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { channelsFromEnv } from "../_shared/config.ts";
import { withRetry } from "../_shared/retry.ts";
import { type ClaimedDigest, type DigestReport, handle } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Made once per isolate, so the Gmail access token is reused across requests until it expires.
const { email, appUrl, emailDailyLimit } = channelsFromEnv((name) => Deno.env.get(name), fetch);

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[digest] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return handle(req, {
    cronSecret: Deno.env.get("CRON_SECRET"),
    email,
    appUrl,
    // Not repeated on failure: a lost answer leaves the day's digest claimed until the lease ends.
    claim: async (limit, emailLive) => {
      const { data, error } = await db.rpc("digest_claim", {
        p_limit: limit,
        p_email_live: emailLive,
        p_email_daily: emailDailyLimit,
      })
        .abortSignal(AbortSignal.timeout(15_000));
      if (error) throw new Error(`digest_claim failed (${error.code ?? "?"})`);
      return (Array.isArray(data) ? data : []) as ClaimedDigest[];
    },
    report: (results: DigestReport[]) =>
      results.length === 0 ? Promise.resolve(0) : withRetry(async (signal) => {
        const { data, error } = await db.rpc("dispatch_report", { p_results: results, p_job: "digest" }).abortSignal(signal);
        if (error) throw new Error(`dispatch_report failed (${error.code ?? "?"})`);
        return typeof data === "number" ? data : 0;
      }),
    log: (line) => console.log(line),
  });
});
