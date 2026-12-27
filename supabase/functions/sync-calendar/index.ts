// sync-calendar entry point: wires handler.ts to Supabase and Google Calendar. See handler.ts for what it
// does. config.jsonc sets verify_jwt = false: pg_cron's call carries a signature made with the shared
// secret (x-cron-signature), not a JWT, and handler.ts refuses every other caller.
//
// Secrets, by name only (G-06): SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY (provided by Supabase),
// CRON_SECRET (as for dispatch), and LIVE_CALLS, GOOGLE_CALENDAR_SA_EMAIL and GOOGLE_CALENDAR_SA_KEY
// (../_shared/gcal.ts). Without the last three Google Calendar is simply not connected.

import { createClient } from "@supabase/supabase-js";
import { json } from "../_shared/auth.ts";
import { calendarFromEnv } from "../_shared/gcal.ts";
import { withRetry } from "../_shared/retry.ts";
import { handle, type Report, type Work } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
// Made once per isolate, so access tokens are reused until they expire.
const calendar = calendarFromEnv((name) => Deno.env.get(name), fetch);

Deno.serve((req) => {
  if (!url || !serviceKey) {
    console.error("[sync-calendar] not configured: Supabase settings missing");
    return json(500, { error: "not_configured" });
  }
  const db = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });

  return handle(req, {
    cronSecret: Deno.env.get("CRON_SECRET"),
    calendar,
    work: (live) =>
      withRetry(async (signal) => {
        const { data, error } = await db.rpc("calendar_work", { p_live: live }).abortSignal(signal);
        if (error) throw new Error(`calendar_work failed (${error.code ?? "?"})`);
        return data as Work;
      }),
    // Safe to repeat: each result applies only to the version of the meeting it was made from.
    report: (results) =>
      withRetry(async (signal) => {
        const { data, error } = await db.rpc("calendar_report", { p_results: results }).abortSignal(signal);
        if (error) throw new Error(`calendar_report failed (${error.code ?? "?"})`);
        return data as Report;
      }),
    finish: (run) =>
      withRetry(async (signal) => {
        const { error } = await db
          .rpc("calendar_finish", {
            p_status: run.status,
            p_error: run.error,
            p_full: run.full,
            p_items: run.items,
            p_done: run.done,
          })
          .abortSignal(signal);
        if (error) throw new Error(`calendar_finish failed (${error.code ?? "?"})`);
      }),
    log: (line) => console.log(line),
  });
});
