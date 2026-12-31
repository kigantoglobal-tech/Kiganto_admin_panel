// sheets-webhook entry point: wires handler.ts to Supabase. config.jsonc sets verify_jwt = false: Google sends no JWT, and the
// channel's token is checked in the database. It has no Google key and calls nobody.
import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { handle } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sheets-webhook] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  return handle(req, {
    touched: async (channel, token) => {
      const { data, error } = await db.rpc("sheet_touched", { p_channel: channel, p_token: token }).abortSignal(AbortSignal.timeout(10_000));
      if (error) throw new Error(`sheet_touched failed (${error.code || "?"})`);
      return data === true;
    },
    log: (line) => console.log(line),
  });
});
