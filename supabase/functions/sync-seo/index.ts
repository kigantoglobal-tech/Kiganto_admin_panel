// sync-seo entry point (P3-T06, docs/08): wires seo.ts to Supabase, Search Console and Google Analytics.
// config.jsonc sets verify_jwt = false: pg_cron's call carries a signature (x-cron-signature), not a JWT, and
// handleSync refuses every other caller.
//
// Secrets, by name only (G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase), CRON_SECRET (as
// for dispatch) and LIVE_CALLS. Google's keys are in Vault (integ_search_console, integ_ga4) and are read by the
// runner. Without LIVE_CALLS=1 and a stored key nothing is called.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { createSyncStore, handleSync, liveFromEnv } from "../_shared/runner.ts";
import { createAnalytics, createSearchConsole, createSeoStore } from "./seo.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sync-seo] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const connectors = [createSearchConsole(createSeoStore(db, "search_console")), createAnalytics(createSeoStore(db, "ga4"))];
  return handleSync(req, "sync-seo", connectors, {
    store: createSyncStore(db),
    fetch,
    live: liveFromEnv(env),
    log: (line) => console.log(line),
    cronSecret: env("CRON_SECRET"),
  });
});
