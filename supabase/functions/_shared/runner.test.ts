// deno test (from supabase/functions/_shared). The runner over a fake store that keeps the rules of
// 20261225110000_28_integrations.sql (one running run per connection, a saved place refused when it holds a
// link or the token), and a fixture connector with a fake fetch. No network (G-12). The SQL itself is
// tested in supabase/tests/integrations/*.test.sql.
import { assert, assertEquals } from "@std/assert";
import { CRON_SIGNATURE_HEADER, cronSignature, MIN_SECRET_LENGTH } from "./auth.ts";
import { createCall, lastDays, retryAfter, SyncError } from "./connector.ts";
import { API, createFixtureConnector, FIXTURE_TOKEN, fixtureFetch, PAGES, TARGETS } from "./fixtures/fixture_connector.ts";
import {
  createSyncStore,
  type Finish,
  handleSync,
  liveFromEnv,
  parseResume,
  type Resume,
  type RpcClient,
  runConnector,
  type RunnerDeps,
  safeCode,
  type SyncStore,
} from "./runner.ts";
import { Secret } from "./vault.ts";

const T0 = Date.parse("2026-12-24T09:00:00Z");
const [ALPHA, BETA, GAMMA] = [TARGETS[1].id, TARGETS[2].id, TARGETS[0].id];
const CONNECTION = "c1000000-0000-4000-8000-000000000001";

interface Run {
  id: string;
  status: string;
  resume: unknown;
  finish?: Finish;
}

function world(options: { token?: string | null; ready?: boolean } = {}) {
  const clock = { t: T0 };
  const runs: Run[] = [];
  const lines: string[] = [];
  const places: Resume[] = [];
  const hook = { onProgress: () => {}, stolen: false };
  const store: SyncStore = {
    connections: () => Promise.resolve([{ id: CONNECTION, ready: options.ready ?? true }]),
    start: () => {
      if (runs.some((r) => r.status === "running")) return Promise.resolve({ state: "busy" });
      const run: Run = { id: `run-${runs.length + 1}`, status: "running", resume: runs.at(-1)?.resume ?? null };
      runs.push(run);
      return Promise.resolve({ state: "started", runId: run.id, accountRef: "123", resume: run.resume });
    },
    secret: () => Promise.resolve(options.token === null ? null : new Secret(options.token ?? FIXTURE_TOKEN)),
    progress: (id, _counts, resume) => {
      const run = runs.find((r) => r.id === id)!;
      if (hook.stolen) return Promise.resolve(false);
      run.resume = structuredClone(resume);
      places.push(structuredClone(resume));
      hook.onProgress();
      return Promise.resolve(true);
    },
    finish: (id, result) => {
      const run = runs.find((r) => r.id === id)!;
      Object.assign(run, { status: result.status, resume: structuredClone(result.resume), finish: structuredClone(result) });
      return Promise.resolve(true);
    },
  };
  const deps = (fetch: RunnerDeps["fetch"], more: Partial<RunnerDeps> = {}): RunnerDeps => ({
    store,
    fetch,
    live: true,
    log: (line) => lines.push(line),
    now: () => clock.t,
    sleep: (ms) => {
      clock.t += ms;
      return Promise.resolve();
    },
    ...more,
  });
  return { clock, runs, lines, places, hook, store, deps };
}

Deno.test("a full run reads every page of every target, counts it and closes ok or partial", async () => {
  const w = world();
  const f = createFixtureConnector({ alertRules: ["roas_below_floor"] });
  const net = fixtureFetch();
  const [out] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls, ["alpha/", "alpha/p2", "alpha/p3", "beta/", "gamma/"]);
  // gamma has one record that is not a number: counted, not hidden and not fatal.
  assertEquals(out, {
    state: "partial",
    error: "unusable_rows",
    more: false,
    rows_in: 7,
    rows_upserted: 6,
    rows_failed: 1,
    targets_total: 3,
    targets_failed: 0,
  });
  assertEquals(f.rows.size, 6);
  assertEquals(w.runs[0].finish?.alertRules, ["roas_below_floor"]);
  assertEquals(w.runs[0].resume, null);
  assertEquals(f.done.map((d) => d.outcome.ok), [true, true, true]);
  // Twice is the same rows.
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(f.rows.size, 6);
});

Deno.test("nothing is called when LIVE_CALLS is off, when nothing is connected, or while another run has the lock", async () => {
  const net = fixtureFetch();
  const f = createFixtureConnector();
  const off = world();
  assertEquals(await runConnector(f.connector, off.deps(net.fetch, { live: false })), [{ state: "live_off" }]);
  const none = world({ ready: false });
  assertEquals(await runConnector(f.connector, none.deps(net.fetch)), [{ state: "not_connected" }]);
  const busy = world();
  busy.runs.push({ id: "run-0", status: "running", resume: null });
  assertEquals(await runConnector(f.connector, busy.deps(net.fetch)), [{ state: "busy" }]);
  assertEquals([net.calls.length, off.runs.length, none.runs.length, busy.runs.length], [0, 0, 0, 1]);
  assertEquals([liveFromEnv(() => undefined), liveFromEnv(() => "true"), liveFromEnv(() => "1")], [false, false, true]);
});

