// import entry point: wires handler.ts to Supabase. See handler.ts for what it does and who may call it.
// verify_jwt stays on (the default, no config.jsonc entry): every route needs a signed-in person, and
// handler.ts checks the session again through public.current_person_id().
//
// Two clients, kept apart:
//   asCaller(authorization)  the anon key plus the caller's own JWT. Everything that reads or writes
//                            business data: current_person_id, my_role, import_start, the imports row
//                            (RLS), import_rows (every target row is written by this client only).
//   asService                the service role, for the imports bookkeeping columns only (record,
//                            settle): status, rows_total, rows_ok, rows_error, errors, applied_at,
//                            updated_at. It never touches any other table (index.test.ts reads this file
//                            and checks that).
//
// Secrets (never in code, G-06): SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY, provided by
// Supabase to every function (CLI 3.7.0 sets them for local serving too).

import { createClient } from "@supabase/supabase-js";
import { type Bookkeeping, handle, type ImportRow, type ImportStatus, type RowsResult, withRetry } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

const COLUMNS = "id, sheet, file_name, status, rows_total, rows_ok, rows_error, errors, applied_at, created_at, created_by";

/** Longer than import_rows' statement_timeout (60 s), so the database, not this client, ends a slow call. */
const ROWS_TIMEOUT_MS = 75_000;

const asCaller = (authorization: string) =>
  createClient(url, anonKey, { ...clientOptions, global: { headers: { Authorization: authorization } } });

const asService = () => createClient(url, serviceKey, clientOptions);

/** PostgREST answered 401 or 403: the token is not a valid session. */
const refused = (status: number) => status === 401 || status === 403;

Deno.serve((req) => {
  if (!url || !anonKey || !serviceKey) {
    console.error("[import] not configured: Supabase settings missing");
    return new Response(JSON.stringify({ error: "not_configured" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  return handle(req, {
    personOf: (authorization) =>
      withRetry(async (signal) => {
        const { data, error, status } = await asCaller(authorization).rpc("current_person_id").abortSignal(signal);
        if (refused(status)) return null;
        if (error) throw new Error(`current_person_id failed (${error.code ?? status})`);
        return typeof data === "string" ? data : null;
      }),

    roleOf: (authorization) =>
      withRetry(async (signal) => {
        const { data, error, status } = await asCaller(authorization).rpc("my_role").abortSignal(signal);
        if (refused(status)) return null;
        if (error) throw new Error(`my_role failed (${error.code ?? status})`);
        return typeof data === "string" ? data : null;
      }),

    // Not retried: a lost answer after the row was inserted would count twice against the rate limit.
    startImport: async (authorization, sheet, fileName) => {
      const { data, error, status } = await asCaller(authorization)
        .rpc("import_start", { p_sheet: sheet, p_file_name: fileName })
        .abortSignal(AbortSignal.timeout(15_000));
      if (error) throw new Error(`import_start failed (${error.code ?? status})`);
      return data;
    },

    readImport: (authorization, id) =>
      withRetry(async (signal) => {
        const { data, error, status } = await asCaller(authorization)
          .from("imports").select(COLUMNS).eq("id", id).abortSignal(signal).maybeSingle();
        if (error) throw new Error(`imports read failed (${error.code ?? status})`);
        return (data as ImportRow | null) ?? null;
      }),

    // One attempt, never retried: an apply is not idempotent.
    runRows: async (authorization, id, headers, rows, apply) => {
      const { data, error, status } = await asCaller(authorization)
        .rpc("import_rows", { p_import_id: id, p_headers: headers, p_rows: rows, p_apply: apply })
        .abortSignal(AbortSignal.timeout(ROWS_TIMEOUT_MS));
      if (error) {
        // A SQLSTATE means PostgREST got the database's answer: the transaction rolled back. Anything else
        // (status 0: network or timeout; a gateway error) means there was no answer.
        if (status > 0 && /^[0-9A-Z]{5}$/.test(error.code ?? "")) return { kind: "db_error", code: error.code };
        throw new Error(`import_rows: no answer (${status})`);
      }
      return { kind: "result", result: data as RowsResult };
    },

    record: (id: string, fields: Bookkeeping, from: ImportStatus[]) =>
      withRetry(async (signal) => {
        const service = asService();
        const { data, error, status } = await service
          .from("imports")
          .update({ ...bookkeeping(fields), updated_at: new Date().toISOString() })
          .eq("id", id).in("status", from)
          // From validating only an import never checked: a check that committed has recorded itself.
          .is("rows_total", null)
          .select(COLUMNS)
          .abortSignal(signal);
        if (error) throw new Error(`imports record failed (${error.code ?? status})`);
        if (Array.isArray(data) && data.length === 1) return data[0] as ImportRow;
        const again = await service.from("imports").select(COLUMNS).eq("id", id).abortSignal(signal).maybeSingle();
        if (again.error) throw new Error(`imports read failed (${again.error.code ?? again.status})`);
        return (again.data as ImportRow | null) ?? null;
      }),

    // A write to the row waits for any run of import_rows still holding it (its locking update), so
    // what comes back is what that run committed: applied, failed, or still ready (rolled back).
    settle: (id: string, createdBy: string) =>
      withRetry(async (signal) => {
        const { data, error, status } = await asService()
          .from("imports")
          .update({ updated_at: new Date().toISOString() })
          // Only the caller's own import, as apply already checked through RLS (security I-7).
          .eq("id", id).eq("created_by", createdBy)
          .select(COLUMNS)
          .abortSignal(signal);
        if (error) throw new Error(`imports settle failed (${error.code ?? status})`);
        return Array.isArray(data) && data.length === 1 ? (data[0] as ImportRow) : null;
      }),

    log: (line) => console.log(line),
  });
});

/** Only the bookkeeping columns, whatever else the object holds. */
function bookkeeping(f: Bookkeeping) {
  return {
    status: f.status,
    rows_total: f.rows_total,
    rows_ok: f.rows_ok,
    rows_error: f.rows_error,
    errors: f.errors,
    ...(f.applied_at !== undefined ? { applied_at: f.applied_at } : {}),
  };
}
