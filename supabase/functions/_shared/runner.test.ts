// deno test (from supabase/functions/_shared). The runner over a fake store that keeps the rules of
// 20261225110000_28_integrations.sql (one running run per connection, a saved place refused when it holds a
// link or the token), and a fixture connector with a fake fetch. No network (G-12). The SQL itself is
// tested in supabase/tests/integrations/*.test.sql.
import { assert, assertEquals } from "@std/assert";
import { CRON_SIGNATURE_HEADER, cronSignature, MIN_SECRET_LENGTH } from "./auth.ts";
import { createCall, lastDays, MAX_ANSWER_BYTES, retryAfter, SyncError } from "./connector.ts";
import { API, createFixtureConnector, FIXTURE_TOKEN, fixtureFetch, PAGES, TARGETS } from "./fixtures/fixture_connector.ts";
import {
  CODES,
  createSyncStore,
  type Finish,
  handleSync,
  liveFromEnv,
  MAX_PAGES,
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
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const WEEK = { from: "2026-12-18", to: "2026-12-24" };
/** A saved place: the round up to `after` was asked at T0, and these are open. Nobody was read before. */
const place = (after: string | null, open: [string, string | null, number][] = []): Resume => ({
  read: null,
  at: new Date(T0).toISOString(),
  after,
  open: open.map(([target, cursor, pages]) => ({ target, since: null, at: new Date(T0).toISOString(), window: WEEK, cursor, pages, waited: false })),
  again: [],
  failed: null,
});
const at = (ms: number) => new Date(ms).toISOString();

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
      const complete = runs.map((x) => x.finish?.completeAt).filter((x) => typeof x === "string").sort().at(-1);
      return Promise.resolve({
        state: "started",
        runId: run.id,
        accountRef: "123",
        resume: run.resume,
        lastComplete: complete ? new Date(complete) : null,
      });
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

Deno.test("out of time: an open account keeps its own window; the next run asks everyone else first", async () => {
  const w = world();
  const f = createFixtureConnector({ targets: TARGETS.slice(1) });
  const net = fixtureFetch();
  // Every page takes 25 s of a 40 s budget. Alpha's share is used after one page, and beta waits: beta's turn.
  w.hook.onProgress = () => (w.clock.t += 25_000);
  const [first] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([first.state, first.error, first.more, first.rows_in], ["partial", "time_limit", true, 3]);
  assertEquals(net.calls, ["alpha/", "beta/"]);
  assertEquals(w.runs[0].resume, place(BETA, [[ALPHA, "p2", 1]]));
  assertEquals([w.runs[0].finish?.upToDate, w.runs[0].finish?.completeAt], [false, null], "alpha is not read: not a good sync");
  // The next day: beta's new day first, then alpha where it was, in the window it was begun with.
  net.calls.length = w.places.length = 0;
  w.clock.t = T0 + DAY;
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls, ["beta/", "alpha/p2"]);
  assertEquals(w.places.at(-1)?.open[0].window, WEEK);
  assertEquals(w.runs[1].finish?.upToDate, false);
  // With time to spare: alpha to its end. Everyone is read up to when alpha was begun, and no later.
  w.hook.onProgress = () => {};
  w.clock.t = T0 + 2 * DAY;
  const [third] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([third.state, w.runs[2].finish?.upToDate, w.runs[2].finish?.completeAt], ["ok", true, at(T0)]);
  assertEquals(f.done.filter((d) => d.target === ALPHA).at(-1)?.outcome, { ok: true, readTo: at(T0) });
  // Then alpha from that day on.
  w.clock.t = T0 + 10 * DAY;
  let seen;
  const read = f.connector.fetchPage;
  f.connector.fetchPage = (ctx, t, window, c) => (t.id === ALPHA && (seen = window), read(ctx, t, window, c));
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([seen, w.runs[3].finish?.completeAt], [{ from: "2026-12-24", to: "2027-01-03" }, at(T0 + 10 * DAY)]);
});

