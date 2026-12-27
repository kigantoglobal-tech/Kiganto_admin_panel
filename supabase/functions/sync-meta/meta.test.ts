// deno test (from supabase/functions/sync-meta). The Meta connector on the real runner, over a made-up Graph API
// (fixtures.ts) and an in-memory store. No network (G-12). The SQL is tested in
// supabase/tests/integrations/03_ads_sync.test.sql, with the rows that the last test here compares.
import { assert, assertEquals } from "@std/assert";
import type { TargetOutcome } from "../_shared/connector.ts";
import { type Finish, handleSync, MAX_CURSOR, type Resume, type RpcClient, runConnector, type SyncStore } from "../_shared/runner.ts";
import { Secret } from "../_shared/vault.ts";
import { ACCOUNT, type Answer, type Asked, fakeGraph, FIXTURES, refusal, TOKEN } from "./fixtures.ts";
import {
  accountStatus,
  accountWindow,
  ADS_PER_PAGE,
  conversions,
  createAdsStore,
  createMetaConnectors,
  creativeFormat,
  dayIn,
  GRAPH_VERSION,
  type MetaTarget,
  pauseFor,
  type Row,
  scaled,
} from "./meta.ts";

/** 14:30 on 24 December in India, 01:00 the same day in Los Angeles. */
const T0 = Date.parse("2026-12-24T09:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const { rupee, dollar, closed } = ACCOUNT;

function world(entered: MetaTarget[], lastRead: number | null = null) {
  const targets = structuredClone(entered);
  const clock = { t: T0 };
  const lines: string[] = [];
  const stored: string[] = [];
  const finished: Finish[] = [];
  /** What each write carried, and the rows by their natural keys. */
  const writes: { account: string; rows: Row[] }[] = [];
  const rows = new Map<string, Row>();
  const done: { account: string; outcome: TargetOutcome }[] = [];
  const refused: string[] = [];
  let resume: Resume | null = null;
  let complete = lastRead === null ? null : new Date(lastRead).toISOString();
  const store: SyncStore = {
    connections: () => Promise.resolve([{ id: "c1", ready: true }]),
    start: () =>
      Promise.resolve({ state: "started", runId: "r1", accountRef: null, resume, lastComplete: complete ? new Date(complete) : null }),
    secret: () => Promise.resolve(new Secret(TOKEN)),
    progress: (_id, counts, place) => {
      stored.push(JSON.stringify([counts, place]));
      resume = structuredClone(place);
      return Promise.resolve(true);
    },
    finish: (_id, result) => {
      stored.push(JSON.stringify(result));
      finished.push(result);
      resume = structuredClone(result.resume);
      complete = result.completeAt ?? complete;
      return Promise.resolve(true);
    },
  };
  const ads = {
    targets: () => Promise.resolve(structuredClone(targets)),
    write: (account: string, batch: Row[]) => {
      writes.push({ account, rows: structuredClone(batch) });
      for (const r of batch) rows.set([account, r.kind, r.date ?? r.at ?? r.id ?? "", r.campaign ?? ""].join("/"), r);
      return Promise.resolve(batch.length);
    },
    done: (account: string, outcome: TargetOutcome, historyRead: boolean) => {
      done.push({ account, outcome });
      // As public.ads_sync_done and ads_sync_targets do.
      const target = targets.find((t) => t.id === account)!;
      if (outcome.ok) target.awaited = false;
      if (outcome.ok && historyRead) target.isNew = false;
      return Promise.resolve();
    },
    tokenRefused: (code: string) => {
      refused.push(code);
      return Promise.resolve();
    },
  };
  const [hourly, daily] = createMetaConnectors(ads, () => clock.t);
  const run = async (job: "hourly" | "daily", graph: ReturnType<typeof fakeGraph>) => {
    const [out] = await runConnector(job === "hourly" ? hourly : daily, {
      store,
      fetch: graph.fetch,
      live: true,
      log: (line) => lines.push(line),
      now: () => clock.t,
      sleep: (ms) => {
        clock.t += ms;
        return Promise.resolve();
      },
    });
    return out;
  };
  const row = (account: MetaTarget, kind: Row["kind"], key = "", campaign = "") => rows.get([account.id, kind, key, campaign].join("/"));
  return { clock, lines, stored, finished, writes, rows, done, refused, run, row };
}
const query = (asked: Asked) => Object.fromEntries(asked.url.searchParams);
const range = (asked: Asked) => JSON.parse(query(asked).time_range ?? "null");
const say = (a: Answer | null) => () => a;

Deno.test("money: rupees as text to whole paise, half up, never through a float; anything else is refused", () => {
  assertEquals(
    ["1234.56", "0.005", "0.004", "1000.255", "8999.755", "90071992547409.93", "-1.005", 7, "0"].map((v) => scaled(v, 2)),
    [123456n, 1n, 0n, 100026n, 899976n, 9007199254740993n, -101n, 700n, 0n],
  );
  for (const bad of ["", "1,234", "1e3", "abc", undefined, null, NaN]) {
    let threw = false;
    try {
      scaled(bad, 2);
    } catch {
      threw = true;
    }
    assert(threw, `${bad} is not a number`);
  }
});

Deno.test("conversions: 7-day click plus 1-day view of the first type in the list, never Meta's own value", () => {
  const a = (action_type: string, more: object) => ({ action_type, value: "99", ...more });
  const both = [a("purchase", { "7d_click": "3", "1d_view": "1" }), a("omni_purchase", { "7d_click": "5", "1d_view": "0.5" })];
  assertEquals(conversions(both, ["omni_purchase", "purchase"]), 550n);
  assertEquals(conversions(both, ["lead"]), 0n, "not in the list: it did not happen");
  assertEquals(conversions(undefined, ["lead"]), 0n);
  assertEquals(conversions([a("lead", { "28d_click": "4" }), a("link_click", { "7d_click": "1" })], ["lead"]), 0n, "outside our windows");
  assertEquals(conversions([a("lead", {})], ["lead"]), null, "none of our windows in the whole answer: not known, not 0");
});

Deno.test("account_status and disable_reason to the panel's status", () => {
  assertEquals(
    [[1, 0], [2, 3], [2, 1], [3, 0], [7, 0], [8, 0], [9, 0], [100, 0], [101, 0], [undefined, undefined]].map(([s, r]) => accountStatus(s, r)),
    ["connected", "payment_issue", "disconnected", ...Array(4).fill("payment_issue"), "disconnected", "disconnected", "connected"],
  );
});

Deno.test("creative formats: only what Meta says for certain", () => {
  const spec = (object_story_spec: object, more = {}) => creativeFormat({ object_type: "SHARE", object_story_spec, ...more });
  assertEquals(
    [
      spec({ link_data: { child_attachments: [{}] } }),
      spec({ link_data: { collection_thumbnails: [{}] } }),
      spec({ video_data: { video_id: "1" } }),
      spec({ link_data: { image_hash: "x" } }),
      spec({ text_data: {} }),
      spec({}, { object_type: "PHOTO" }),
      spec({}),
    ],
    ["carousel", "collection", "video", "static", "text", "static", null],
  );
});

Deno.test("days: the account's today, on both sides of India's", () => {
  const at = Date.parse("2026-12-24T20:00:00Z"); // 01:30 on the 25th in India
  assertEquals(
    [dayIn(at, "Asia/Kolkata", 5.5), dayIn(at, "America/Los_Angeles", -8), dayIn(at, "Pacific/Auckland", 13), dayIn(at, "No/Such_Zone", -8)],
    ["2026-12-25", "2026-12-24", "2026-12-25", "2026-12-24"],
  );
  const india = { from: "2026-12-19", to: "2026-12-25" };
  assertEquals(accountWindow(india, "2026-12-25", true, false), india);
  assertEquals(accountWindow(india, "2026-12-24", false, false), { from: "2026-12-18", to: "2026-12-24" }, "behind India: a day earlier");
  assertEquals(accountWindow(india, "2026-12-26", false, false), { from: "2026-12-18", to: "2026-12-26" }, "ahead of India: up to its own today");
  assertEquals(accountWindow(india, "2026-12-25", true, true), { from: "2026-11-21", to: "2026-12-25" }, "no history yet: 35 days");
});

Deno.test("hourly: health, today's spend, and today for the account and each campaign, over pages", async () => {
  const w = world([rupee]);
  const graph = fakeGraph(say(null), 1);
  const out = await w.run("hourly", graph);
  assertEquals([out.state, out.rows_in, out.rows_failed, out.targets_failed], ["ok", 5, 0, 0]);
  const a = "act_900000000000001";
  assertEquals(graph.asked.map((x) => x.what), [`${a}/`, `${a}/insights account`, `${a}/insights campaign`, `${a}/insights campaign`]);
  assertEquals(range(graph.asked[1]), { since: "2026-12-24", until: "2026-12-24" });
  assertEquals(graph.asked.map((x) => query(x).after), [undefined, undefined, undefined, "1"]);
  assertEquals(w.row(rupee, "account"), { kind: "account", name: "Example Tea Store", currency: "INR", time_zone: "Asia/Kolkata", status: "connected" });
  assertEquals(w.row(rupee, "spend", "2026-12-24T09:00:00.000Z")?.spend, "234560");
  assertEquals(w.row(rupee, "day", "2026-12-24"), {
    kind: "day",
    date: "2026-12-24",
    campaign: null,
    campaign_name: null,
    campaign_objective: null,
    spend: "234560",
    impressions: 10000,
    clicks: 250,
    results: 6,
    leads: 3,
    purchases: 6,
    revenue: "849976",
    frequency: 1.23,
  });
  const second = w.row(rupee, "day", "2026-12-24", "91002")!;
  assertEquals([second.campaign_name, second.spend, second.results, second.purchases], ["Campaign 2", "34560", 42, 0], "a traffic campaign's results are link clicks");
  assertEquals(w.done, [{ account: rupee.id, outcome: { ok: true, readTo: "2026-12-24T09:00:00.000Z" } }]);
});

Deno.test("daily: today and 7 whole days again, campaigns, ads with their fatigue inputs, and ads that are gone", async () => {
  const w = world([rupee], T0 - DAY);
  const graph = fakeGraph();
  assertEquals((await w.run("daily", graph)).state, "ok");
  assertEquals(range(graph.asked[1]), { since: "2026-12-17", until: "2026-12-24" }, "a conversion added to the 17th is still read");
  assertEquals([...w.rows.keys()].filter((k) => k.includes("/day/") && k.endsWith("/")).length, 3, "the account's own days in the window");
  assertEquals(w.row(rupee, "day", "2026-12-23")!.spend, "100001", "half a paisa rounds up");
  assert(!w.rows.has(`${rupee.id}/spend/`), "today's spend is the other job's");
  assertEquals(w.row(rupee, "campaign", "91001"), {
    kind: "campaign",
    id: "91001",
    name: "Campaign 1",
    status: "ACTIVE",
    objective: "OUTCOME_SALES",
    daily_budget: "250000",
    started_on: "2026-12-21",
  });
  assertEquals(w.row(rupee, "campaign", "91002")!.daily_budget, null);
  assertEquals(w.row(rupee, "ad", "92001"), {
    kind: "ad",
    id: "92001",
    name: "Diwali carousel",
    status: "active",
    format: "carousel",
    thumbnail_url: "https://cdn.example.test/t1.jpg?sig=1",
    spend_28d: "1200050",
    results_28d: 4,
    ctr_28d: 1.5,
    frequency_7d: 3.61,
    ctr_change_pct: -50,
  });
  const still = w.row(rupee, "ad", "92002")!;
  assertEquals([still.status, still.format, still.thumbnail_url, still.spend_28d, still.ctr_28d, still.frequency_7d], ["paused", "video", null, "0", null, null]);
  assertEquals(w.row(rupee, "ad_gone", "92009"), { kind: "ad_gone", id: "92009", status: "deleted" });
  const figures = graph.asked.find((x) => x.what.endsWith("insights ad"))!;
  assertEquals(JSON.parse(query(figures).time_ranges), [
    { since: "2026-11-26", until: "2026-12-23" },
    { since: "2026-12-17", until: "2026-12-23" },
    { since: "2026-12-10", until: "2026-12-16" },
  ]);
});

Deno.test("every request: one API version, the token in the header only, and Q-26's windows on every insights request", async () => {
  const w = world([rupee, dollar]);
  const graph = fakeGraph(say(null), 1);
  await w.run("daily", graph);
  await w.run("hourly", graph);
  for (const { url, init, what } of graph.asked) {
    assert(url.href.startsWith(`https://graph.facebook.com/${GRAPH_VERSION}/act_`), url.pathname);
    assert(!url.href.includes(TOKEN) && !url.searchParams.has("access_token"), "no token in an address");
    assertEquals((init.headers as Record<string, string>).Authorization, `Bearer ${TOKEN}`);
    if (what.includes("insights")) assertEquals(url.searchParams.get("action_attribution_windows"), '["7d_click","1d_view"]');
  }
  const kept = [...w.stored, ...w.lines, JSON.stringify(w.writes)].join("\n");
  assert(!kept.includes(TOKEN) && !kept.includes("access_token") && !kept.includes("https://graph"), "and none in what is stored or logged");
});

Deno.test("after an outage the window starts at the last good read; the same window twice is the same rows", async () => {
  const w = world([rupee], T0 - 14 * DAY);
  const graph = fakeGraph();
  await w.run("daily", graph);
  assertEquals(range(graph.asked[1]), { since: "2026-12-10", until: "2026-12-24" });
  assertEquals(w.row(rupee, "day", "2026-12-10")!.spend, "41010");
  const before = structuredClone(w.rows);
  await w.run("daily", graph);
  assertEquals(range(graph.asked.filter((x) => x.what.endsWith("insights account"))[1]), { since: "2026-12-17", until: "2026-12-24" });
  assertEquals(w.rows, before);
});

Deno.test("35 days until a nightly read was finished: neither an hourly run nor a nightly one that failed half way ends that", async () => {
  const w = world([{ ...rupee, isNew: true }], T0 - 10 * DAY);
  const asked = async (job: "hourly" | "daily", graph = fakeGraph()) => {
    await w.run(job, graph);
    w.clock.t += HOUR;
    return range(graph.asked[1]).since;
  };
  // Access came late: the hourly run writes the 10 days since the account was entered.
  assertEquals(await asked("hourly"), "2026-12-14");
  // The totals are written, then the campaigns' days are refused.
  assertEquals(await asked("daily", fakeGraph((a) => (a.what.endsWith("insights campaign") ? refusal(100, { error_subcode: 1487534 }) : null))), "2026-11-20");
  assertEquals([w.done.at(-1)!.outcome.ok, w.rows.has(`${rupee.id}/day/2026-12-10/`)], [false, true]);
  assertEquals(await asked("daily"), "2026-11-20", "again from the start, campaigns included");
  assert(await asked("daily") >= "2026-12-14", "finished: the usual days from now on");
});

Deno.test("30 accounts of 60 ads, 1.2 s a request: with the registry's own times everyone is read inside both limits", async () => {
  const sql = await Deno.readTextFile(new URL("../../migrations/20261226021000_14f_meta_cron.sql", import.meta.url));
  const slots = (job: string) => {
    const [, minutes, hours] = sql.match(new RegExp(`'meta.${job}', 'sync-meta', 'meta', '[a-z]+', '([0-9,]+) (\\S+) \\* \\* \\*'`))!;
    const [from, to] = hours === "*" ? [0, 23] : hours.split("-").map(Number);
    const day = Array.from({ length: to - from + 1 }, (_, h) => minutes.split(",").map((m) => (from + h) * HOUR + Number(m) * 60_000)).flat();
    return [0, 1, 2, 3, 4].flatMap((d) => day.map((ms) => Date.parse("2026-12-24T00:00:00Z") + d * DAY + ms));
  };
  const node = FIXTURES.act_900000000000001.node;
  const many = Array.from({ length: 30 }, (_, i) => ({ ...rupee, id: `ad000000-0000-4000-8000-0000000001${10 + i}`, externalId: String(910000000000000 + i) }));
  for (const [job, name, limit] of [["hourly", "spend.hourly", 3], ["daily", "insights.daily", 30]] as const) {
    // And one that awaits access: it must not hold up the rounds.
    const w = world([...many, { ...closed, awaited: true }]);
    const graph = fakeGraph((a) => {
      w.clock.t += 1_200;
      if (a.what.startsWith("act_900000000000003")) return null;
      const more = a.what.endsWith("/ads") && !a.url.searchParams.has("after");
      return { body: a.what.endsWith("/") ? node : { data: a.what.endsWith("/ads") ? [{ id: "1" }] : [], paging: more ? { cursors: { after: "50" }, next: "x" } : {} } };
    });
    let good = NaN;
    let worst = 0;
    for (const [i, at] of slots(name).entries()) {
      // Just before each run, from the second day on.
      if (at - slots(name)[0] >= DAY) worst = Math.max(worst, at - good);
      w.clock.t = at;
      await w.run(job, graph);
      assert(w.clock.t - at < 60_000, "a run ends before the next minute that is not free");
      const complete = w.finished[i].completeAt;
      if (complete !== null) good = Date.parse(complete);
    }
    assert(worst > 0 && worst < limit * HOUR, `${name}: ${(worst / HOUR).toFixed(1)} h`);
  }
});

Deno.test("an account in dollars: marked, not converted; its day edge is its own", async () => {
  const w = world([dollar]);
  w.clock.t = Date.parse("2026-12-24T07:00:00Z"); // 12:30 on the 24th in India, 23:00 on the 23rd there
  const graph = fakeGraph();
  await w.run("hourly", graph);
  assertEquals(range(graph.asked[1]).until, "2026-12-23");
  assertEquals(w.row(dollar, "account"), { kind: "account", name: "Example Export Co", currency: "USD", time_zone: "America/Los_Angeles", status: "payment_issue" });
  const day = w.row(dollar, "day", "2026-12-23")!;
  assertEquals([day.spend, day.revenue, day.impressions, day.leads], [null, null, 1000, 0]);
  assert(![...w.rows.keys()].some((k) => k.includes("/spend/")), "no snapshot for the cap alert");
  // Two hours later it is the 24th there as well: both days are read, the first one to its end.
  w.clock.t += 2 * HOUR;
  await w.run("hourly", graph);
  assertEquals(range(graph.asked.filter((x) => x.what.endsWith("insights account"))[1]), { since: "2026-12-23", until: "2026-12-24" });
  await w.run("daily", graph);
  assertEquals([w.row(dollar, "day", "2026-12-24")!.leads, w.row(dollar, "day", "2026-12-24")!.results], [2, 2]);
  assertEquals(w.row(dollar, "campaign", "91005")!.daily_budget, null);
});

Deno.test("error 190: the run stops, every account is marked together, and no text of Meta's is kept", async () => {
  const w = world([rupee, dollar, closed]);
  const graph = fakeGraph((_a, n) => (n === 2 ? refusal(190, { error_subcode: 463 }) : null));
  const out = await w.run("hourly", graph);
  assertEquals([out.state, out.error, graph.asked.length], ["failed", "graph.190", 2]);
  assertEquals([w.finished[0].connectionStatus, w.finished[0].upToDate], ["token_expired", false]);
  assertEquals([w.refused, w.done], [["graph.190"], []]);
  const kept = [...w.stored, ...w.lines].join("\n");
  assert(!kept.includes("Example") && !kept.includes(TOKEN));
});

Deno.test("one account without access is marked alone; a missing permission further on is not a lost account", async () => {
  const w = world([rupee, dollar, closed, { ...closed, id: "ad000000-0000-4000-8000-000000000004", externalId: "900000000000004" }]);
  const out = await w.run("hourly", fakeGraph());
  assertEquals([out.state, out.error, out.targets_failed], ["partial", "graph.100", 2]);
  assertEquals(w.done.map((d) => [d.account.at(-1), d.outcome.ok, d.outcome.ok ? null : d.outcome.status]), [
    ["1", true, null],
    ["2", true, null],
    ["3", false, "access_removed"],
    ["4", false, "access_removed"],
  ]);
  assertEquals([w.finished[0].connectionStatus, w.finished[0].upToDate], [null, true], "the others are up to date");
  for (const code of [10, 200, 294]) {
    const one = world([rupee]);
    await one.run("hourly", fakeGraph((_a, n) => (n === 1 ? refusal(code) : null)));
    assertEquals(one.done[0].outcome, { ok: false, code: `graph.${code}`, status: "access_removed" });
  }
  const ads = world([rupee]);
  await ads.run("daily", fakeGraph((a) => (a.what.endsWith("/ads") ? refusal(200) : null)));
  assertEquals(ads.done[0].outcome, { ok: false, code: "graph.200", status: null });
  // The same for a 403 that is not Meta's own: only the account's own request can say that access is gone.
  for (const [what, status] of [["/", "access_removed"], ["insights campaign", null]] as const) {
    const wall = world([rupee]);
    await wall.run("hourly", fakeGraph((a) => (a.what.endsWith(what) ? { status: 403, body: "no" } : null)));
    assertEquals(wall.done[0].outcome, { ok: false, code: "http_403", status });
  }
});

Deno.test("the only account awaits access: nothing to read, not a failed sync; once it was read it is one", async () => {
  const w = world([{ ...closed, awaited: true, isNew: true }]);
  const out = await w.run("hourly", fakeGraph());
  assertEquals([out.state, out.error, w.finished[0].upToDate, w.finished[0].completeAt], ["partial", "no_accounts", true, null]);
  assertEquals(w.done[0].outcome, { ok: false, code: "graph.100", status: "access_removed" });
  assertEquals((await world([closed]).run("hourly", fakeGraph())).state, "failed");
  assertEquals((await world([{ ...closed, awaited: true }]).run("hourly", fakeGraph(say(refusal(100))))).state, "failed", "another fault is a fault");
});

Deno.test("rate limits: waits as long as Meta says, slows down past 75%, and leaves an account that has to wait too long", async () => {
  const busy = (minutes: number) => ({
    "x-business-use-case-usage": JSON.stringify({ "900000000000001": [{ type: "ads_insights", call_count: 100, total_cputime: 20, total_time: 10, estimated_time_to_regain_access: minutes }] }),
  });
  const headers = (pct: number) => new Headers({ "x-app-usage": JSON.stringify({ call_count: pct, total_time: 1, total_cputime: 1 }) });
  assertEquals([pauseFor(new Headers()), pauseFor(headers(75)), pauseFor(headers(76)), pauseFor(headers(96)), pauseFor(new Headers(busy(2)))], [
    undefined,
    undefined,
    5_000,
    20_000,
    120_000,
  ]);
  assertEquals(pauseFor(new Headers({ "x-fb-ads-insights-throttle": '{"app_id_util_pct":10,"acc_id_util_pct":80.5}' })), 5_000);

  // Refused twice, then answered: the same run waits it out.
  const w = world([rupee]);
  assertEquals((await w.run("hourly", fakeGraph((_a, n) => (n <= 2 ? refusal(80004, { error_subcode: 2446079 }) : null)))).state, "ok");
  assertEquals(w.clock.t - T0, 3_000);
  // 30 minutes: this account waits for the next run, the other one is read.
  const long = world([rupee, dollar]);
  const out = await long.run("hourly", fakeGraph((a) => (a.what.startsWith("act_900000000000001/") ? { ...refusal(80000), headers: busy(30) } : null)));
  assertEquals([out.state, out.error, out.more], ["partial", "rate_limited", true]);
  assertEquals(long.done.map((d) => d.account), [dollar.id]);
  assertEquals((await long.run("hourly", fakeGraph())).state, "ok");
  // Meta's bad moment is tried again.
  assertEquals((await world([rupee]).run("hourly", fakeGraph((_a, n) => (n === 1 ? refusal(2) : null)))).state, "ok");
});

Deno.test("a stopped backfill goes on where it was, with its own window and its stage", async () => {
  const w = world([rupee], T0 - 14 * DAY);
  // Each answer takes 12 s: a run ends inside the campaigns.
  const slow = (g: ReturnType<typeof fakeGraph>) => ({ ...g, fetch: ((i, init) => ((w.clock.t += 12_000), g.fetch(i, init))) as typeof g.fetch });
  const one = fakeGraph(say(null), 1);
  assertEquals((await w.run("daily", slow(one))).more, true);
  const cursor = (JSON.parse(w.stored.at(-1)!) as Finish).resume!.open[0].cursor!;
  assert(/^days\|2026-12-10\|2026-12-24\|INR\|\d$/.test(cursor) && cursor.length < MAX_CURSOR, cursor);
  w.clock.t += HOUR;
  const two = fakeGraph();
  await w.run("daily", two);
  assertEquals([two.asked[0].what.split("/")[1], query(two.asked[0]).after !== undefined, range(two.asked[0]).since], ["insights campaign", true, "2026-12-10"]);
});

Deno.test("an answer that is not what was asked for fails or is counted; it is never stored as something else", async () => {
  const w = world([rupee]);
  const orphan = [{ date_start: "2026-12-24", date_stop: "2026-12-24", spend: "10", impressions: "1", clicks: "1" }];
  await w.run("hourly", fakeGraph((a) => (a.what.endsWith("insights campaign") ? { body: { data: orphan } } : null)));
  assertEquals(w.done[0].outcome, { ok: false, code: "bad_json", status: null }, "a campaign's day without its campaign");
  assertEquals(w.row(rupee, "day", "2026-12-24")!.spend, "234560", "the account's total is untouched");

  const lost = world([rupee]);
  await lost.run("hourly", fakeGraph((a) => (a.what.endsWith("insights account") ? { body: {} } : null)));
  assertEquals([lost.done[0].outcome.ok, lost.rows.size], [false, 0], "no list is not an empty list: no spend of 0");

  const bad = world([rupee]);
  const data = [{ ...orphan[0], spend: "n/a" }, { ...orphan[0], date_start: "2026-12-20" }];
  const out = await bad.run("hourly", fakeGraph((a) => (a.what.endsWith("insights account") ? { body: { data } } : null)));
  assertEquals([out.state, out.error, out.rows_failed], ["partial", "unusable_rows", 3]);
  assert(!bad.rows.has(`${rupee.id}/day/2026-12-24/`));

  // More pages, and no cursor to ask for them: not the end of the list.
  const cut = world([rupee]);
  await cut.run("hourly", fakeGraph((a) => (a.what.endsWith("insights campaign") ? { body: { data: [], paging: { next: "https://graph.facebook.com/x" } } } : null)));
  assertEquals(cut.done[0].outcome, { ok: false, code: "bad_json", status: null });

  // A name Postgres cannot store: without those characters, and the account goes on.
  const odd = world([rupee]);
  await odd.run("hourly", fakeGraph((a) => (a.what.endsWith("/") ? { body: { ...FIXTURES.act_900000000000001.node, name: "Tea\0 store \ud83d" } } : null)));
  assertEquals([odd.done[0].outcome.ok, odd.row(rupee, "account")!.name], [true, "Tea store \ufffd"]);

  // Nothing spent yet today is a known 0; days without delivery have no row.
  const quiet = world([rupee]);
  await quiet.run("hourly", fakeGraph((a) => (a.what.includes("insights") ? { body: { data: [] } } : null)));
  assertEquals([...quiet.rows.values()].map((r) => [r.kind, r.spend]), [["account", undefined], ["spend", "0"]]);
});

Deno.test("a full page of ads fits one second request", () => {
  assert(ADS_PER_PAGE * 3 <= 200);
});

Deno.test("the database calls: names, arguments, and no text of an error", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const db: RpcClient = {
    rpc: (name, args) => ({
      abortSignal: () => {
        calls.push([name, args]);
        const data = name === "ads_sync_targets" ? [{ ad_account_id: rupee.id, external_id: "101", objective: null, is_new: true, awaited: true }] : 4;
        return Promise.resolve({ data, error: null });
      },
    }),
  };
  const store = createAdsStore(db);
  assertEquals(await store.targets(), [{ id: rupee.id, externalId: "101", objective: null, isNew: true, awaited: true }]);
  assertEquals(await store.write(rupee.id, [{ kind: "ad_gone" }]), 4);
  await store.done(rupee.id, { ok: true, readTo: "2026-12-24T09:00:00Z" }, true);
  await store.done(rupee.id, { ok: false, code: "graph.10", status: "access_removed" }, true);
  await store.tokenRefused("graph.190");
  assertEquals(calls.slice(1), [
    ["ads_sync_write", { p_ad_account_id: rupee.id, p_rows: [{ kind: "ad_gone" }] }],
    ["ads_sync_done", { p_ad_account_id: rupee.id, p_read_to: "2026-12-24T09:00:00Z", p_error: null, p_status: null, p_history_read: true }],
    ["ads_sync_done", { p_ad_account_id: rupee.id, p_read_to: null, p_error: "graph.10", p_status: "access_removed", p_history_read: false }],
    ["ads_sync_token_refused", { p_provider: "meta", p_error: "graph.190" }],
  ]);
});

