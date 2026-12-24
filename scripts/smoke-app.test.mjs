// node --test scripts/ : smoke-app.mjs and smoke-realtime.mjs against fakes (no network).
import assert from "node:assert/strict";
import test from "node:test";
import { checkApp, REDIRECT_PROBES } from "./smoke-app.mjs";
import { checkPublicJoinRefused } from "./smoke-realtime.mjs";

const ORIGIN = "https://kiganto-staging.example.test";
const BYPASS = "fixture-bypass-not-a-credential";

/** A fake protected app: 401 without the bypass, safe redirects with it, unless `evilPath` is given. */
function fakeApp({ protectedApp = true, testPage = 404, evilPath = null, seen = [] } = {}) {
  return async (url, init) => {
    seen.push(url);
    const path = url.slice(ORIGIN.length);
    if (protectedApp && init.headers["x-vercel-protection-bypass"] !== BYPASS) return new Response("", { status: 401 });
    if (path === "/login") return new Response("ok", { status: 200 });
    if (path === "/login/test") return new Response("", { status: testPage });
    if (path === evilPath) return new Response("", { status: 307, headers: { location: "https://evil.example/x" } });
    if (path.startsWith("/auth/callback")) return new Response("", { status: 307, headers: { location: "/login?error=missing_code" } });
    if (path.startsWith("/auth/signout")) return new Response("", { status: 405 });
    return new Response("", { status: 307, headers: { location: `${ORIGIN}/login?next=%2F` } });
  };
}

test("a protected app with safe redirects passes, and every probe stays on the app host", async () => {
  const seen = [];
  const r = await checkApp(ORIGIN, BYPASS, { fetchImpl: fakeApp({ seen }) });
  assert.equal(r.ok, true, r.lines.join("\n"));
  assert.equal(r.lines.length, 3 + REDIRECT_PROBES.length);
  assert.ok(seen.every((u) => u.startsWith(`${ORIGIN}/`)), "a //host probe must not be sent to that host");
  assert.ok(r.lines.every((l) => !l.includes(BYPASS)));
});

test("a public app fails (L-6)", async () => {
  const r = await checkApp(ORIGIN, BYPASS, { fetchImpl: fakeApp({ protectedApp: false }) });
  assert.equal(r.ok, false);
  assert.match(r.lines[0], /^FAIL \/login without the bypass answered 200/);
});

test("an open redirect on any probe fails (L-1)", async () => {
  const r = await checkApp(ORIGIN, BYPASS, { fetchImpl: fakeApp({ evilPath: "/login?next=//evil.example" }) });
  assert.equal(r.ok, false);
  assert.ok(r.lines.includes("FAIL open redirect: /login?next=//evil.example -> https://evil.example"));
});

test("the test sign-in must be off unless asked for", async () => {
  const on = await checkApp(ORIGIN, BYPASS, { fetchImpl: fakeApp({ testPage: 200 }) });
  assert.equal(on.ok, false);
  const wanted = await checkApp(ORIGIN, BYPASS, { testSignIn: true, fetchImpl: fakeApp({ testPage: 200 }) });
  assert.equal(wanted.ok, true);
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