/** Six accounts; account a needs `pages` pages of `ms` each, the others one page of 0.4 s. One run each `every`. */
async function slowAccount(pages: number, ms: number, every: number, runs: number) {
  const w = world();
  const ids = ["a", "b", "c", "d", "e", "f"];
  const f = createFixtureConnector({ targets: ids.map((channel, i) => ({ id: `f2000000-0000-4000-8000-00000000000${i + 1}`, channel })) });
  const net = fixtureFetch((c, p) => {
    w.clock.t += c === "a" ? ms : 400;
    const n = Number(p.slice(1) || 1);
    return { status: 200, body: { data: [], paging: c === "a" && n < pages ? { after: `p${n + 1}` } : {} } };
  });
  const out: { read: string; pages: number; run: Finish }[] = [];
  for (let i = 0; i < runs; i += 1) {
    w.clock.t = T0 + i * every;
    net.calls.length = 0;
    await runConnector(f.connector, w.deps(net.fetch));
    out.push({
      read: [...new Set(net.calls.map((c) => c[0]))].sort().join(""),
      pages: net.calls.filter((c) => c.startsWith("a/")).length,
      run: w.runs[i].finish!,
    });
  }
  return { out, done: f.done, places: w.places, ids: f.connector };
}

Deno.test("one slow account: the others are read in every run, and nothing says the data is good meanwhile", async () => {
  // The re-check's cases (R-1): 20 pages of 14 s, and 90 pages of 2 s, every hour, 9 runs.
  for (const [pages, ms] of [[20, 14_000], [90, 2_000]]) {
    const { out } = await slowAccount(pages, ms, HOUR, 9);
    for (const [hour, { read, run }] of out.entries()) {
      assertEquals([hour, read], [hour, "abcdef"]);
      // Good only up to when account a was begun, and only once it was read to its end.
      if (run.upToDate) assert(run.completeAt !== null && (T0 + hour * HOUR - Date.parse(run.completeAt)) >= 3 * HOUR, `hour ${hour}: ${run.completeAt}`);
      else assertEquals([hour, run.completeAt, run.status], [hour, null, "partial"]);
    }
    assertEquals(out.filter(({ run }) => run.upToDate).length, 1, `${pages} pages end once in 9 runs`);
  }
});

Deno.test("the runs that the database test replays are what the runner reports", async () => {
  // supabase/tests/integrations/02_slow_account.test.sql plays them against the real SQL: one flow, in two halves.
  const { out } = await slowAccount(20, 14_000, HOUR, 9);
  const lines = out.map(({ run }, hour) =>
    `  (${hour}, '${run.status}', ${run.error ? `'${run.error}'` : "null"}, ${run.completeAt ? (Date.parse(run.completeAt) - T0) / HOUR : "null"}, ${run.resume !== null})`
  );
  const sql = await Deno.readTextFile(new URL("../../tests/integrations/02_slow_account.test.sql", import.meta.url));
  assertEquals(sql.match(/-- BEGIN runs\r?\n([^]*?);? *\r?\n-- END runs/)?.[1].replaceAll("\r", ""), lines.join(",\n"));
});

Deno.test("a daily job with an account that never ends: the others every day, never a good sync", async () => {
  const { out, done } = await slowAccount(Infinity, 1_000, DAY, 30);
  assertEquals(out.map((o) => o.read), Array(30).fill("abcdef"));
  assertEquals(out.map((o) => o.run.upToDate), Array(30).fill(false), "also when it has failed at the page limit");
  assertEquals(done.find((d) => !d.outcome.ok)?.outcome, { ok: false, code: "too_many_pages", status: null });
  // The others keep their short window: account a's trouble is a's alone.
  assert(out.every((o) => (o.run.resume?.read ?? null) === null || Date.parse(o.run.resume!.read!) >= T0));
});

