// node --test scripts/ : smoke-app.mjs and smoke-realtime.mjs against fakes (no network).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { securityHeaders } from "../web/src/lib/security-headers.ts";
import { checkApp, HEADER_CHECKS, HEADER_WARN_PROBES, REDIRECT_PROBES } from "./smoke-app.mjs";
import { checkPublicJoinRefused } from "./smoke-realtime.mjs";

const ORIGIN = "https://kiganto-staging.example.test";
/** What the app really sends: the check and the app cannot drift apart. */
const headersOf = (options) =>
  Object.fromEntries(securityHeaders({ supabaseUrl: "https://ref.supabase.test", ...options }).map((h) => [h.key.toLowerCase(), h.value]));
const GOOD_HEADERS = headersOf({});

/** A fake public app: /login with `headers`, the test sign-in off, safe redirects unless `evilPath` is given. */
function fakeApp({ loginStatus = 200, body = "<h1>Kiganto OS</h1>", headers = GOOD_HEADERS, testPage = 404, otherHeaders = GOOD_HEADERS, swStatus = 200, evilPath = null, seen = [] } = {}) {
  return async (url) => {
    seen.push(url);
    const path = url.slice(ORIGIN.length);
    if (path === "/login") return new Response(body, { status: loginStatus, headers });
    if (path === "/login/test") return new Response("", { status: testPage });
    if (path === evilPath) return new Response("", { status: 307, headers: { location: "https://evil.example/x" } });
    if (path === "/brands") return new Response("", { status: 307, headers: { ...otherHeaders, location: "/login?next=%2Fbrands" } });
    if (path === "/auth/no-such-page") return new Response("", { status: 404, headers: otherHeaders });
    if (path === "/sw.js") return new Response("", { status: swStatus, headers: otherHeaders });
    if (path.startsWith("/auth/callback")) return new Response("", { status: 307, headers: { location: "/login?error=missing_code" } });
    if (path.startsWith("/auth/signout")) return new Response("", { status: 405 });
    return new Response("", { status: 307, headers: { location: `${ORIGIN}/login?next=%2F` } });
  };
}

test("a good app passes, and every probe stays on the app host", async () => {
  const seen = [];
  const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ seen }) });
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.equal(r.lines.length, 3 + HEADER_CHECKS.length + HEADER_WARN_PROBES.length + REDIRECT_PROBES.length);
  assert.ok(r.lines.every((l) => l.startsWith("ok ")), r.lines.join("\n"));
  assert.ok(seen.every((u) => u.startsWith(`${ORIGIN}/`)), "a //host probe must not be sent to that host");
});

test("a private, paused or broken app fails and names the checklist step", async () => {
  for (const loginStatus of [401, 403, 404, 500, 503]) {
    const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ loginStatus }) });
    assert.equal(r.ok, false);
    assert.match(r.lines[0], new RegExp(`^FAIL /login answered ${loginStatus}: .*step 2, A Netlify project`));
  }
});

test("another site's page, or a build without the Supabase values, fails", async () => {
  const other = await checkApp(ORIGIN, { fetchImpl: fakeApp({ body: "<h1>placeholder</h1>" }) });
  assert.equal(other.ok, false);
  assert.ok(other.lines.some((l) => l.startsWith("FAIL /login is not the Kiganto OS page")));
  // The sentence is the app's own: keep the two in step.
  const messages = readFileSync(new URL("../web/src/app/(auth)/login/messages.ts", import.meta.url), "utf8");
  assert.ok(messages.includes("Sign-in is not set up on this server yet."));
  const unset = await checkApp(ORIGIN, { fetchImpl: fakeApp({ body: "Kiganto OS. Sign-in is not set up on this server yet." }) });
  assert.equal(unset.ok, false);
  assert.ok(unset.lines.some((l) => l.startsWith("FAIL /login says sign-in is not set up")));
});

test("no answer fails", async () => {
  const r = await checkApp(ORIGIN, {
    fetchImpl: async () => {
      throw new TypeError("network");
    },
  });
  assert.equal(r.ok, false);
  assert.ok(r.lines.every((l) => l.startsWith("FAIL")), r.lines.join("\n"));
});

test("an open redirect on any probe fails (L-1)", async () => {
  const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ evilPath: "/login?next=//evil.example" }) });
  assert.equal(r.ok, false);
  assert.ok(r.lines.includes("FAIL open redirect: /login?next=//evil.example -> https://evil.example"));
});

test("the test sign-in must be off, and nothing can ask for it to be on (P1-T27)", async () => {
  for (const testPage of [200, 307, 500]) {
    const r = await checkApp(ORIGIN, { testSignIn: true, fetchImpl: fakeApp({ testPage }) });
    assert.equal(r.ok, false);
    assert.ok(r.lines.some((l) => l.startsWith(`FAIL /login/test answered ${testPage}, want 404`)));
  }
});