Deno.test("a token that is gone from Vault closes the run as failed, with no call", async () => {
  const w = world({ token: null });
  const net = fixtureFetch();
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals([out.state, out.error, net.calls.length], ["failed", "token_missing", 0]);
});

Deno.test("out of time: the place is saved, and the next runs finish the same window", async () => {
  const w = world();
  const f = createFixtureConnector({ targets: TARGETS.slice(1) });
  const net = fixtureFetch();
  // Every page takes 25 s of a 40 s budget: two pages a run.
  w.hook.onProgress = () => (w.clock.t += 25_000);
  const [first] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([first.state, first.error, first.more, first.rows_in], ["partial", "time_limit", true, 3]);
  const window = { from: "2026-12-18", to: "2026-12-24" };
  assertEquals(w.runs[0].resume, { window, target: ALPHA, cursor: "p3", done: false });
  w.clock.t = T0 + 24 * 3_600_000; // the next day: still the window that was started
  const [second] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([second.state, second.more, second.targets_total], ["ok", false, 2]);
  assertEquals(net.calls, ["alpha/", "alpha/p2", "alpha/p3", "beta/"]);
  assert(String(net.inits.length) === "4" && w.places.every((p) => p.window.to === "2026-12-24"));
  // And the run after that starts a new window.
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(w.places.at(-1)?.window.to, "2026-12-25");
  assertEquals(f.rows.size, 5);
});

Deno.test("a run that died is taken up from its last saved page", async () => {
  const w = world();
  const net = fixtureFetch();
  const f = createFixtureConnector();
  w.runs.push({ id: "run-0", status: "failed", resume: { window: { from: "2026-12-18", to: "2026-12-24" }, target: ALPHA, cursor: null, done: true } });
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls, ["beta/", "gamma/"], "alpha was finished");
  // Died after the very last page: nothing is left, so it is a fresh run and not an empty one.
  w.runs.push({ id: "run-x", status: "failed", resume: { window: { from: "2026-12-18", to: "2026-12-24" }, target: GAMMA, cursor: null, done: true } });
  net.calls.length = 0;
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls.length, 5);
});

Deno.test("a saved page the provider no longer knows: the target is read again from its start", async () => {
  const w = world();
  const net = fixtureFetch();
  w.runs.push({ id: "run-0", status: "partial", resume: { window: { from: "2026-12-18", to: "2026-12-24" }, target: ALPHA, cursor: "old", done: false } });
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals(net.calls.slice(0, 2), ["alpha/old", "alpha/"]);
  assertEquals(out.targets_failed, 0);
});

Deno.test("rate limit: waits as told when there is time, else ends partial with its place", async () => {
  const w = world();
  const net = fixtureFetch((_c, _p, n) => (n === 2 ? { status: 429, headers: { "retry-after": "5" } } : null));
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals([out.targets_failed, w.clock.t - T0], [0, 5_000]);
  assertEquals(net.calls.slice(0, 3), ["alpha/", "alpha/p2", "alpha/p2"]);

  const long = world();
  const slow = fixtureFetch((_c, _p, n) => (n >= 2 ? { status: 429, headers: { "retry-after": "3600" } } : null));
  const [cut] = await runConnector(createFixtureConnector().connector, long.deps(slow.fetch));
  assertEquals([cut.state, cut.error, cut.more, slow.calls.length, long.clock.t], ["partial", "rate_limited", true, 2, T0]);
  assertEquals((long.runs[0].resume as Resume).cursor, "p2");

  // Refused from the first page: nothing was read, so it does not count as a sync.
  const shut = world();
  const [none] = await runConnector(createFixtureConnector().connector, shut.deps(fixtureFetch(() => ({ status: 429, headers: { "retry-after": "3600" } })).fetch));
  assertEquals([none.state, none.error], ["failed", "rate_limited"]);
});

Deno.test("usage over the provider's mark: pauses between pages", async () => {
  const w = world();
  const net = fixtureFetch((c, p) => (c === "alpha" && p === "" ? { status: 200, body: PAGES.alpha[""], headers: { "x-usage": "80" } } : null));
  await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals(w.clock.t - T0, 2_000);
});