Deno.test("more accounts than one run can read: the next run asks the rest first, so everyone has a turn", async () => {
  const w = world();
  const many = Array.from({ length: 25 }, (_, i) => ({ id: `f3000000-0000-4000-8000-0000000000${10 + i}`, channel: `c${i}` }));
  const f = createFixtureConnector({ targets: many });
  const net = fixtureFetch(() => ((w.clock.t += 3_000), { status: 200, body: { data: [], paging: {} } }));
  const last = new Map<string, number>();
  for (let i = 0; i < 12; i += 1) {
    w.clock.t = T0 + i * HOUR;
    net.calls.length = 0;
    await runConnector(f.connector, w.deps(net.fetch));
    for (const c of net.calls) last.set(c, i);
    if (i > 1) assert(many.every((t) => i - (last.get(`${t.channel}/`) ?? -9) <= 2), `run ${i}`);
  }
  // And it is said: a time that moves on, never later than the oldest reading.
  const good = w.runs.map((x) => x.finish!).filter((x) => x.upToDate).map((x) => x.completeAt!);
  assert(good.length >= 4 && T0 + 11 * HOUR - Date.parse(good.at(-1)!) <= 3 * HOUR, good.join());
});

Deno.test("many accounts that need more than one turn: those without room begin again later, and nobody is lost", async () => {
  const w = world();
  const many = Array.from({ length: 15 }, (_, i) => ({ id: `f4000000-0000-4000-8000-0000000000${10 + i}`, channel: `c${i}` }));
  const f = createFixtureConnector({ targets: many });
  const net = fixtureFetch((_c, p) => {
    w.clock.t += 9_000;
    const n = Number(p.slice(1) || 1);
    return { status: 200, body: { data: [], paging: n < 3 ? { after: `p${n + 1}` } : {} } };
  });
  for (let i = 0; i < 40; i += 1) {
    w.clock.t = T0 + i * HOUR;
    await runConnector(f.connector, w.deps(net.fetch));
    assert((w.runs[i].resume as Resume).open.length <= 11 && JSON.stringify(w.runs[i].resume).length < 40_000);
  }
  assertEquals(new Set(f.done.filter((d) => d.outcome.ok).map((d) => d.target)).size, 15);
});

Deno.test("openFirst: more work than one run ends sooner, and a slow account still takes half of the time only", async () => {
  // Eight accounts of 2 pages, 9 s a page: about 150 s of work, a run every 10 minutes.
  const many = Array.from({ length: 8 }, (_, i) => ({ id: `f5000000-0000-4000-8000-00000000001${i}`, channel: `c${i}` }));
  const read = async (openFirst: boolean, endless: boolean) => {
    const w = world();
    const f = createFixtureConnector({ targets: many });
    f.connector.openFirst = openFirst;
    const net = fixtureFetch((c, p) => {
      w.clock.t += 9_000;
      const n = Number(p.slice(1) || 1);
      return { status: 200, body: { data: [], paging: n < 2 || (endless && c === "c0") ? { after: `p${n + 1}` } : {} } };
    });
    let runs = 0;
    for (; runs < 12 && !w.runs.some((r) => r.finish?.upToDate); runs += 1) {
      w.clock.t = T0 + runs * 600_000;
      await runConnector(f.connector, w.deps(net.fetch));
    }
    return { runs, calls: net.calls, done: new Set(f.done.map((d) => d.target)).size };
  };
  const { runs, calls } = await read(true, false);
  assertEquals([runs, new Set(calls.slice(0, 16)).size], [4, 16], "every page once, before anything is read a second time");
  assert(runs < (await read(false, false)).runs, "without it the same work takes longer");
  assertEquals((await read(true, true)).done, 7, "the seven others are read although one never ends");
});

Deno.test("accounts that await access: nothing to read; with one that worked before, or another fault, a failed run", async () => {
  const awaited = TARGETS.map((t) => ({ ...t, awaited: true }));
  const run = async (targets: typeof awaited, status: (channel: string) => number) => {
    const w = world();
    const [out] = await runConnector(createFixtureConnector({ targets }).connector, w.deps(fixtureFetch((c) => ({ status: status(c) })).fetch));
    return [out.state, out.error, w.runs[0].finish?.upToDate, w.runs[0].finish?.completeAt];
  };
  assertEquals(await run(awaited, () => 403), ["partial", "no_accounts", true, null]);
  assertEquals((await run(awaited, (c) => (c === "beta" ? 404 : 403)))[0], "failed");
  assertEquals((await run(awaited.map((t) => ({ ...t, awaited: t.id !== BETA })), () => 403))[0], "failed");
});