test("each security header must be present with a safe value", async () => {
  const weak = {
    "content-security-policy": "default-src 'self'",
    "x-frame-options": "SAMEORIGIN",
    "x-content-type-options": "off",
    "referrer-policy": "unsafe-url",
    "permissions-policy": "camera=(self)",
    "cross-origin-opener-policy": "same-origin-allow-popups",
    "strict-transport-security": "max-age=0",
  };
  assert.deepEqual(Object.keys(weak), HEADER_CHECKS.map(([name]) => name));
  for (const name of Object.keys(weak)) {
    const { [name]: _dropped, ...without } = GOOD_HEADERS;
    for (const headers of [without, { ...GOOD_HEADERS, [name]: weak[name] }]) {
      const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ headers }) });
      assert.equal(r.ok, false, name);
      assert.deepEqual(r.lines.filter((l) => l.startsWith("FAIL")).length, 1);
      assert.ok(r.lines.some((l) => l.startsWith(`FAIL /login: ${name} is `)), name);
    }
  }
});

test("headers missing on a redirect, the 404 page or a static file are WARNs, not failures (security L-4)", async () => {
  const { "x-frame-options": _dropped, ...otherHeaders } = GOOD_HEADERS;
  const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ otherHeaders }) });
  assert.equal(r.ok, true, r.lines.join("\n"));
  const warns = r.lines.filter((l) => l.startsWith("WARN"));
  assert.deepEqual(warns.map((l) => l.split(" ")[1]), HEADER_WARN_PROBES.map(([, path]) => path));
  assert.ok(warns.every((l) => /: missing or weak x-frame-options \(docs\/11-staging-setup\.md step 9, /.test(l)), warns.join("\n"));
  // An answer of another kind proves nothing about the headers, so it is said, not passed.
  const moved = await checkApp(ORIGIN, { fetchImpl: fakeApp({ swStatus: 404 }) });
  assert.equal(moved.ok, true);
  assert.deepEqual(moved.lines.filter((l) => l.startsWith("WARN")).length, 1);
  assert.ok(moved.lines.some((l) => l.startsWith("WARN /sw.js answered 404")));
});

test("a header sent twice, or a longer CSP, still passes", async () => {
  const csp = GOOD_HEADERS["content-security-policy"];
  const headers = {
    ...GOOD_HEADERS,
    "content-security-policy": `${csp}; media-src 'none'`,
    "x-content-type-options": "nosniff, nosniff",
    "strict-transport-security": "max-age=31536000; includeSubDomains; preload",
  };
  const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ headers }) });
  assert.equal(r.ok, true, r.lines.join("\n"));
});

test("a weaker content security policy fails (P5-T01)", async () => {
  const csp = GOOD_HEADERS["content-security-policy"];
  const weaker = {
    "framing allowed": csp.replace("frame-ancestors 'none'", "frame-ancestors *"),
    "eval allowed": csp.replace("script-src 'self'", "script-src 'self' 'unsafe-eval'"),
    "any script host": csp.replace("script-src 'self'", "script-src 'self' https:"),
    "any connection": csp.replace("connect-src 'self'", "connect-src 'self' *"),
    "no Supabase: the build had no address": headersOf({ supabaseUrl: undefined })["content-security-policy"],
    "no base-uri": csp.replace("base-uri 'self'; ", ""),
    "a hash that switches 'unsafe-inline' off": csp.replace("'unsafe-inline';", "'unsafe-inline' 'sha256-MCV0iKKeyOd3zdfskhxcOmU0a+pQ4Ia2q+8m8YHpgfE=';"),
  };
  for (const [name, value] of Object.entries(weaker)) {
    assert.notEqual(value, csp, name);
    const r = await checkApp(ORIGIN, { fetchImpl: fakeApp({ headers: { ...GOOD_HEADERS, "content-security-policy": value } }) });
    assert.equal(r.ok, false, name);
  }
});

/** A fake Realtime socket answering the join with `status`, or never (`null`). */
function fakeSocket(status, sent = []) {
  return class {
    constructor(url) {
      this.url = url;
      this.handlers = {};
      queueMicrotask(() => this.handlers.open?.());
    }
    addEventListener(name, fn) {
      this.handlers[name] = fn;
    }
    send(text) {
      const msg = JSON.parse(text);
      sent.push({ url: this.url, msg });
      if (status !== null) {
        queueMicrotask(() =>
          this.handlers.message?.({ data: JSON.stringify({ topic: msg.topic, event: "phx_reply", ref: msg.ref, payload: { status, response: {} } }) }),
        );
      }
    }
    close() {}
  };
}

test("realtime: a refused public join passes; it asks for a public thread channel as anon", async () => {
  const sent = [];
  const r = await checkPublicJoinRefused("https://ref.supabase.test", "fixture-publishable-key-0000", { WebSocketImpl: fakeSocket("error", sent) });
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.match(sent[0].url, /^wss:\/\/ref\.supabase\.test\/realtime\/v1\/websocket\?apikey=.+&vsn=1\.0\.0$/);
  assert.match(sent[0].msg.topic, /^realtime:thread:[0-9a-f-]{36}$/);
  assert.equal(sent[0].msg.payload.config.private, false);
});

test("realtime: an accepted public join fails, and no answer fails", async () => {
  const accepted = await checkPublicJoinRefused("https://ref.supabase.test", "k".repeat(24), { WebSocketImpl: fakeSocket("ok") });
  assert.equal(accepted.ok, false);
  const silent = await checkPublicJoinRefused("https://ref.supabase.test", "k".repeat(24), { WebSocketImpl: fakeSocket(null), timeoutMs: 50 });
  assert.equal(silent.ok, false);
  assert.match(silent.lines[0], /inconclusive/);
});
