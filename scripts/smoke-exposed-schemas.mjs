#!/usr/bin/env node
// Deploy smoke check (P1-T07 round 2, security M-2): the deployed Data API must expose only public and
// graphql_public. The exposed schemas of a hosted project are a dashboard setting (Settings, API) that
// supabase/config.jsonc does not drive, so web/src/lib/supabase/config-schemas.test.ts cannot see them.
// `authenticated` has USAGE on private, and private holds functions granted to authenticated: exposing it
// would turn them into RPCs at once. Run after every deploy (P1-T23 wires it into deploy-staging.yml):
//
//   SMOKE_SUPABASE_URL=https://<ref>.supabase.co SMOKE_SUPABASE_ANON_KEY=<publishable key> \
//     node scripts/smoke-exposed-schemas.mjs
//
// For each internal schema it asks PostgREST for that profile (GET with Accept-Profile, POST rpc with
// Content-Profile) and requires the refusal PostgREST gives for a schema that is not exposed: HTTP 406
// with code PGRST106. It also requires that public itself answers (so a wrong URL or key cannot pass).
// Only the publishable (anon) key is used, as a browser would. It prints one line per check and never the
// key or the URL; it exits 1 on any failure. No dependencies (Node 18+ fetch).

export const INTERNAL_SCHEMAS = ["private", "audit", "threads", "work", "alerts", "delivery", "auth_hooks", "net", "cron", "vault", "extensions", "pgsodium"];

/** Runs every check against `baseUrl` with `key`; returns {ok, lines}. `fetchImpl` is for tests. */
export async function checkExposedSchemas(baseUrl, key, fetchImpl = fetch) {
  const lines = [];
  let ok = true;
  const rest = `${baseUrl.replace(/\/+$/, "")}/rest/v1/`;
  const headers = { apikey: key, Authorization: `Bearer ${key}` };
  const ask = async (init) => {
    try {
      const res = await fetchImpl(init.url, { method: init.method, headers: { ...headers, ...init.headers }, body: init.body, redirect: "error", signal: AbortSignal.timeout(15000) });
      let code = null;
      try {
        code = (await res.json())?.code ?? null;
      } catch {
        code = null;
      }
      return { status: res.status, code };
    } catch (error) {
      return { status: 0, code: error instanceof Error ? error.name : "error" };
    }
  };

  const pub = await ask({ url: rest, method: "GET", headers: { "Accept-Profile": "public" } });
  if (pub.status === 200) {
    lines.push("ok   public answers (the URL and key reach the Data API)");
  } else {
    ok = false;
    lines.push(`FAIL public did not answer 200 (got ${pub.status} ${pub.code ?? ""}): wrong URL or key, or the API is down`);
  }
  for (const schema of INTERNAL_SCHEMAS) {
    const read = await ask({ url: rest, method: "GET", headers: { "Accept-Profile": schema } });
    const call = await ask({
      url: `${rest}rpc/smoke_probe`,
      method: "POST",
      headers: { "Content-Profile": schema, "Content-Type": "application/json" },
      body: "{}",
    });
    for (const [how, r] of [["read", read], ["rpc", call]]) {
      if (r.status === 406 && r.code === "PGRST106") {
        lines.push(`ok   ${schema} ${how} refused (406 PGRST106: not exposed)`);
      } else {
        ok = false;
        lines.push(`FAIL ${schema} ${how} answered ${r.status} ${r.code ?? ""}: the schema may be exposed (Settings, API, Exposed schemas must be public, graphql_public)`);
      }
    }
  }
  return { ok, lines };
}

const isMain = import.meta.url === `file://${process.argv[1]}` || import.meta.url.endsWith(process.argv[1]?.replace(/\\/g, "/") ?? "");
if (isMain) {
  const url = process.env.SMOKE_SUPABASE_URL ?? "";
  const key = process.env.SMOKE_SUPABASE_ANON_KEY ?? "";
  if (!/^https?:\/\//.test(url) || key.length < 20) {
    console.error("smoke-exposed-schemas: set SMOKE_SUPABASE_URL (https://<ref>.supabase.co) and SMOKE_SUPABASE_ANON_KEY (the publishable key)");
    process.exit(2);
  }
  const { ok, lines } = await checkExposedSchemas(url, key);
  for (const line of lines) console.log(line);
  console.log(ok ? "smoke-exposed-schemas: PASS" : "smoke-exposed-schemas: FAIL");
  process.exit(ok ? 0 : 1);
}