Deno.test("after an outage: every day since each account was last read, in one run", async () => {
  const w = world();
  const f = createFixtureConnector();
  await runConnector(f.connector, w.deps(fixtureFetch().fetch));
  // A day later the token is refused at beta. It is replaced 12 days after that.
  w.clock.t = T0 + DAY;
  await runConnector(f.connector, w.deps(fixtureFetch((c) => (c === "beta" ? { status: 401 } : null)).fetch));
  assertEquals([w.runs[1].status, w.runs[1].finish?.connectionStatus, w.runs[1].finish?.upToDate], ["partial", "token_expired", false]);
  w.clock.t = T0 + 13 * DAY;
  const windows: string[] = [];
  const read = f.connector.fetchPage;
  f.connector.fetchPage = (ctx, t, window, c) => (c === null && windows.push(`${t.channel} ${window.from}..${window.to}`), read(ctx, t, window, c));
  const [out] = await runConnector(f.connector, w.deps(fixtureFetch().fetch));
  // Gamma was not asked that day. Beta goes on in its old window, then everyone up to today.
  assertEquals(windows, [
    "gamma 2026-12-24..2027-01-06",
    "beta 2026-12-19..2026-12-25",
    "alpha 2026-12-25..2027-01-06",
    "beta 2026-12-25..2027-01-06",
    "gamma 2026-12-25..2027-01-06",
  ]);
  assertEquals([out.more, out.targets_total, w.runs[2].finish?.completeAt], [false, 3, at(T0 + 13 * DAY)]);
  // Months later the window stays within its limit.
  assertEquals(lastDays(new Date("2026-12-24T09:00:00Z"), 7, new Date("2025-01-01T00:00:00Z")), { from: "2026-09-26", to: "2026-12-24" });
});

Deno.test("a run that died is taken up from its last saved page", async () => {
  const w = world();
  const net = fixtureFetch();
  const f = createFixtureConnector();
  w.runs.push({ id: "run-0", status: "failed", resume: place(ALPHA, [[ALPHA, "p3", 2]]) });
  const [out] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls.slice(0, 3), ["beta/", "gamma/", "alpha/p3"], "alpha goes on; those not asked yet come first");
  // Then a round of its own, while there is time.
  assertEquals([net.calls.length, out.more, out.targets_total], [8, false, 3]);
  // Died after the very last page: that round is complete, and this run has its own.
  w.runs.push({ id: "run-x", status: "failed", resume: place(GAMMA) });
  net.calls.length = 0;
  await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(net.calls.length, 5);
});

Deno.test("a second look that runs out of time leaves the run ok, and says there is more", async () => {
  const w = world();
  const net = fixtureFetch();
  w.runs.push({ id: "run-0", status: "partial", resume: place(BETA) });
  const f = createFixtureConnector({ targets: TARGETS.map((t) => (t.id === GAMMA ? { ...t, channel: "beta" } : t)) });
  w.hook.onProgress = () => (w.clock.t += 25_000);
  const [out] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([out.state, out.error, out.more], ["ok", null, true]);
  assertEquals([w.runs[1].finish?.upToDate, w.runs[1].finish?.completeAt], [true, at(T0)]);
});

Deno.test("a saved page the provider no longer knows: the target is read again from its start, once", async () => {
  const w = world();
  const net = fixtureFetch();
  w.runs.push({ id: "run-0", status: "partial", resume: place(GAMMA, [[ALPHA, "old", 7]]) });
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals(net.calls.slice(0, 5), ["beta/", "gamma/", "alpha/old", "alpha/", "alpha/p2"]);
  assertEquals(out.targets_failed, 0);
  assertEquals(w.places[2].open[0].pages, 8, "the pages read before still count");
  // Refused once, and met again on the way from the start: that is no circle (re-check R-2).
  const again = world();
  let refused = 0;
  const once = fixtureFetch((c, p) => (c === "alpha" && p === "p2" && refused++ === 0 ? { status: 400 } : null));
  again.runs.push({ id: "run-0", status: "partial", resume: place(GAMMA, [[ALPHA, "p2", 1]]) });
  const [fine] = await runConnector(createFixtureConnector().connector, again.deps(once.fetch));
  assertEquals(once.calls.slice(2, 6), ["alpha/p2", "alpha/", "alpha/p2", "alpha/p3"]);
  assertEquals(fine.targets_failed, 0);
});

