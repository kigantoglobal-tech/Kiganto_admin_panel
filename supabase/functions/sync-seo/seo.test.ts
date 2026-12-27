// deno test (from supabase/functions/sync-seo). The two SEO connectors on the real runner, over a made-up Google
// (fixtures.ts) and an in-memory store. No network (G-12). The SQL is tested in
// supabase/tests/integrations/06_seo_sync.test.sql, with the rows that the last test here compares.
import { assert, assertEquals } from "@std/assert";
import type { TargetOutcome } from "../_shared/connector.ts";
import { type Finish, handleSync, type Resume, type RpcClient, runConnector, type SyncStore } from "../_shared/runner.ts";
import { Secret } from "../_shared/vault.ts";
import { ACCESS_TOKEN, type Answer, type Asked, fakeGoogle, keyFile, SITE, VISITS } from "./fixtures.ts";
import {
  createAnalytics,
  createSearchConsole,
  createSeoStore,
  GA4_SCOPE,
  GSC_SCOPE,
  hostPattern,
  keywordBatch,
  keywordPattern,
  refusal,
  type Row,
  type SeoProvider,
  type SeoStore,
  type SeoTarget,
  todayIn,
} from "./seo.ts";

/** 02:33 on 25 December in India: still the 24th in New York, where the GA4 properties are. */
const T0 = Date.parse("2026-12-24T21:03:00Z");
const DAY = 86_400_000;

function world(provider: SeoProvider, targets: SeoTarget[], lastRead: number | null = T0 - DAY) {
  const clock = { t: T0 };
  const kept: string[] = [];
  const finished: Finish[] = [];
  const writes: { site: string; rows: Row[] }[] = [];
  /** By their natural keys. */
  const rows = new Map<string, Row>();
  const done: { site: string; outcome: TargetOutcome }[] = [];
  let resume: Resume | null = null;
  let complete = lastRead === null ? null : new Date(lastRead).toISOString();
  const seo: SeoStore = {
    targets: () => Promise.resolve(structuredClone(targets)),
    write: (site, batch) => {
      writes.push({ site: site.id, rows: structuredClone(batch) });
      for (const r of batch) rows.set([site.id, r.kind, r.date ?? r.keyword].join("/"), r);
      return Promise.resolve(batch.length);
    },
    done: (site, outcome) => {
      done.push({ site: site.id, outcome });
      return Promise.resolve();
    },
  };
  const make = provider === "ga4" ? createAnalytics : createSearchConsole;
  const run = async (google: ReturnType<typeof fakeGoogle>, options: { secret?: string; budgetMs?: number } = {}) => {
    const secret = options.secret ?? (await keyFile()).secret;
    const store: SyncStore = {
      connections: () => Promise.resolve([{ id: "c1", ready: true }]),
      start: () => Promise.resolve({ state: "started", runId: "r1", accountRef: null, resume, lastComplete: complete ? new Date(complete) : null }),
      secret: () => Promise.resolve(new Secret(secret)),
      progress: (_id, counts, place) => {
        kept.push(JSON.stringify([counts, place]));
        resume = structuredClone(place);
        return Promise.resolve(true);
      },
      finish: (_id, result) => {
        kept.push(JSON.stringify(result));
        finished.push(result);
        resume = structuredClone(result.resume);
        complete = result.completeAt ?? complete;
        return Promise.resolve(true);
      },
    };
    // deno-lint-ignore no-explicit-any
    const [out] = await runConnector(make(seo, () => clock.t) as any, {
      store,
      fetch: google.fetch,
      live: true,
      log: (line) => kept.push(line),
      now: () => clock.t,
      sleep: (ms) => {
        clock.t += ms;
        return Promise.resolve();
      },
      budgetMs: options.budgetMs,
    });
    return out;
  };
  return { clock, kept, finished, writes, rows, done, run };
}
const about = (asked: Asked[], what: string) => asked.filter((a) => a.about === what);

