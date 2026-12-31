// attachment-check entry point: wires handler.ts to Supabase. See handler.ts for what it does and who may
// call it. config.jsonc keeps verify_jwt on: every call carries the signed-in person's JWT.
//
// Two clients, kept apart:
//   the caller   the anon key plus the caller's own JWT: reads the attachments row (RLS) and the file's
//                first bytes (Storage RLS: only the uploader reads a file that is not checked yet).
//   the service  the service role, for two writes only: attachments.checked_mime on that one row, and
//                removing the stored object whose bytes did not match. handler.test.ts reads this file and
//                checks that it touches nothing else.
//
// Secrets (never in code, G-06): SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY, provided by
// Supabase to every function. APP_URL (the panel's https address) is the one browser origin allowed;
// unset (local), http://localhost and http://127.0.0.1 are.

import { createClient } from "@supabase/supabase-js";
import { type AttachmentRow, handle, originCheck, readAtMost } from "./handler.ts";

const url = Deno.env.get("SUPABASE_URL") ?? "";
const anonKey = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
const allowedOrigin = originCheck(Deno.env.get("APP_URL"));

const clientOptions = {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
};

const TIMEOUT_MS = 15_000;

const asService = () => createClient(url, serviceKey, clientOptions);

/** Each path segment encoded, the slashes kept: the object URL Storage expects. */
const objectUrl = (path: string) =>
  `${url.replace(/\/+$/, "")}/storage/v1/object/authenticated/attachments/${path.split("/").map(encodeURIComponent).join("/")}`;

/** thread (a remark) or chat: the first part of the path, whose shape handler.ts has checked. */
const kindOf = (path: string) => path.split("/")[0];

Deno.serve((req) => {
  if (!url || !anonKey || !serviceKey) {
    console.error("[attachment-check] not configured: Supabase settings missing");
    return new Response(JSON.stringify({ error: "not_configured" }), {
      status: 500,
      headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
    });
  }

  return handle(req, {
    readAttachment: async (authorization, path) => {
      const asCaller = createClient(url, anonKey, {
        ...clientOptions,
        global: { headers: { Authorization: authorization } },
      });
      const { data, error, status } = await asCaller
        .from("attachments")
        .select("name, mime, checked_mime")
        .eq("record_type", kindOf(path))
        .eq("storage_path", path)
        .abortSignal(AbortSignal.timeout(TIMEOUT_MS))
        .maybeSingle();
      if (status === 401 || status === 403) return null;
      if (error) throw new Error(`attachments read failed (${error.code ?? status})`);
      return (data ?? null) as AttachmentRow | null;
    },

    readHead: async (authorization, path, bytes) => {
      const res = await fetch(objectUrl(path), {
        headers: { Authorization: authorization, apikey: anonKey, Range: `bytes=0-${bytes - 1}` },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (res.status !== 200 && res.status !== 206) {
        await res.body?.cancel().catch(() => {});
        if (res.status === 400 || res.status === 401 || res.status === 403 || res.status === 404) return null;
        throw new Error(`storage read failed (${res.status})`);
      }
      return await readAtMost(res.body, bytes);
    },

    markChecked: async (path, mime) => {
      const { error, status } = await asService()
        .from("attachments")
        .update({ checked_mime: mime })
        .eq("record_type", kindOf(path))
        .eq("storage_path", path)
        .eq("mime", mime)
        .is("checked_mime", null)
        .abortSignal(AbortSignal.timeout(TIMEOUT_MS));
      if (error) throw new Error(`checked_mime write failed (${error.code ?? status})`);
    },

    removeObject: async (path) => {
      const { error } = await asService().storage.from("attachments").remove([path]);
      if (error) throw new Error("storage remove failed");
    },

    allowedOrigin,
    log: (line) => console.log(line),
  });
});