Deno.test("rate limit: waited out when there is time; else that account waits for the next run and the others go on", async () => {
  const w = world();
  const net = fixtureFetch((_c, _p, n) => (n === 2 ? { status: 429, headers: { "retry-after": "5" } } : null));
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals([out.targets_failed, w.clock.t - T0], [0, 5_000]);
  assertEquals(net.calls.slice(0, 3), ["alpha/", "alpha/p2", "alpha/p2"]);

  // An hour's limit on alpha alone (Meta's are per ad account), day after day.
  const long = world();
  const f = createFixtureConnector();
  const slow = fixtureFetch((c) => (c === "alpha" ? { status: 429, headers: { "retry-after": "3600" } } : null));
  const states: unknown[] = [];
  for (let day = 0; day < 3; day += 1) {
    long.clock.t = T0 + day * DAY;
    slow.calls.length = 0;
    const [run] = await runConnector(f.connector, long.deps(slow.fetch));
    states.push([run.state, run.error, run.more, slow.calls.includes("beta/") && slow.calls.includes("gamma/")]);
  }
  assertEquals(states, Array(3).fill(["partial", "rate_limited", true, true]));
  assertEquals((long.runs[0].resume as Resume).open.map((p) => [p.target, p.cursor, p.waited]), [[ALPHA, null, true]]);
  // Refused again the next day, with no page in between: alpha fails, and begins again the day after.
  assertEquals(f.done.filter((d) => d.target === ALPHA).map((d) => d.outcome.ok), [false]);
  assertEquals(long.runs.map((x) => x.finish?.upToDate), [false, false, false], "alpha is not read");

  // Refused from the first page for everyone: two are enough to know. Nothing was read: not a sync.
  const shut = world();
  const none = fixtureFetch(() => ({ status: 429, headers: { "retry-after": "3600" } }));
  const [stopped] = await runConnector(createFixtureConnector().connector, shut.deps(none.fetch));
  assertEquals([stopped.state, stopped.error, none.calls], ["failed", "rate_limited", ["alpha/", "beta/"]]);
});

Deno.test("a limited account after an outage: none of its days are lost, and the others keep a short window", async () => {
  // Re-check R-3. Everyone was read at T0; beta's limit lasts from day 1 to day 20, longer than the window.
  const w = world();
  const f = createFixtureConnector();
  const windows = new Map<string, string>();
  const read = f.connector.fetchPage;
  f.connector.fetchPage = async (ctx, t, window, c) => {
    const page = await read(ctx, t, window, c);
    windows.set(t.channel, window.from);
    return page;
  };
  await runConnector(f.connector, w.deps(fixtureFetch().fetch));
  for (let day = 1; day <= 20; day += 1) {
    w.clock.t = T0 + day * DAY;
    await runConnector(f.connector, w.deps(fixtureFetch((c) => (c === "beta" ? { status: 429, headers: { "retry-after": "7200" } } : null)).fetch));
    assertEquals([day, w.runs[day].finish?.upToDate], [day, false]);
  }
  assertEquals(windows.get("alpha"), "2027-01-07");
  w.clock.t = T0 + 21 * DAY;
  await runConnector(f.connector, w.deps(fixtureFetch().fetch));
  w.clock.t = T0 + 22 * DAY;
  await runConnector(f.connector, w.deps(fixtureFetch().fetch));
  assertEquals(windows.get("beta"), "2027-01-09");
  const back = w.places.flatMap((p) => p.open).filter((p) => p.target === BETA).map((p) => p.window.from).sort()[0];
  assertEquals([back, w.runs.at(-1)?.finish?.completeAt], ["2026-12-19", at(T0 + 22 * DAY)]);
});