Deno.test("Search Console: final days as Google sends them, and no row for a day without one", async () => {
  const google = fakeGoogle();
  const w = world("search_console", [SITE.tea, SITE.shoes]);
  assertEquals((await w.run(google)).state, "ok");
  const [days] = about(google.asked, SITE.tea.property);
  assertEquals(days.body, { startDate: "2026-12-12", endDate: "2026-12-25", type: "web", dataState: "final", dimensions: ["date"], rowLimit: 1000 });
  assertEquals(w.writes[0].rows.map((r) => [r.date, r.clicks, r.impressions, r.position]), [
    ["2026-12-18", 40, 1000, 8.123456],
    ["2026-12-19", 42, 1100, 7.9],
    ["2026-12-21", 55, 1200, 6.5],
    // Seen and not clicked: a real 0.
    ["2026-12-22", 0, 12, 21],
  ]);
  assert(!w.rows.has(`${SITE.tea.id}/day/2026-12-20`));
  assert(!w.rows.has(`${SITE.tea.id}/day/2026-12-23`));
  assertEquals(w.rows.get(`${SITE.shoes.id}/day/2026-12-22`)?.clicks, 7);
});

Deno.test("keywords: the 7 days up to the last one with numbers, whole searches only, and one that was not seen is left alone", async () => {
  const google = fakeGoogle();
  const w = world("search_console", [{ ...SITE.tea, keywords: ["assam tea", "never searched", "tea (loose) 1kg"] }]);
  await w.run(google);
  const [, query] = about(google.asked, SITE.tea.property);
  assertEquals([query.body.startDate, query.body.endDate, query.body.dimensions], ["2026-12-16", "2026-12-22", ["query"]]);
  assertEquals(query.body.dimensionFilterGroups[0].filters[0], {
    dimension: "query",
    operator: "includingRegex",
    expression: "^(assam tea|never searched|tea \\(loose\\) 1kg)$",
  });
  assertEquals(w.writes[1].rows, [
    { kind: "keyword", keyword: "assam tea", position: 2.96, checked_on: "2026-12-22" },
    { kind: "keyword", keyword: "tea (loose) 1kg", position: 11.4, checked_on: "2026-12-22" },
  ]);
  // Nothing in the days: no last day, so no question about keywords.
  const quiet = fakeGoogle((a) => (a.host === "www.googleapis.com" ? { status: 200, body: {} } : null));
  const e = world("search_console", [SITE.tea]);
  assertEquals((await e.run(quiet)).state, "ok");
  assertEquals([about(quiet.asked, SITE.tea.property).length, e.writes.length], [1, 0]);
});

Deno.test("many keywords: several questions, each within Google's limit, every keyword in one of them", async () => {
  const many = Array.from({ length: 300 }, (_, i) => `${"चाय ".repeat(8)}${i}`);
  const batches: string[][] = [];
  for (let at = 0; at < many.length; at += batches.at(-1)!.length) batches.push(keywordBatch(many, at));
  assert(batches.length > 1);
  assertEquals(batches.flat(), many);
  for (const b of batches) assert(new TextEncoder().encode(keywordPattern(b)).length <= 4096);
  assertEquals(keywordBatch(many, 300), []);
  const google = fakeGoogle();
  const w = world("search_console", [{ ...SITE.tea, keywords: many }]);
  assertEquals((await w.run(google)).state, "ok");
  assertEquals(about(google.asked, SITE.tea.property).length, 1 + batches.length);
});

Deno.test("Google Analytics: organic sessions and key events, without the running day", async () => {
  const google = fakeGoogle();
  const w = world("ga4", [VISITS.tea]);
  assertEquals((await w.run(google)).state, "ok");
  const [ask] = about(google.asked, VISITS.tea.property);
  assertEquals(ask.body, {
    dateRanges: [{ startDate: "2026-12-12", endDate: "2026-12-25" }],
    dimensions: [{ name: "date" }],
    metrics: [{ name: "sessions" }, { name: "keyEvents" }],
    dimensionFilter: {
      andGroup: {
        expressions: [
          { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } } },
          { filter: { fieldName: "hostName", stringFilter: { matchType: "FULL_REGEXP", value: "^(.+\\.)?example-tea\\.test$" } } },
        ],
      },
    },
    keepEmptyRows: false,
    limit: "1000",
  });
  assertEquals(w.writes[0].rows, [
    { kind: "day", date: "2026-12-21", sessions: 61, key_events: 2 },
    { kind: "day", date: "2026-12-22", sessions: 58, key_events: 1.5 },
    { kind: "day", date: "2026-12-23", sessions: 70, key_events: 0 },
  ]);
  assertEquals([todayIn(T0, "America/New_York"), todayIn(T0, "Asia/Kolkata"), todayIn(T0, "Mars/Base"), todayIn(T0, undefined)], [
    "2026-12-24",
    "2026-12-25",
    "2026-12-25",
    "2026-12-25",
  ]);
});

