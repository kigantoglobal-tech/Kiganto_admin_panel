// lead-intake entry point: wires handler.ts to Supabase. See handler.ts for the routes and who may call them.
// config.jsonc sets verify_jwt = false: neither the website nor Meta has a panel sign-in. Each route checks its
// own signature and refuses everything else.
//
// Secrets, by name only (G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase),
// WEBSITE_LEAD_SECRET (shared with the website's server), and for Meta META_APP_SECRET, META_LEADS_VERIFY_TOKEN,
// META_LEADS_PAGE_IDS (Kiganto's own page ids, with commas), and META_LEADS_ACCESS_TOKEN with LIVE_CALLS=1. A route
// whose settings are missing refuses every caller.
//
// The service role is used for four RPCs and nothing else; no table is read or written here.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { withRetry } from "../_shared/retry.ts";
import { type Deps, handle } from "./handler.ts";
import { metaLeadsFromEnv } from "./meta.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const meta = metaLeadsFromEnv((name) => Deno.env.get(name), fetch);

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[lead-intake] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  // Safe to repeat: the database keeps one row per delivery. The error holds the code only, never the message.
  const rpc = (name: string, args: Record<string, unknown> = {}) =>
    withRetry(
      async (signal) => {
        const { data, error } = await db.rpc(name, args).abortSignal(signal);
        if (error) {
          console.error(`[lead-intake] ${name} failed (${error.code ?? "?"})`);
          throw new Error(name);
        }
        return data as unknown;
      },
      { tries: 2, timeoutMs: 8_000 },
    );

  return handle(req, {
    websiteSecret: Deno.env.get("WEBSITE_LEAD_SECRET"),
    metaAppSecret: Deno.env.get("META_APP_SECRET"),
    metaVerifyToken: Deno.env.get("META_LEADS_VERIFY_TOKEN"),
    metaPageIds: (Deno.env.get("META_LEADS_PAGE_IDS") ?? "").split(",").map((id) => id.trim()).filter((id) => /^[0-9]+$/.test(id)),
    meta,
    receiveWebsite: async (deliveryId, bodyHash, lead) =>
      (await rpc("receive_website_lead", { p_delivery_id: deliveryId, p_body_hash: bodyHash, p_lead: lead })) as Awaited<
        ReturnType<Deps["receiveWebsite"]>
      >,
    receiveMeta: async (leads) => (await rpc("receive_meta_leads", { p_leads: leads })) as "ok" | "limited",
    metaToFetch: async () => (await rpc("meta_leads_to_fetch")) as string[],
    storeMeta: async (leadId, lead, error, counts) => {
      await rpc("store_meta_lead", { p_lead_id: leadId, p_lead: lead, p_error: error, p_counts: counts });
    },
    nowMs: () => Date.now(),
    log: (line) => console.log(line),
  });
});