Deno.test("an account that only times out holds up nobody else", async () => {
  const w = world();
  const hang = Object.assign(new Error("x"), { name: "TimeoutError" });
  const net = fixtureFetch((c) => {
    if (c !== "alpha") return null;
    w.clock.t += 15_000;
    return hang;
  });
  const [out] = await runConnector(createFixtureConnector().connector, w.deps(net.fetch));
  assertEquals(net.calls, ["alpha/", "alpha/", "beta/", "gamma/"]);
  assertEquals([out.state, out.error, out.more], ["partial", "timeout", true]);
});

Deno.test("an account that never ends takes its share only, and fails after MAX_PAGES", async () => {
  const w = world();
  const f = createFixtureConnector();
  const net = fixtureFetch((c, p) => {
    w.clock.t += 500;
    return c === "alpha" ? { status: 200, body: { data: [], paging: { after: `p${Number(p.slice(1) || 1) + 1}` } } } : null;
  });
  const [first] = await runConnector(f.connector, w.deps(net.fetch));
  assertEquals([net.calls.includes("beta/"), net.calls.includes("gamma/"), first.error], [true, true, "time_limit"]);
  let runs = 1;
  for (; f.done.every((d) => d.target !== ALPHA) && runs < 40; runs += 1) await runConnector(f.connector, w.deps(net.fetch));
  assertEquals(f.done.find((d) => d.target === ALPHA)?.outcome, { ok: false, code: "too_many_pages", status: null });
  assert(net.calls.filter((c) => c.startsWith("alpha/")).length >= MAX_PAGES && runs < 20);
});

Deno.test("pages that go round, an empty next page, and an answer that is too large", async () => {
  const round = world();
  const circle = fixtureFetch((c, p) => (c === "alpha" ? { status: 200, body: { data: [], paging: { after: p === "p2" ? "p3" : "p2" } } } : null));
  const [out] = await runConnector(createFixtureConnector().connector, round.deps(circle.fetch));
  assertEquals([out.error, out.more, circle.calls], ["page_repeats", true, ["alpha/", "alpha/p2", "alpha/p3", "beta/", "gamma/"]]);

  const empty = world();
  const end = fixtureFetch((c) => (c === "alpha" ? { status: 200, body: { data: [], paging: { after: "" } } } : null));
  await runConnector(createFixtureConnector().connector, empty.deps(end.fetch));
  assertEquals(end.calls, ["alpha/", "beta/", "gamma/"]);

  let sent = 0;
  const flood = () =>
    new ReadableStream<Uint8Array>({
      pull(c) {
        sent += 1;
        c.enqueue(new Uint8Array(1_000_000).fill(32));
      },
    });
  for (const answer of [() => new Response(flood()), () => new Response("{}", { headers: { "content-length": String(MAX_ANSWER_BYTES + 1) } })]) {
    const error = await createCall(() => Promise.resolve(answer()), ["api.fixture.test"])(API).then(() => null, (e) => e as SyncError);
    assertEquals([error?.kind, error?.code], ["target", "too_large"]);
  }
  assert(sent < 12, "it stopped reading");
});