Deno.test("another client's GA4 number gives no data, not their visits", async () => {
  const google = fakeGoogle();
  const w = world("ga4", [{ ...VISITS.shoes, property: VISITS.tea.property }]);
  assertEquals((await w.run(google)).state, "ok");
  assertEquals(w.rows.size, 0);
  const own = new RegExp(hostPattern("example.com"));
  assertEquals(["example.com", "www.example.com", "notexample.com", "example.com.evil.test", "examplexcom"].map((h) => own.test(h)), [true, true, false, false, false]);
});

Deno.test("only websites we still wait for: no failed run and nothing late; one that was read before is a failure", async () => {
  for (const [provider, { closed, tea }] of [["search_console", SITE], ["ga4", VISITS]] as const) {
    const w = world(provider, [{ ...closed, isNew: true, awaited: true }], null);
    const out = await w.run(fakeGoogle());
    assertEquals([out.state, out.error, w.finished[0].upToDate, w.finished[0].completeAt], ["partial", "no_accounts", true, null]);
    assertEquals(w.done[0].outcome, { ok: false, code: "http_403", status: "access_removed" });
    assertEquals((await world(provider, [closed]).run(fakeGoogle())).state, "failed");
    const both = world(provider, [{ ...closed, isNew: true, awaited: true }, { ...tea, isNew: true, awaited: true }], null);
    assertEquals([(await both.run(fakeGoogle())).state, both.finished[0].completeAt !== null], ["partial", true]);
  }
});

Deno.test("60 websites with 50 keywords, 1.2 s a request: a night of 18 runs reads everyone", async () => {
  const sites: SeoTarget[] = Array.from({ length: 60 }, (_, i) => ({
    ...SITE.tea,
    id: `5e000000-0000-4000-8000-${String(i + 100).padStart(12, "0")}`,
    keywords: Array.from({ length: 50 }, (_, k) => `assam tea ${k}`),
  }));
  const w = world("search_console", sites);
  const google = fakeGoogle();
  const slow = { ...google, fetch: ((input, init) => ((w.clock.t += 1200), google.fetch(input, init))) as typeof google.fetch };
  const good: (string | null)[] = [];
  for (let n = 0; n < 18; n += 1) {
    w.clock.t = T0 + n * 600_000;
    await w.run(slow);
    good.push(w.finished[n].completeAt);
  }
  assert(good.slice(0, 6).some((t) => t !== null && Date.parse(t) >= T0), "everyone is read within the first hour");
});

Deno.test("the window: 480 days for a new property, back to the last read after an outage, and the same run twice is the same rows", async () => {
  const first = fakeGoogle();
  const w = world("search_console", [{ ...SITE.tea, isNew: true }], null);
  await w.run(first);
  assertEquals(about(first.asked, SITE.tea.property)[0].body.startDate, "2025-09-02");
  assertEquals(w.rows.get(`${SITE.tea.id}/day/2025-09-10`)?.clicks, 3);
  const before = JSON.stringify([...w.rows]);
  const again = fakeGoogle();
  await w.run(again);
  assertEquals(JSON.stringify([...w.rows]), before);

  const late = fakeGoogle();
  await world("ga4", [VISITS.tea], T0 - 30 * DAY).run(late);
  assertEquals(late.asked[1].body.dateRanges[0].startDate, "2026-11-25");
});

Deno.test("sign-in: one signed request per run, read-only scope, and neither key nor token is kept anywhere", async () => {
  for (const [provider, scope, targets] of [["search_console", GSC_SCOPE, SITE], ["ga4", GA4_SCOPE, VISITS]] as const) {
    const google = fakeGoogle();
    const w = world(provider, [targets.tea, targets.shoes]);
    await w.run(google);
    assertEquals(about(google.asked, "token").length, 1);
    const [claim] = google.claims;
    assertEquals([claim.scope, claim.aud, claim.sub, Number(claim.exp) - Number(claim.iat)], [scope, "https://oauth2.googleapis.com/token", undefined, 3600]);
    assert(String(claim.scope).endsWith(".readonly"));
    const { secret } = await keyFile();
    const all = w.kept.join("\n") + JSON.stringify([w.finished, w.writes, w.done]);
    for (const text of [ACCESS_TOKEN, "PRIVATE KEY", "gserviceaccount", JSON.parse(secret).private_key.slice(40, 80)]) assert(!all.includes(text));
  }
});