Deno.test("server errors and dropped lines are tried 4 times, then only that target fails", async () => {
  const w = world();
  const f = createFixtureConnector();
  const net = fixtureFetch((c) => (c === "beta" ? { status: 503 } : null));
  const [out] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([out.state, out.error, out.targets_total, out.targets_failed], ["partial", "http_503", 3, 1]);
  assertEquals(net.calls.filter((c) => c === "beta/").length, 4);
  assertEquals(w.clock.t - T0, 7_000);
  assertEquals(f.done.find((d) => d.target === BETA)?.outcome, { ok: false, code: "http_503", status: null });
  const once = world();
  const flaky = fixtureFetch((_c, _p, n) => (n === 1 ? new TypeError(`fetch failed ${API}`) : null));
  const [fine] = await runConnector(createFixtureConnector().connector, once.deps(flaky.fetch));
  assertEquals(fine.targets_failed, 0);
});

Deno.test("one target without access is that target's own trouble", async () => {
  const w = world();
  const f = createFixtureConnector();
  const [out] = await runConnector(f.connector, w.deps(fixtureFetch((c) => (c === "alpha" ? { status: 403 } : null)).fetch));
  assertEquals([out.state, out.error], ["partial", "http_403"]);
  assertEquals(f.done[0], { target: ALPHA, outcome: { ok: false, code: "http_403", status: "access_removed" } });
  assertEquals(w.runs[0].finish?.connectionStatus, null);
  const all = world();
  const [none] = await runConnector(createFixtureConnector().connector, all.deps(fixtureFetch(() => ({ status: 403 })).fetch));
  assertEquals([none.state, none.targets_failed], ["failed", 3]);
});

Deno.test("a refused token stops the run at once and marks the connection", async () => {
  const w = world();
  const net = fixtureFetch((c) => (c === "beta" ? { status: 400, body: { error: { code: 190, message: `Error validating ${FIXTURE_TOKEN}` } } } : null));
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals([out.state, out.error], ["partial", "graph.190"]);
  assertEquals(w.runs[0].finish?.connectionStatus, "token_expired");
  assertEquals(net.calls.includes("gamma/"), false);
  const first = world();
  const [none] = await runConnector(createFixtureConnector().connector, first.deps(fixtureFetch(() => ({ status: 401 })).fetch));
  assertEquals([none.state, none.error, first.runs[0].finish?.connectionStatus], ["failed", "http_401", "token_expired"]);
});

Deno.test("a run that lost its lock stops without closing the other run's row", async () => {
  const w = world();
  w.hook.stolen = true;
  const net = fixtureFetch();
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals([out.state, net.calls.length, w.runs[0].finish], ["lock_lost", 1, undefined]);
});

Deno.test("a next page that is a link, holds the token, or repeats is refused", async () => {
  for (const [after, code] of [
    [`${API}/alpha/daily?access_token=x`, "unsafe_cursor"],
    [`c-${FIXTURE_TOKEN}`, "unsafe_cursor"],
  ]) {
    const w = world();
    const net = fixtureFetch((c) => (c === "alpha" ? { status: 200, body: { data: [], paging: { after } } } : null));
    const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
    assertEquals([out.state, out.error], ["partial", code]);
    assert(!JSON.stringify([w.runs, w.places, w.lines]).includes(after));
  }
  const w = world();
  const net = fixtureFetch((_c, p) => (p === "p2" ? { status: 200, body: { data: [], paging: { after: "p2" } } } : null));
  assertEquals((await runConnector(createFixtureConnector().connector, w.deps(net.fetch)))[0].error, "page_repeats");
});

Deno.test("the token is in the Authorization header and nowhere else", async () => {
  const w = world();
  const shout = new Error(`boom ${FIXTURE_TOKEN}`);
  shout.name = FIXTURE_TOKEN;
  const net = fixtureFetch((c) => (c === "beta" ? shout : c === "gamma" ? { status: 418, body: { error: FIXTURE_TOKEN } } : null));
  const f = createFixtureConnector();
  const out = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals((net.inits[0].headers as Record<string, string>).Authorization, `Bearer ${FIXTURE_TOKEN}`);
  assertEquals(net.inits[0].redirect, "error");
  assert(!JSON.stringify([w.runs, w.lines, w.places, out, f.done]).includes(FIXTURE_TOKEN));
  // A fault in a connector: its message is not repeated.
  const bad = createFixtureConnector();
  bad.connector.fetchPage = (ctx) => Promise.reject(new Error(`bug ${ctx.secret.reveal()}`));
  const [failed] = await runConnector(bad.connector, w.deps(net.fetch));
  assertEquals([failed.state, failed.error], ["failed", "connector_error"]);
  // A connector that puts the token into a code by mistake.
  const small = world({ token: "abcdefgh12345" });
  const leaky = createFixtureConnector();
  leaky.connector.fetchPage = (ctx) => Promise.reject(new SyncError("target", ctx.secret.reveal()));
  assertEquals((await runConnector(leaky.connector, small.deps(net.fetch)))[0].error, "unspecified_error");
});