Deno.test("a failed account is not forgotten when the run is also cut", async () => {
  const w = world();
  const limited = fixtureFetch((c) => (c === "alpha" ? { status: 403 } : c === "gamma" ? { status: 429, headers: { "retry-after": "3600" } } : null));
  const [first] = await runConnector(createFixtureConnector().connector, w.deps(limited.fetch));
  assertEquals([first.state, first.error, first.targets_failed, first.more], ["partial", "http_403", 1, true]);
  // The next run asks alpha again, so its failure is still said. Gamma is read now.
  w.clock.t = T0 + HOUR;
  const f = createFixtureConnector();
  const windows: string[] = [];
  const read = f.connector.fetchPage;
  f.connector.fetchPage = (ctx, t, window, c) => (t.id === ALPHA && c === null && windows.push(window.from), read(ctx, t, window, c));
  const [second] = await runConnector(f.connector, w.deps(fixtureFetch((c) => (c === "alpha" ? { status: 403 } : null)).fetch));
  assertEquals([second.state, second.error], ["partial", "http_403"]);
  assertEquals([w.runs[0].finish?.upToDate, w.runs[1].finish?.upToDate], [false, true], "no access is an answer, a limit is not");
  // Access comes back after 20 days: alpha is read from its last day on, not only the last week.
  const old = world();
  await runConnector(f.connector, old.deps(fixtureFetch().fetch));
  for (const day of [1, 20]) {
    old.clock.t = T0 + day * DAY;
    await runConnector(f.connector, old.deps(fixtureFetch((c) => (day === 1 && c === "alpha" ? { status: 403 } : null)).fetch));
  }
  assertEquals(windows.at(-1), "2026-12-24");
  // A round that an earlier run began and this one ends keeps the earlier failure.
  const rest = world();
  rest.runs.push({ id: "run-0", status: "partial", resume: { ...place(BETA), failed: "http_503" } });
  const [third] = await runConnector(createFixtureConnector().connector, rest.deps(fixtureFetch().fetch));
  assertEquals([third.state, third.error], ["partial", "http_503"]);
});

Deno.test("no accounts at all is said, and is not a full success; when every account fails nothing is complete", async () => {
  const w = world();
  const [out] = await runConnector(createFixtureConnector({ targets: [] }).connector, w.deps(fixtureFetch().fetch));
  assertEquals([out.state, out.error, out.targets_total, w.runs[0].finish?.completeAt], ["partial", "no_accounts", 0, null]);
  const all = world();
  await runConnector(createFixtureConnector().connector, all.deps(fixtureFetch(() => ({ status: 403 })).fetch));
  assertEquals([all.runs[0].status, (all.runs[0].resume as Resume).again.map((p) => p.since)], ["failed", [null, null, null]]);
});

Deno.test("the token goes to the connector's own hosts and nowhere else", async () => {
  const asked: string[] = [];
  const call = createCall((url) => {
    asked.push(url);
    return Promise.resolve(new Response("{}"));
  }, ["api.fixture.test"]);
  const code = (url: string) => call(url).then(() => "ok", (e) => (e as SyncError).code);
  for (const url of [
    "https://evil.test/x",
    "https://api.fixture.test@evil.test/x",
    "https://user:pass@api.fixture.test/x",
    "https://api.fixture.test:8443/x",
    "https://api.fixture.test.evil.test/x",
    "https://sub.api.fixture.test/x",
    "https://169.254.169.254/latest",
    "https://localhost/x",
    "https:\\\\evil.test\\@api.fixture.test/",
    new URL("//evil.test/x", API).href,
    "//api.fixture.test/x",
    "/x",
    "",
  ]) {
    assertEquals([url, await code(url)], [url, "host_not_allowed"]);
  }
  assertEquals([await code("http://api.fixture.test/"), await code("file:///etc/x")], ["not_https", "not_https"]);
  assertEquals(asked, []);
  assertEquals([await code(`${API}/a?b=//evil.test`), await code("https://API.fixture.test:443/a")], ["ok", "ok"]);
  assertEquals(asked, [`${API}/a?b=//evil.test`, "https://api.fixture.test/a"]);
  // A connector that puts the cursor into the address, or asks elsewhere: refused, and nothing is sent.
  const w = world();
  const net = fixtureFetch();
  const bad = createFixtureConnector();
  bad.connector.fetchPage = async (ctx, _t, _w, cursor) => {
    await ctx.call(new URL(cursor ?? "https://evil.test/", API).href, { headers: { Authorization: `Bearer ${ctx.secret.reveal()}` } });
    return { records: [], next: null };
  };
  assertEquals([(await runConnector(bad.connector, w.deps(net.fetch)))[0].error, net.calls], ["host_not_allowed", []]);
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
    ["//evil.test/x", "unsafe_cursor"],
    [" \\\\evil.test", "unsafe_cursor"],
    ["a\nb", "unsafe_cursor"],
    ["c".repeat(2001), "unsafe_cursor"],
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
  // The shape of a Google client file: the secret is one level down.
  const nested = new Secret(JSON.stringify({ installed: { client_secret: "Client-Fixture-02", uris: ["Listed-Fixture-03"] } }));
  assertEquals(["Client-Fixture-02", "Listed-Fixture-03", "installed"].map((x) => nested.appearsIn(`a ${x}`)), [true, true, false]);
});