Deno.test("a key that was removed, or a secret that is no key file: the run stops and the connection says so", async () => {
  for (const status of [400, 401]) {
    const google = fakeGoogle((a) => (a.about === "token" ? { status, body: { error: "invalid_grant", error_description: "secret text" } } : null));
    const w = world("search_console", [SITE.tea, SITE.shoes]);
    assertEquals(await w.run(google).then((o) => [o.state, o.error]), ["failed", `http_${status}`]);
    assertEquals([w.finished[0].connectionStatus, google.asked.length, w.done.length], ["token_expired", 1, 0]);
  }
  for (const secret of ["not a key file", '{"client_email":"a@example.test","private_key":"-----BEGIN PRIVATE KEY-----\\nAAAA\\n-----END PRIVATE KEY-----"}']) {
    const google = fakeGoogle();
    assertEquals((await world("ga4", [VISITS.tea]).run(google, { secret })).error, "token_missing");
    assertEquals(google.asked.length, 0);
  }
});

Deno.test("one property without access is marked alone; the others are read", async () => {
  for (const [provider, targets] of [["search_console", SITE], ["ga4", VISITS]] as const) {
    const google = fakeGoogle();
    const w = world(provider, [targets.closed, targets.tea, targets.shoes]);
    const out = await w.run(google);
    assertEquals([out.state, out.error, out.targets_failed], ["partial", "http_403", 1]);
    assertEquals(new Set(w.writes.map((x) => x.site)), new Set([targets.tea.id, targets.shoes.id]));
    assertEquals(w.done.find((d) => d.site === targets.closed.id)?.outcome, { ok: false, code: "http_403", status: "access_removed" });
    // Without access is not "late": the others are up to date.
    assert(w.finished[0].completeAt !== null);
    assert(!w.kept.join().includes("secret text"));
  }
});

Deno.test("403 for a limit waits; 403 for an API that is off stops the run; a server error is tried again", async () => {
  const reason = (r: string): Answer => ({ status: 403, body: { error: { code: 403, errors: [{ reason: r }] } } });
  let n = 0;
  const limited = fakeGoogle((a) => (a.about === SITE.shoes.property && (n += 1) <= 2 ? reason("quotaExceeded") : null));
  const w = world("search_console", [SITE.shoes]);
  assertEquals((await w.run(limited)).state, "ok");
  assertEquals([w.clock.t - T0, w.rows.size], [3000, 1]);

  const off = fakeGoogle((a) => (a.about === "token" ? null : { status: 403, body: { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } } }));
  const x = world("ga4", [VISITS.tea, VISITS.shoes]);
  assertEquals((await x.run(off)).error, "http_403");
  assertEquals([x.finished[0].connectionStatus, off.asked.length], ["access_removed", 2]);

  let m = 0;
  const shaky = fakeGoogle((a) => (a.about === "token" && (m += 1) === 1 ? { status: 503 } : null));
  assertEquals((await world("ga4", [VISITS.tea]).run(shaky)).state, "ok");
  assertEquals(m, 2);
  assertEquals([refusal(404, null, new Headers())?.status, refusal(403, null, new Headers())], ["access_removed", null]);
});

Deno.test("a run that is cut goes on with the keywords, and a list that became shorter ends", async () => {
  const google = fakeGoogle();
  const w = world("search_console", [SITE.tea]);
  const slow = { ...google, fetch: ((input, init) => ((w.clock.t += 15_000), google.fetch(input, init))) as typeof google.fetch };
  assertEquals((await w.run(slow, { budgetMs: 20_000 })).state, "partial");
  assertEquals(w.finished[0].resume?.open[0].cursor, "keywords 2026-12-22 0");
  assertEquals([...w.rows.keys()].filter((k) => k.includes("/keyword/")).length, 0);
  await w.run(google);
  assertEquals([...w.rows.keys()].filter((k) => k.includes("/keyword/")).length, 2);
  const c = createSearchConsole({} as SeoStore);
  const ctx = { secret: new Secret("x"), accountRef: null, call: () => Promise.reject(new Error("asked")) };
  assertEquals(await c.fetchPage(ctx, SITE.shoes, { from: "2026-12-12", to: "2026-12-25" }, "keywords 2026-12-22 5"), { records: [], next: null });
});