Deno.test("Secret hides itself; JSON secrets are read by field", () => {
  const s = new Secret(JSON.stringify({ client_id: "id", refresh_token: "Refresh-Fixture-01" }));
  assertEquals([String(s), `${s}`, JSON.stringify({ s }), Object.keys(s).length], ["[secret]", "[secret]", '{"s":"[secret]"}', 0]);
  assertEquals([s.field("refresh_token"), s.field("nope")], ["Refresh-Fixture-01", undefined]);
  assertEquals([s.appearsIn("x Refresh-Fixture-01 y"), s.appearsIn("an id"), new Secret("plain").field("a")], [true, false, undefined]);
});

Deno.test("codes, places, windows and Retry-After", async () => {
  assertEquals(["http_429", "graph.190", "Has Text", "https://x", "a".repeat(90)].map((c) => safeCode(c)), [
    "http_429",
    "graph.190",
    "unspecified_error",
    "unspecified_error",
    "unspecified_error",
  ]);
  assertEquals([parseResume(null), parseResume({ target: "a", cursor: null }), parseResume({ target: "a", cursor: null, window: { from: "x", to: "y" } })], [null, null, null]);
  // 20:00 UTC is already the next day in India.
  assertEquals(lastDays(new Date("2026-12-24T20:00:00Z"), 7), { from: "2026-12-19", to: "2026-12-25" });
  assertEquals(retryAfter(new Headers({ "retry-after": "Thu, 24 Dec 2026 09:00:30 GMT" }), T0), 30_000);
  assertEquals(retryAfter(new Headers(), T0), undefined);
  const call = createCall(() => Promise.resolve(new Response("<html>", { status: 200 })));
  for (const [url, code] of [["http://api.fixture.test/", "not_https"], [API, "bad_json"]]) {
    const error = await call(url).then(() => null, (e) => e as SyncError);
    assertEquals(error?.code, code);
  }
});

Deno.test("handleSync: the signed cron call only, and the job its body names", async () => {
  const w = world();
  const net = fixtureFetch();
  const secret = "fixture-cron-secret-".padEnd(MIN_SECRET_LENGTH + 8, "x"); // made-up, not a credential
  const deps = { ...w.deps(net.fetch), cronSecret: secret };
  const two = [createFixtureConnector().connector, createFixtureConnector({ job: "fixture.backfill.daily" }).connector];
  const send = async (body: string | undefined, signed = true, name = "sync-fixture") =>
    await handleSync(
      new Request("https://fn.test/sync-fixture", {
        method: "POST",
        body,
        headers: signed ? { [CRON_SIGNATURE_HEADER]: await cronSignature(secret, Math.floor(Date.now() / 1000), name) } : {},
      }),
      "sync-fixture",
      two,
      deps,
    );
  assertEquals([(await send("{}", false)).status, (await send("{}", true, "dispatch")).status, net.calls.length], [401, 401, 0]);
  assertEquals([(await send(undefined)).status, (await send('{"job":"other"}')).status, w.runs.length], [400, 400, 0]);
  const res = await send('{"job":"fixture.backfill.daily"}');
  const body = await res.json();
  assertEquals([res.status, body.job, body.runs[0].state], [200, "fixture.backfill.daily", "partial"]);
  assert(!JSON.stringify(body).includes(FIXTURE_TOKEN));
});

Deno.test("createSyncStore: the five RPCs, by name; errors carry a code only", async () => {
  const seen: [string, Record<string, unknown>][] = [];
  const answers: Record<string, unknown> = {
    sync_connections: [{ connection_id: CONNECTION, ready: true }],
    sync_start: { state: "started", run_id: "r1", account_ref: null, resume: null },
    sync_secret: FIXTURE_TOKEN,
    sync_progress: true,
    sync_finish: true,
  };
  const db: RpcClient = {
    rpc: (name, args) => {
      seen.push([name, args]);
      return { abortSignal: () => Promise.resolve({ data: answers[name], error: null }) };
    },
  };
  const w = world();
  const [out] = await runConnector(createFixtureConnector().connector, { ...w.deps(fixtureFetch().fetch), store: createSyncStore(db) });
  assertEquals(out.state, "partial");
  assertEquals([...new Set(seen.map(([name]) => name))], ["sync_connections", "sync_start", "sync_secret", "sync_progress", "sync_finish"]);
  assertEquals(seen.at(-1)?.[1].p_status, "partial");
  const broken = createSyncStore({ rpc: () => ({ abortSignal: () => Promise.resolve({ data: null, error: { code: "57014" } }) }) });
  const error = await broken.start(CONNECTION, "x").then(() => null, (e) => e as Error);
  assertEquals(error?.message, "sync_start failed (57014)");
});
