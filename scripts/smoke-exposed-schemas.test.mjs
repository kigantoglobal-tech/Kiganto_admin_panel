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