Deno.test("an answer that is not what was asked for is counted, never stored as something else", async () => {
  const good = { keys: ["2026-12-22"], clicks: 1, impressions: 2, position: 1 };
  const odd = [good, { ...good, keys: ["2027-01-01"] }, { ...good, clicks: "n/a" }, { ...good, clicks: null }, { ...good, position: 0 }, { ...good, clicks: 1.5 }, { ...good, impressions: -1 }, { keys: null }];
  const google = fakeGoogle((a) => (a.host === "www.googleapis.com" ? { status: 200, body: { rows: odd } } : null));
  const w = world("search_console", [SITE.shoes]);
  const out = await w.run(google);
  assertEquals([out.state, out.error, out.rows_upserted, out.rows_failed], ["partial", "unusable_rows", 1, 7]);

  const renamed = fakeGoogle((a) =>
    a.about === "token" ? null : { status: 200, body: { metricHeaders: [{ name: "sessions" }], rows: [{ dimensionValues: [{ value: "20261222" }], metricValues: [{ value: "5" }] }] } }
  );
  assertEquals((await world("ga4", [VISITS.tea]).run(renamed)).error, "bad_json");
});

Deno.test("the database calls: names, arguments, and no text of an error", async () => {
  const calls: [string, unknown][] = [];
  let error: { code?: string } | null = null;
  const db: RpcClient = {
    rpc: (name, args) => {
      calls.push([name, args]);
      const data = name === "seo_sync_targets" ? [{ site_id: SITE.tea.id, property: SITE.tea.property, domain: SITE.tea.domain, is_new: true, awaited: true, keywords: ["assam tea"] }] : 4;
      return { abortSignal: () => Promise.resolve({ data: error ? null : data, error }) };
    },
  };
  const store = createSeoStore(db, "search_console");
  assertEquals(await store.targets(), [{ id: SITE.tea.id, property: SITE.tea.property, domain: SITE.tea.domain, isNew: true, awaited: true, keywords: ["assam tea"] }]);
  assertEquals(await store.write(SITE.tea, [{ kind: "day" }]), 4);
  await store.done(SITE.tea, { ok: true, readTo: "2026-12-24T21:03:00Z" });
  await store.done(SITE.tea, { ok: false, code: "http_403", status: "access_removed" });
  const site = { p_provider: "search_console", p_site_id: SITE.tea.id, p_property: SITE.tea.property, p_domain: SITE.tea.domain };
  assertEquals(calls, [
    ["seo_sync_targets", { p_provider: "search_console" }],
    ["seo_sync_write", { ...site, p_rows: [{ kind: "day" }] }],
    ["seo_sync_done", { ...site, p_read_to: "2026-12-24T21:03:00Z", p_error: null }],
    ["seo_sync_done", { ...site, p_read_to: null, p_error: "http_403" }],
  ]);
  error = { code: "22023" };
  const message = await store.write(SITE.tea, []).catch((e: Error) => e.message);
  assertEquals(message, "seo_sync_write failed (22023)");
});

Deno.test("only the signed cron call gets in, and LIVE_CALLS off calls nothing", async () => {
  const google = fakeGoogle();
  const refused = await handleSync(new Request("https://x.test/sync-seo", { method: "POST", body: '{"job":"gsc.search.daily"}' }), "sync-seo", [], {
    store: {} as SyncStore,
    fetch: google.fetch,
    live: true,
    log: () => {},
    cronSecret: "s".repeat(40),
  });
  assertEquals(refused.status, 401);
  for (const connector of [createSearchConsole({} as SeoStore), createAnalytics({} as SeoStore)]) {
    // deno-lint-ignore no-explicit-any
    assertEquals(await runConnector(connector as any, { store: {} as SyncStore, fetch: google.fetch, live: false, log: () => {} }), [{ state: "live_off" }]);
  }
  assertEquals(google.asked.length, 0);
});

Deno.test("the rows that the database test writes are what the connectors send", async () => {
  // supabase/tests/integrations/06_seo_sync.test.sql plays them against the real SQL: one flow, in two halves.
  const lines: string[] = [];
  for (const [provider, target] of [["search_console", SITE.tea], ["ga4", VISITS.tea]] as const) {
    const w = world(provider, [target]);
    await w.run(fakeGoogle());
    w.writes.forEach(({ rows }, i) => lines.push(`  ('${provider}', ${i + 1}, $j$${JSON.stringify(rows)}$j$)`));
  }
  const sql = await Deno.readTextFile(new URL("../../tests/integrations/06_seo_sync.test.sql", import.meta.url));
  assertEquals(sql.match(/-- BEGIN rows\r?\n([^]*?);\r?\n-- END rows/)?.[1].replaceAll("\r", ""), lines.join(",\n"));
});
