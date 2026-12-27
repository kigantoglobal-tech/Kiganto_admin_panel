// node --test scripts/smoke-exposed-schemas.test.mjs : the smoke check's logic against a fake PostgREST
// (no network). The real run is against the deployed API (P1-T23).
import assert from "node:assert/strict";
import test from "node:test";
import { checkExposedSchemas, INTERNAL_SCHEMAS } from "./smoke-exposed-schemas.mjs";

const KEY = "fixture-publishable-key-not-a-credential";

/** A fake PostgREST that exposes `exposed` and answers PGRST106 for any other profile. */
function fakeApi(exposed, seen = []) {
  return async (url, init) => {
    seen.push({ url, init });
    const profile = init.headers["Accept-Profile"] ?? init.headers["Content-Profile"];
    if (init.headers.apikey !== KEY) return new Response(JSON.stringify({ message: "Invalid API key" }), { status: 401 });
    if (!exposed.includes(profile)) {
      return new Response(JSON.stringify({ code: "PGRST106", message: `Invalid schema: ${profile}` }), { status: 406 });
    }
    return new Response(init.method === "GET" ? "{}" : JSON.stringify({ code: "PGRST202" }), { status: init.method === "GET" ? 200 : 404 });
  };
}

test("passes when only public and graphql_public are exposed", async () => {
  const seen = [];
  const r = await checkExposedSchemas("https://ref.supabase.test/", KEY, fakeApi(["public", "graphql_public"], seen));
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.equal(r.lines.length, 1 + 2 * INTERNAL_SCHEMAS.length);
  assert.ok(seen.every((s) => s.url.startsWith("https://ref.supabase.test/rest/v1/")));
});

test("fails when private is exposed, naming it", async () => {
  const r = await checkExposedSchemas("https://ref.supabase.test", KEY, fakeApi(["public", "graphql_public", "private"]));
  assert.equal(r.ok, false);
  assert.ok(r.lines.some((l) => l.startsWith("FAIL private read")));
  assert.ok(r.lines.some((l) => l.startsWith("FAIL private rpc")));
});

test("fails when the key or URL is wrong (public must answer), and never prints the key", async () => {
  const r = await checkExposedSchemas("https://ref.supabase.test", "wrong-key-xxxxxxxxxxxxxxxx", fakeApi(["public"]));
  assert.equal(r.ok, false);
  assert.ok(r.lines[0].startsWith("FAIL public"));
  const net = await checkExposedSchemas("https://ref.supabase.test", KEY, async () => { throw new TypeError("fetch failed"); });
  assert.equal(net.ok, false);
  for (const line of [...r.lines, ...net.lines]) assert.ok(!line.includes(KEY) && !line.includes("wrong-key"), line);
});

test("covers private, audit, threads and work at least", () => {
  for (const s of ["private", "audit", "threads", "work"]) assert.ok(INTERNAL_SCHEMAS.includes(s), s);
});

test("Q-6: passes when the REST root needs a secret key but public answers an rpc lookup (404 PGRST202)", async () => {
  const api = fakeApi(["public", "graphql_public"]);
  const rootNeedsSecret = async (url, init) =>
    init.method === "GET" && url.endsWith("/rest/v1/") && init.headers["Accept-Profile"] === "public"
      ? new Response(JSON.stringify({ message: "Access to schema is forbidden", hint: "use a secret key" }), { status: 401 })
      : api(url, init);
  const r = await checkExposedSchemas("https://ref.supabase.test", KEY, rootNeedsSecret);
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.match(r.lines[0], /^ok {3}public answers \(rpc lookup 404 PGRST202; the REST root answered 401\)/);
});

test("Q-6: a refused root with a wrong key still fails (the rpc lookup is refused too)", async () => {
  const r = await checkExposedSchemas("https://ref.supabase.test", "wrong-key-xxxxxxxxxxxxxxxx", fakeApi(["public"]));
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /^FAIL public did not answer \(root 401 .*rpc 401/);
});