Deno.test("codes, places, windows and Retry-After", async () => {
  assertEquals(["http_429", "graph.190", "Has Text", "https://x", "a".repeat(90)].map((c) => safeCode(c)), [
    "http_429",
    "graph.190",
    "unspecified_error",
    "unspecified_error",
    "unspecified_error",
  ]);
  // An account, a brand or a name is no code.
  assertEquals(["act_1234567890", "brand_acme_foods.no_access", "graph.1234567890", "google.permission_denied"].map((c) => safeCode(c)), Array(4).fill("unspecified_error"));
  const good: Resume = { ...place(ALPHA, [[ALPHA, "p2", 1]]), again: [{ target: BETA, since: at(T0), why: "lost" }] };
  assertEquals(parseResume(good), good);
  const [open] = good.open;
  for (const bad of [
    null,
    { ...good, at: "x" },
    { ...good, read: "x" },
    { ...good, open: null },
    { ...good, open: [{ ...open, window: { from: "x", to: "y" } }] },
    { ...good, open: [{ ...open, window: null }] },
    { ...good, open: [{ target: 1 }] },
    { ...good, again: [{ target: BETA }] },
  ]) {
    assertEquals(parseResume(bad), null);
  }
  // 20:00 UTC is already the next day in India.
  assertEquals(lastDays(new Date("2026-12-24T20:00:00Z"), 7), { from: "2026-12-19", to: "2026-12-25" });
  assertEquals(retryAfter(new Headers({ "retry-after": "Thu, 24 Dec 2026 09:00:30 GMT" }), T0), 30_000);
  assertEquals(retryAfter(new Headers(), T0), undefined);
  const call = createCall(() => Promise.resolve(new Response("<html>", { status: 200 })), ["api.fixture.test"]);
  for (const [url, code] of [["http://api.fixture.test/", "not_https"], [API, "bad_json"]]) {
    const error = await call(url).then(() => null, (e) => e as SyncError);
    assertEquals(error?.code, code);
  }
});

Deno.test("the codes that may be stored are the database's list", async () => {
  const sql = await Deno.readTextFile(new URL("../../migrations/20261225110000_28_integrations.sql", import.meta.url));
  assertEquals(sql.match(/any \('\{(token_missing[a-z_,]+)\}'/)?.[1].split(","), [...CODES]);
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
    sync_start: { state: "started", run_id: "r1", account_ref: null, resume: null, last_complete_at: "2026-12-10T09:00:00+00:00" },
    sync_secret: FIXTURE_TOKEN,
    sync_progress: true,
    sync_finish: true,
  };
  const db: RpcClient = {
    rpc: (name, args) => {
      seen.push([name, structuredClone(args)]);
      return { abortSignal: () => Promise.resolve({ data: answers[name], error: null }) };
    },
  };
  const w = world();
  const [out] = await runConnector(createFixtureConnector().connector, { ...w.deps(fixtureFetch().fetch), store: createSyncStore(db) });
  assertEquals(out.state, "partial");
  assertEquals([...new Set(seen.map(([name]) => name))], ["sync_connections", "sync_start", "sync_secret", "sync_progress", "sync_finish"]);
  const last = seen.at(-1)![1];
  assertEquals([last.p_status, last.p_up_to_date, last.p_complete_at], ["partial", true, at(T0)]);
  // The last complete run reached the window.
  assertEquals((seen.find(([name]) => name === "sync_progress")![1].p_resume as Resume).open[0].window, { from: "2026-12-10", to: "2026-12-24" });
  const broken = createSyncStore({ rpc: () => ({ abortSignal: () => Promise.resolve({ data: null, error: { code: "57014" } }) }) });
  const error = await broken.start(CONNECTION, "x").then(() => null, (e) => e as Error);
  assertEquals(error?.message, "sync_start failed (57014)");
});