Deno.test("only the signed cron call gets in, and LIVE_CALLS off calls nothing", async () => {
  const graph = fakeGraph();
  const w = world([rupee]);
  const refused = await handleSync(new Request("https://x.test/sync-meta", { method: "POST", body: '{"job":"meta.spend.hourly"}' }), "sync-meta", [], {
    store: {} as SyncStore,
    fetch: graph.fetch,
    live: true,
    log: () => {},
    cronSecret: "s".repeat(40),
  });
  assertEquals(refused.status, 401);
  const [connector] = createMetaConnectors({} as Parameters<typeof createMetaConnectors>[0]);
  assertEquals(await runConnector(connector, { store: {} as SyncStore, fetch: graph.fetch, live: false, log: (l) => w.lines.push(l) }), [{ state: "live_off" }]);
  assertEquals(graph.asked.length, 0);
});

Deno.test("the rows that the database test writes are what the connector sends", async () => {
  // supabase/tests/integrations/03_ads_sync.test.sql plays them against the real SQL: one flow, in two halves.
  const lines: string[] = [];
  for (const job of ["hourly", "daily"] as const) {
    const w = world([rupee]);
    await w.run(job, fakeGraph());
    w.writes.forEach(({ rows }, i) => lines.push(`  ('${job}', ${i + 1}, $j$${JSON.stringify(rows)}$j$)`));
  }
  const sql = await Deno.readTextFile(new URL("../../tests/integrations/03_ads_sync.test.sql", import.meta.url));
  assertEquals(sql.match(/-- BEGIN rows\r?\n([^]*?);\r?\n-- END rows/)?.[1].replaceAll("\r", ""), lines.join(",\n"));
  assert(Object.keys(FIXTURES).length === 2);
});
