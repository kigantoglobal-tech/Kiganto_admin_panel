// sync-social entry point (P3-T05, docs/08): wires the three connectors to Supabase and the platforms. config.jsonc
// sets verify_jwt = false: pg_cron's call carries a signature (x-cron-signature), not a JWT, and handleSync refuses
// every other caller.
//
// Secrets, by name only (G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase), CRON_SECRET (as
// for dispatch) and LIVE_CALLS. The platforms' tokens are in Vault (integ_meta, integ_youtube, integ_linkedin) and are
// read by the runner. Without LIVE_CALLS=1 and a stored token nothing is called.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { createSyncStore, handleSync, liveFromEnv } from "../_shared/runner.ts";
import { createLinkedinConnector } from "./linkedin.ts";
import { createMetaSocialConnector } from "./meta_social.ts";
import { createSocialStore } from "./social.ts";
import { createYoutubeConnector } from "./youtube.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sync-social] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const store = createSocialStore(db);
  return handleSync(req, "sync-social", [createMetaSocialConnector(store), createYoutubeConnector(store), createLinkedinConnector(store)], {
    store: createSyncStore(db),
    fetch,
    live: liveFromEnv(env),
    log: (line) => console.log(line),
    cronSecret: env("CRON_SECRET"),
  });
});
