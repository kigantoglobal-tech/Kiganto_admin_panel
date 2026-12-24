// sheets-make entry point: wires handler.ts to Supabase and Google. See handler.ts for what it does.
// supabase/config.jsonc sets verify_jwt = false: pg_cron's call carries x-cron-signature (P1-T07), not a
// JWT, and handler.ts refuses every other caller.
//
// Secrets (never in code, G-06):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY  provided by Supabase to every function
//   CRON_SECRET  the shared secret pg_cron signs with (32+ characters; the Vault secret kiganto_cron_secret)
//   LIVE_CALLS   1 to call Google (staging and production only). Unset: nothing leaves the function.
// The Google service account key is NOT a function secret: it is the Vault secret kiganto_google_sheets_sa,
// read at run time through public.sheets_credentials() (service_role only).

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { createGoogleApi } from "./google.ts";
import { handle, type MakeDb } from "./handler.ts";
import type { MakeJob } from "./plan.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const live = Deno.env.get("LIVE_CALLS") === "1";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sheets-make] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const rpc = async (name: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await db.rpc(name, args).abortSignal(AbortSignal.timeout(20_000));
    if (error) throw new Error(`${name}_failed`);
    return data as unknown;
  };
  const store: MakeDb = {
    credentials: async () => (await rpc("sheets_credentials")) as { client_email: string; private_key: string } | null,
    makeQueue: async (limit) => ((await rpc("sheets_make_queue", { p_limit: limit })) ?? []) as MakeJob[],
    makeStarted: async (id, fileId) => String(await rpc("sheets_make_started", { p_work_sheet_id: id, p_file_id: fileId })),
    makeDone: async (d) =>
      String(await rpc("sheets_make_done", {
        p_work_sheet_id: d.work_sheet_id, p_file_id: d.file_id, p_url: d.url, p_row_id_col: d.row_id_col,
        p_columns: d.columns, p_error: d.error,
      })),
  };
  return handle(req, {
    cronSecret: Deno.env.get("CRON_SECRET"),
    live,
    db: store,
    google: (creds) => (live ? createGoogleApi(creds, fetch) : null),
    log: (line) => console.log(line),
  });
});
