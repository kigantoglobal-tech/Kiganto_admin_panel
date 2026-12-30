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
    copy: async (tab, ids) => (await rpc("sheet_is_copy", { p_tab: tab, p_ids: ids })) === true,
    hold: async (run) => (await rpc("sheet_hold", { p_run: run })) === true,
    match: async (tab, header, rows, present) => (await rpc<Record<string, string> | null>("sheet_rows_match", { p_tab: tab, p_header: header, p_rows: rows, p_present: present })) ?? {},
    here: (tab, rows, header, changed) => rpc("sheet_rows_here", { p_tab: tab, p_rows: rows, p_header: header, p_changed: changed }),
    take: (tab, header, rows, dry, run) => rpc("sheet_rows_take", { p_tab: tab, p_header: header, p_rows: rows, p_dry: dry, p_run: run }),
    checked: (tab, preview, header, rows) => rpc("sheet_tab_checked", { p_tab: tab, p_preview: preview, p_header: header, p_rows: rows }),
    tabDone: (tab, hash) => rpc("sheet_tab_done", { p_tab: tab, p_hash: hash, p_laid_out: true }),
    lists: (tab) => rpc("sheet_lists", { p_tab: tab }),
    listed: (tab, hash) => rpc("sheet_listed", { p_tab: tab, p_hash: hash }),
    outbox: async (tab, header, run) => (await rpc<Awaited<ReturnType<SheetsDb["outbox"]>> | null>("sheet_outbox", { p_tab: tab, p_header: header, p_run: run })) ?? [],
    writing: async (tab, cells, run) => {
      try {
        return (await rpc("sheet_writing", { p_tab: tab, p_cells: cells, p_run: run })) === true;
      } catch (error) {
        // For the minutes in which this function is newer than the database: PostgREST does not know the call.
        if (!(error instanceof Error) || !error.message.includes("PGRST202")) throw error;
        return run === null || (await rpc("sheet_hold", { p_run: run })) === true;
      }
    },
    was: async (tab, header, keys) => (await rpc<Awaited<ReturnType<SheetsDb["was"]>> | null>("sheet_was", { p_tab: tab, p_header: header, p_keys: keys })) ?? {},
    written: async (tab, keys) => void (await rpc("sheet_written", { p_tab: tab, p_keys: keys })),
    fileDone: async (file, error, changed, run) => (await rpc("sheet_file_done", { p_file: file, p_error: error, p_changed: changed, p_run: run })) === true,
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
