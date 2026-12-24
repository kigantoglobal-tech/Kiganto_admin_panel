// revoke-sessions entry point: wires handler.ts to Supabase. See handler.ts for what it does and who
// may call it. config.jsonc sets verify_jwt = false for this function because a signed server call
// carries no JWT; handler.ts checks every caller itself.
//
// Secrets (never in code, G-06):
//   SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY  provided by Supabase to every function
//                (checked against CLI 3.7.0, which also sets them for local serving)
//   CRON_SECRET  the shared secret that signs x-cron-signature for server callers (the same project
//                function secret as dispatch and digest; never sent itself). Unset or short: that route
//                is off. The scheduled sweep does not use it: P1-T12's cron calls the SQL function
//                directly.

import { createClient } from "@supabase/supabase-js";
import { handle, type RevokedRow, withRetry } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

Deno.serve((req) => {
  if (!url || !anonKey || !serviceKey) {
    console.error("[revoke-sessions] not configured: Supabase settings missing");
    return new Response(JSON.stringify({ error: "not_configured" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  return handle(req, {
    cronSecret: Deno.env.get("CRON_SECRET"),

    // The caller's role, as the caller: PostgREST checks the JWT, and public.my_role() reads
    // people.role for a linked person who has not exited (null otherwise).
    roleOf: (authorization) =>
      withRetry(async (signal) => {
        const asCaller = createClient(url, anonKey, {
          ...clientOptions,
          global: { headers: { Authorization: authorization } },
        });
        const { data, error, status } = await asCaller.rpc("my_role").abortSignal(signal);
        if (status === 401 || status === 403) return null; // bad, expired or revoked token
        if (error) throw new Error(`my_role failed (${error.code ?? status})`);
        return typeof data === "string" ? data : null;
      }),

    revokeExited: () =>
      withRetry(async (signal) => {
        const asService = createClient(url, serviceKey, clientOptions);
        const { data, error, status } = await asService
          .rpc("revoke_exited_sessions")
          .abortSignal(signal);
        if (error) throw new Error(`revoke_exited_sessions failed (${error.code ?? status})`);
        return (Array.isArray(data) ? data : []) as RevokedRow[];
      }),

    log: (line) => console.log(line),
  });
});
