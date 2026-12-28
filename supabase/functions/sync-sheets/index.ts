// sync-sheets entry point (P5 sheets, docs/08): wires handler.ts to Supabase and Google.
// config.jsonc sets verify_jwt = false: the calls of pg_cron and of the database carry a signature (x-cron-signature), not a
// JWT, and handler.ts refuses every other caller.
//
// Secrets, by name only (G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase), CRON_SECRET (as for
// dispatch) and LIVE_CALLS. The key of the service account is in Vault (integ_google_sheets) and is read at each run through
// public.sheets_key(). Without LIVE_CALLS=1 and a stored key nothing is called.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { liveFromEnv } from "../_shared/runner.ts";
import { createGoogle } from "./google.ts";
import { type FileJob, handle, type SheetsDb } from "./handler.ts";

const env = (name: string) => Deno.env.get(name);
const url = env("SUPABASE_URL") ?? "";
const serviceKey = env("SUPABASE_SERVICE_ROLE_KEY") ?? "";

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sync-sheets] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const client = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const rpc = async <T>(name: string, args: Record<string, unknown> = {}): Promise<T> => {
    const { data, error } = await client.rpc(name, args).abortSignal(AbortSignal.timeout(20_000));
    if (error) throw new Error(`${name} failed (${error.code || "?"})`);
    return data as T;
  };
  const db: SheetsDb = {
    key: () => rpc<string | null>("sheets_key"),
    claim: async (limit, file) => (await rpc<FileJob[] | null>("sheet_claim", { p_limit: limit, p_file: file })) ?? [],
    looked: (file, title, shared, tabs, prepared) =>
      rpc("sheet_looked", { p_file: file, p_title: title, p_shared: shared, p_tabs: tabs, p_prepared: prepared }),
    watched: (file, channel, until) => rpc("sheet_watched", { p_file: file, p_channel: channel, p_until: until }),
    begin: (tab, header, rows) => rpc("sheet_tab_begin", { p_tab: tab, p_header: header, p_rows: rows }),
    take: (tab, header, rows, dry) => rpc("sheet_rows_take", { p_tab: tab, p_header: header, p_rows: rows, p_dry: dry }),
    checked: (tab, preview) => rpc("sheet_tab_checked", { p_tab: tab, p_preview: preview }),
    tabDone: (tab, rows, hash) => rpc("sheet_tab_done", { p_tab: tab, p_rows: rows, p_hash: hash, p_laid_out: true }),
    outbox: async (tab, header) => (await rpc<Awaited<ReturnType<SheetsDb["outbox"]>> | null>("sheet_outbox", { p_tab: tab, p_header: header })) ?? [],
    written: async (tab, keys) => void (await rpc("sheet_written", { p_tab: tab, p_keys: keys })),
    fileDone: async (file, error, changed) => (await rpc("sheet_file_done", { p_file: file, p_error: error, p_changed: changed })) === true,
    note: (counts, error) => rpc("sheet_run_note", { p_counts: counts, p_error: error }),
  };
  return handle(req, {
    cronSecret: env("CRON_SECRET"),
    db,
    google: liveFromEnv(env) ? (key) => createGoogle(key, fetch) : null,
    newId: () => crypto.randomUUID(),
    log: (line) => console.log(line),
  });
});
