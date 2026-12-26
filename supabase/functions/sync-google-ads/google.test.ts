// deno test (from supabase/functions/sync-google-ads). The Google Ads connector on the real runner, over a made-up
// Google Ads API (fixtures.ts) and an in-memory store. No network (G-12). The SQL is tested in
// supabase/tests/integrations/04_google_ads.test.sql, with the rows that the last test here compares.
import { assert, assertEquals } from "@std/assert";
import { SyncError, type TargetOutcome } from "../_shared/connector.ts";
import { type Finish, handleSync, type Resume, type RpcClient, runConnector, type SyncStore } from "../_shared/runner.ts";
import { Secret } from "../_shared/vault.ts";
import { classify, classifyToken } from "./errors.ts";
import { ACCESS_TOKEN, ACCOUNT, action, type Answer, type Asked, fakeGoogle, FIXTURES, KEY, MANAGER, refusal } from "./fixtures.ts";
import {
  accountStatus,
  CAMPAIGNS_PER_PAGE,
  CHANGES_FOR_DAYS,
  createAdsStore,
  createGoogleConnectors,
  type GoogleTarget,
  hundredths,
  mapRecord,
  millionths,
  type Row,
  whatCounts,
} from "./google.ts";

/** 14:30 on 24 December in India, 01:00 the same day in Los Angeles. */
const T0 = Date.parse("2026-12-24T09:00:00Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const { rupee, dollar, closed } = ACCOUNT;

function world(targets: GoogleTarget[], lastRead: number | null = null, key: unknown = KEY, manager: string | null = MANAGER) {
  const clock = { t: T0 };
  const lines: string[] = [];
  const stored: string[] = [];
  const finished: Finish[] = [];
  const writes: { account: string; rows: Row[] }[] = [];
  /** The rows by their natural keys. */
  const rows = new Map<string, Row>();
  const done: { account: string; outcome: TargetOutcome }[] = [];
  /** Accounts of which a nightly read was finished. */
  const history = new Set<string>();
  const refused: string[] = [];
  /** Of the last run, as it would stand in sync_runs. */
  const used = { operations: 0 };
  let resume: Resume | null = null;
  let complete = lastRead === null ? null : new Date(lastRead).toISOString();
  const store: SyncStore = {
    connections: () => Promise.resolve([{ id: "c1", ready: true }]),
    start: () =>
      Promise.resolve({ state: "started", runId: "r1", accountRef: manager, resume, lastComplete: complete ? new Date(complete) : null }),
    secret: () => Promise.resolve(new Secret(typeof key === "string" ? key : JSON.stringify(key))),
    progress: (_id, counts, place) => {
      stored.push(JSON.stringify([counts, place]));
      resume = structuredClone(place);
      return Promise.resolve(true);
    },
    finish: (_id, result) => {
      stored.push(JSON.stringify(result));
      finished.push(structuredClone(result));
      resume = structuredClone(result.resume);
      complete = result.completeAt ?? complete;
      return Promise.resolve(true);
    },
  };
  const ads = {
    targets: () => Promise.resolve(targets.map((t) => ({ ...t, isNew: t.isNew && !history.has(t.id) }))),
    write: (account: string, batch: Row[]) => {
      writes.push({ account, rows: structuredClone(batch) });
      for (const r of batch) rows.set([account, r.kind, r.date ?? r.at ?? r.id ?? "", r.campaign ?? ""].join("/"), r);
      return Promise.resolve(batch.length);
    },
    done: (account: string, outcome: TargetOutcome, historyRead: boolean) => {
      done.push({ account, outcome });
      if (outcome.ok && historyRead) history.add(account);
      return Promise.resolve();
    },
    tokenRefused: (code: string) => {
      refused.push(code);
      return Promise.resolve();
    },
    operations: (n: number) => {
      used.operations = n;
      return Promise.resolve();
    },
  };
  // A new connector for each run, as index.ts makes one for each call.
  const run = async (job: "hourly" | "daily", google: ReturnType<typeof fakeGoogle>) => {
    const [hourly, daily] = createGoogleConnectors(ads, () => clock.t);
    used.operations = 0;
    const [out] = await runConnector(job === "hourly" ? hourly : daily, {
      store,
      fetch: google.fetch,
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
  const row = (account: GoogleTarget, kind: Row["kind"], key = "", campaign = "") => rows.get([account.id, kind, key, campaign].join("/"));
  return { clock, lines, stored, finished, writes, rows, done, history, refused, used, run, row };
}
const lists = (g: { asked: Asked[] }) => g.asked.map((a) => a.what.split(" ").at(-1));
const windows = (g: { asked: Asked[] }) =>
  g.asked.filter((a) => a.what.endsWith("accountDays")).map((a) => /BETWEEN '(\S+)' AND '(\S+)'/.exec(a.query)!.slice(1).join(" "));
const say = (a: Answer | null) => () => a;
const throws = (f: () => unknown) => {
  try {
    f();
  } catch {
    return true;
  }
  return false;
};

Deno.test("money: micros to paise in whole numbers, half up, once; anything else is refused", () => {
  assertEquals(
    ["0", "4999", "5000", "9999", "10000", "14999", "15000", "2345605000", "900719925474099312"].map((v) => hundredths(BigInt(v))),
    [0n, 0n, 1n, 1n, 1n, 1n, 2n, 234561n, 90071992547410n],
  );
  assertEquals(hundredths(-5000n), -1n);
  // Decimals come as numbers: their written form is used, never their arithmetic.
  assertEquals([0.1, 1000.255, 7499.503, 1e-7, 3, -1.5].map(millionths), [100000n, 1000255000n, 7499503000n, 0n, 3000000n, -1500000n]);
  assert(0.1 + 0.2 !== 0.3 && millionths(0.1) + millionths(0.2) === millionths(0.3));
  for (const bad of ["1,5", NaN, Infinity, undefined, null, ""]) assert(throws(() => millionths(bad)), `${bad} is no number`);
  const spend = (costMicros: unknown) => mapRecord({ kind: "spend", at: "x", data: { metrics: { costMicros } } }).spend;
  assertEquals(spend("1000004999"), "100000");
  for (const bad of ["1.5", "abc", undefined, null, 1e21]) assert(throws(() => spend(bad)), `${bad} is no spend`);
});

Deno.test("customer status to the panel's status", () => {
  assertEquals(
    ["ENABLED", "CANCELED", "SUSPENDED", "CLOSED", "UNKNOWN", undefined].map(accountStatus),
    ["connected", "disconnected", "disconnected", "disconnected", "connected", "connected"],
  );
});

Deno.test("hourly: health, today's spend, and today for the account and each campaign; its operations are counted", async () => {
  const w = world([rupee], T0 - HOUR);
  const google = fakeGoogle();
  const out = await w.run("hourly", google);
  assertEquals([out.state, out.rows_in, out.rows_failed, out.targets_failed, w.used.operations], ["ok", 5, 0, 0, 5], "the sign-in is no operation");
  assertEquals(lists(google), ["token", "customer", "campaignDays", "accountDays", "categories", "actions"]);
  assertEquals(windows(google), ["2026-12-24 2026-12-24"]);
  assertEquals(w.row(rupee, "account"), { kind: "account", name: "Example Tea Store", currency: "INR", time_zone: "Asia/Calcutta", status: "connected" });
  assertEquals(w.row(rupee, "spend", "2026-12-24T09:00:00.000Z")?.spend, "234561");
  assertEquals(w.row(rupee, "day", "2026-12-24"), {
    kind: "day",
    date: "2026-12-24",
    campaign: null,
    campaign_name: null,
    campaign_objective: null,
    spend: "234561",
    impressions: 10000,
    clicks: 250,
    results: 9.5,
    leads: 3,
    purchases: 4,
    // 7499.503 + 1000.252 = 8499.755: added first, rounded once. The values put on leads are not in it.
    revenue: "849976",
    frequency: null,
    search_impression_share: 0.0999,
  });
  const second = w.row(rupee, "day", "2026-12-24", "70002")!;
  assertEquals(
    [second.campaign_name, second.campaign_objective, second.spend, second.results, second.leads, second.purchases, second.revenue, second.search_impression_share],
    ["Campaign 2", "PERFORMANCE_MAX", "34560", 3, 1, 0, "0", null],
  );
  assertEquals(w.done, [{ account: rupee.id, outcome: { ok: true, readTo: "2026-12-24T09:00:00.000Z" } }]);
});

Deno.test("daily: today and the last 31 full days again, then every campaign", async () => {
  const w = world([rupee], T0 - DAY);
  const google = fakeGoogle();
  assertEquals([(await w.run("daily", google)).state, google.asked.length], ["ok", 7]);
  assertEquals(windows(google), ["2026-11-23 2026-12-24"]);
  assertEquals(w.row(rupee, "day", "2026-12-17")!.spend, "50000");
  assertEquals([w.row(rupee, "day", "2026-12-23")!.spend, w.row(rupee, "day", "2026-12-23")!.search_impression_share], ["100000", 0.4568]);
  assert(![...w.rows.keys()].some((k) => k.includes("/spend/")), "today's spend is the other job's");
  assertEquals(w.row(rupee, "campaign", "70001"), {
    kind: "campaign",
    id: "70001",
    name: "Campaign 1",
    status: "ACTIVE",
    objective: "SEARCH",
    daily_budget: "250000",
    started_on: "2026-12-21",
  });
  assertEquals([w.row(rupee, "campaign", "70002")!.status, w.row(rupee, "campaign", "70002")!.daily_budget], ["PAUSED", null], "a shared budget is nobody's own");
  assertEquals(w.row(rupee, "campaign", "70003")!.status, "DELETED");
});

Deno.test("every request: one version, the manager in its header, the token in a header only", async () => {
  const w = world([rupee, dollar], T0 - DAY);
  const google = fakeGoogle();
  await w.run("daily", google);
  await w.run("hourly", google);
  assertEquals(google.asked.filter((a) => a.what === "token").length, 2, "one sign-in for each run");
  const secrets = [ACCESS_TOKEN, KEY.client_secret, KEY.refresh_token];
  for (const { url, init, what } of google.asked) {
    assert(!secrets.some((s) => url.href.includes(s)) && url.search === "", "no secret in an address");
    const headers = init.headers as Record<string, string>;
    assertEquals([init.method, init.redirect], ["POST", "error"]);
    if (what === "token") {
      assertEquals(url.href, "https://oauth2.googleapis.com/token");
      assertEquals(Object.fromEntries(new URLSearchParams(String(init.body))), { grant_type: "refresh_token", ...KEY });
      assertEquals(headers.Authorization, undefined);
    } else {
      assert(/^https:\/\/googleads\.googleapis\.com\/v26\/customers\/90000000(11|12)\/googleAds:searchStream$/.test(url.href), url.href);
      assertEquals([headers.Authorization, headers["login-customer-id"]], [`Bearer ${ACCESS_TOKEN}`, "9000000001"]);
      // Developer tokens ended on 9 September 2026.
      assertEquals(headers["developer-token"], undefined);
      assert(!secrets.some((s) => String(init.body).includes(s)));
    }
  }
  const kept = [...w.stored, ...w.lines, JSON.stringify(w.writes)].join("\n");
  assert(!secrets.some((s) => kept.includes(s)) && !kept.includes("https://"), "and none in what is stored or logged");
});

Deno.test("a service account signs its own request; its key goes nowhere", async () => {
  const pair = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" },
    true,
    ["sign", "verify"],
  );
  const pkcs8 = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.exportKey("pkcs8", pair.privateKey))));
  const private_key = `-----BEGIN PRIVATE KEY-----\n${pkcs8.replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
  const client_email = "sync@fixture.iam.gserviceaccount.com";
  const w = world([rupee], T0 - HOUR, { type: "service_account", client_email, private_key, token_uri: "https://evil.example.test/token" });
  const google = fakeGoogle();
  assertEquals((await w.run("hourly", google)).state, "ok");
  assertEquals(google.asked[0].url.href, "https://oauth2.googleapis.com/token", "never the address in the key file");
  const form = new URLSearchParams(String(google.asked[0].init.body));
  assertEquals(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [head, claims, signature] = form.get("assertion")!.split(".");
  const bytes = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  assertEquals(JSON.parse(new TextDecoder().decode(bytes(claims))), {
    iss: client_email,
    scope: "https://www.googleapis.com/auth/adwords",
    aud: "https://oauth2.googleapis.com/token",
    iat: T0 / 1000,
    exp: T0 / 1000 + 3600,
  });
  assert(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", pair.publicKey, bytes(signature), new TextEncoder().encode(`${head}.${claims}`)));
  assert(!google.asked.some((a) => String(a.init.body).includes(pkcs8.slice(0, 40))));
});

Deno.test("after an outage every day since the last read, 90 at most; the same window twice is the same rows", async () => {
  const w = world([rupee], T0 - 50 * DAY);
  const google = fakeGoogle();
  await w.run("daily", google);
  assertEquals(windows(google), ["2026-11-19 2026-12-24", "2026-11-04 2026-11-18"], "the newest days first, 36 at a time");
  assertEquals(w.row(rupee, "day", "2026-12-10")!.spend, "41010");
  assertEquals(w.row(rupee, "day", "2026-12-10", "70001")!.spend, "41010");
  const before = structuredClone(w.rows);
  await w.run("daily", google);
  assertEquals(windows(google)[2], "2026-11-23 2026-12-24");
  assertEquals(w.rows, before);

  const long = fakeGoogle();
  await world([rupee], T0 - 400 * DAY).run("daily", long);
  const asked = windows(long);
  assertEquals([asked.length, asked.at(-1)!.split(" ")[0]], [3, "2026-09-26"], "90 days");
  // Every day once: no gap and no overlap between the pages.
  asked.forEach((x, i) => i === 0 || assertEquals(Date.parse(asked[i - 1].split(" ")[0]) - Date.parse(x.split(" ")[1]), DAY));

  // A first read: 35 days, by the nightly job, until it was finished once.
  const n = world([{ ...rupee, isNew: true }], T0 - DAY);
  const span = (g: { asked: Asked[] }) => `${windows(g).at(-1)!.split(" ")[0]} ${windows(g)[0].split(" ")[1]}`;
  const [hourly, stopped, fresh, usual] = [fakeGoogle(), fakeGoogle((a) => (a.what.endsWith(" campaigns") ? { body: {} } : null)), fakeGoogle(), fakeGoogle()];
  await n.run("hourly", hourly);
  assertEquals([span(hourly), n.history.size], ["2026-12-23 2026-12-24", 0]);
  await n.run("daily", stopped);
  assertEquals([(n.done.at(-1)!.outcome as { code?: string }).code, n.history.size], ["bad_json", 0], "failed on its last page");
  await n.run("daily", fresh);
  assertEquals([span(fresh), n.history.size], ["2026-11-20 2026-12-24", 1], "all of it again");
  await n.run("daily", usual);
  assertEquals(span(usual), "2026-11-23 2026-12-24");
});

Deno.test("an account in dollars: marked, not converted; its days are its own", async () => {
  const w = world([dollar], T0 - HOUR);
  w.clock.t = Date.parse("2026-12-24T07:00:00Z"); // 12:30 on the 24th in India, 23:00 on the 23rd there
  const google = fakeGoogle();
  await w.run("hourly", google);
  assertEquals(windows(google), ["2026-12-23 2026-12-23"]);
  assertEquals(w.row(dollar, "account"), { kind: "account", name: "Example Export Co", currency: "USD", time_zone: "America/Los_Angeles", status: "connected" });
  const day = w.row(dollar, "day", "2026-12-23")!;
  assertEquals([day.spend, day.revenue, day.impressions, day.purchases], [null, null, 1000, 0]);
  assert(![...w.rows.keys()].some((k) => k.includes("/spend/")), "no snapshot for the cap alert");
  // Two hours later it is the 24th there as well: both days are read, the first one to its end.
  w.clock.t += 2 * HOUR;
  await w.run("hourly", google);
  assertEquals(windows(google)[1], "2026-12-23 2026-12-24");
  await w.run("daily", google);
  assertEquals(windows(google)[2], "2026-11-22 2026-12-24", "one page, a day more");
  assertEquals([w.row(dollar, "day", "2026-12-24")!.purchases, w.row(dollar, "day", "2026-12-24")!.revenue], [2, null]);
  assertEquals(w.row(dollar, "campaign", "70005")!.daily_budget, null);
});

Deno.test("a refused key: the run stops, every account is marked together, and no text of Google's is kept", async () => {
  const revoked = refusal(401, "authenticationError", "OAUTH_TOKEN_REVOKED");
  const cases: [string, unknown, (a: Asked) => Answer | null, number][] = [
    ["google.1718", KEY, (a) => (a.what.endsWith("accountDays") ? revoked : null), 5],
    ["http_401", KEY, (a) => (a.what === "token" ? null : { status: 401, body: "x" }), 1],
    ["http_401", KEY, (a) => (a.what === "token" ? { status: 400, body: { error: "invalid_grant", error_description: ACCESS_TOKEN } } : null), 0],
    ["token_missing", "just-a-text-and-no-json", say(null), 0],
    ["token_missing", { client_email: "a@b.test", private_key: "no key at all" }, say(null), 0],
  ];
  for (const [code, key, override, operations] of cases) {
    const w = world([rupee, dollar, closed], T0 - HOUR, key);
    const out = await w.run("hourly", fakeGoogle(override));
    assertEquals([out.state, out.error, w.used.operations], ["failed", code, operations]);
    assertEquals([w.finished[0].connectionStatus, w.finished[0].upToDate], ["token_expired", false]);
    assertEquals([w.refused, w.done], [[code], []]);
    const kept = [...w.stored, ...w.lines].join("\n");
    assert(!kept.includes("Example") && !kept.includes(ACCESS_TOKEN) && !kept.includes("invalid_grant"));
  }
  // Google's own bad moment at the sign-in is no refusal.
  const w = world([rupee], T0 - HOUR);
  assertEquals((await w.run("hourly", fakeGoogle((_a, n) => (n === 1 ? { status: 503 } : null)))).state, "ok");
});

Deno.test("one account without access is marked alone; the others are read", async () => {
  const dashed = { ...closed, id: "ad000000-0000-4000-8000-000000000014", externalId: "900-000-0011" };
  const w = world([rupee, dollar, closed, dashed], T0 - HOUR);
  const google = fakeGoogle();
  const out = await w.run("hourly", google);
  assertEquals([out.state, out.error, out.targets_failed, w.used.operations], ["partial", "google.902", 2, 11]);
  assertEquals(w.done.map((d) => [d.account.at(-1), d.outcome.ok ? "ok" : `${d.outcome.code} ${d.outcome.status}`]), [
    ["1", "ok"],
    ["2", "ok"],
    ["3", "google.902 access_removed"],
    // The same account with dashes would be read twice: refused, and Google is not asked.
    ["4", "google.116 access_removed"],
  ]);
  assertEquals([w.finished[0].connectionStatus, w.finished[0].upToDate], [null, true], "the others are up to date");

  // Nobody has given us access yet: nothing to read, not a failed sync.
  const waiting = world([{ ...closed, awaited: true }]);
  assertEquals([(await waiting.run("hourly", fakeGoogle())).error, waiting.finished[0].upToDate], ["no_accounts", true]);

  const manager = world([rupee], T0 - HOUR);
  await manager.run("hourly", fakeGoogle((a) => (a.what.endsWith(" customer") ? { body: [{ results: [{ customer: { ...FIXTURES["9000000011"].customer, manager: true } }] }] } : null)));
  assertEquals([manager.done[0].outcome, manager.rows.size], [{ ok: false, code: "google.559", status: "access_removed" }, 0], "a manager account has no ads");
});

Deno.test("Google's errors: what is the account's fault, ours, and nobody's", async () => {
  const of = (category: string, name: string, status = 400, node = true, details?: Record<string, unknown>) => {
    const e = classify({ account: node })(status, refusal(status, category, name, details).body, new Headers())!;
    return [e.kind, e.code, e.status, e.retryAfterMs];
  };
  assertEquals(of("authorizationError", "CUSTOMER_NOT_ENABLED", 403), ["target", "google.924", "disconnected", null]);
  assertEquals(of("authenticationError", "CUSTOMER_NOT_FOUND", 401), ["target", "google.1708", "access_removed", null], "a 401 that is about one account");
  assertEquals(of("authorizationError", "USER_PERMISSION_DENIED", 403, false), ["target", "google.902", null, null], "further on it is a fault, not a lost account");
  assertEquals(of("authorizationError", "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION", 403), ["target", "google.932", null, null]);
  assertEquals(of("quotaError", "RESOURCE_EXHAUSTED", 429), ["rate_limit", "google.1102", null, 60_000], "no wait named: not in this run");
  assertEquals(of("quotaError", "RESOURCE_TEMPORARILY_EXHAUSTED", 429, true, { quotaErrorDetails: { rateScope: "ACCOUNT", retryDelay: "4.5s" } })[3], 5_000);
  assertEquals(of("internalError", "TRANSIENT_ERROR", 500), ["retry", "google.1004", null, null]);
  assertEquals(classify({ account: true })(403, { error: { status: "PERMISSION_DENIED", details: [{ reason: "SERVICE_DISABLED" }] } }, new Headers())!.status, null);
  assertEquals(classify({ account: true })(500, null, new Headers()), null, "the status says enough");
  assertEquals([400, 403, 429, 503].map((s) => classifyToken(s, null, new Headers())?.kind), ["auth", "auth", undefined, undefined]);
  assertEquals(of("authenticationError", "ORGANIZATION_NOT_APPROVED", 401), ["target", "google.1727", null, null], "a 401 that is about our project, not about the key");
  // A query that Google does not understand is the developer's matter: the key and the account stay as they are.
  const odd = world([rupee], T0 - HOUR);
  await odd.run("hourly", fakeGoogle((a) => (a.what.endsWith("accountDays") ? { status: 400, body: [{ error: { code: 400 } }] } : null)));
  assertEquals([odd.done[0].outcome, odd.refused, odd.finished[0].connectionStatus], [{ ok: false, code: "http_400", status: null }, [], null]);
  // Our own project is not approved: every account fails, none is marked as lost.
  const w = world([rupee, dollar], T0 - HOUR);
  const out = await w.run("hourly", fakeGoogle((a) => (a.what === "token" ? null : refusal(403, "authorizationError", "CLOUD_PROJECT_NOT_APPROVED_FOR_PRODUCTION"))));
  assertEquals([out.state, out.error, w.finished[0].connectionStatus], ["failed", "google.932", null]);
  assert(w.done.every((d) => !d.outcome.ok && d.outcome.status === null));
  // No manager account id on the connection: said, without a request.
  const none = world([rupee], T0 - HOUR, KEY, null);
  const google = fakeGoogle();
  assertEquals([(await none.run("hourly", google)).error, google.asked.length], ["google.6603", 0]);
});

Deno.test("limits: a named wait is waited out; the daily limit ends the run and is not hammered", async () => {
  const wait = (delay: string) => refusal(429, "quotaError", "RESOURCE_TEMPORARILY_EXHAUSTED", { quotaErrorDetails: { retryDelay: delay } });
  const w = world([rupee], T0 - HOUR);
  assertEquals((await w.run("hourly", fakeGoogle((_a, n) => (n === 2 ? wait("5s") : null)))).state, "ok");
  assertEquals(w.clock.t - T0, 6_000);
  const spent = world([rupee, dollar, closed], T0 - HOUR);
  const google = fakeGoogle((a) => (a.what === "token" ? null : refusal(429, "quotaError", "RESOURCE_EXHAUSTED")));
  const out = await spent.run("hourly", google);
  assertEquals([out.state, out.error, out.more, spent.used.operations, spent.done.length], ["failed", "rate_limited", true, 2, 0]);
  spent.clock.t += HOUR;
  assertEquals((await spent.run("hourly", fakeGoogle())).targets_failed, 1, "the next run goes on (the third has no access)");
  assertEquals(new Set(spent.done.filter((d) => d.outcome.ok).map((d) => d.account)).size, 2);
});

Deno.test("a stopped backfill goes on where it was; campaigns come in pages by id", async () => {
  const w = world([rupee], T0 - 80 * DAY);
  const slow = (g: ReturnType<typeof fakeGoogle>) => ({ ...g, fetch: ((i, init) => ((w.clock.t += 7_000), g.fetch(i, init))) as typeof g.fetch });
  const one = fakeGoogle();
  assertEquals((await w.run("daily", slow(one))).more, true);
  const cursor = (JSON.parse(w.stored.at(-1)!) as Finish).resume!.open[0].cursor!;
  assertEquals(/^days\|2026-10-05\|2026-11-18\|INR\|0PO\|36$/.test(cursor), true, cursor);
  w.clock.t += HOUR;
  const two = fakeGoogle();
  await w.run("daily", two);
  assertEquals(windows(two).slice(0, 2), ["2026-10-14 2026-11-18", "2026-10-05 2026-10-13"], "the days before the last page");
  assertEquals(two.asked.filter((a) => a.what.endsWith("actions")).length, 0, "what the account counts is in the place, and not asked again");

  const many = Array.from({ length: CAMPAIGNS_PER_PAGE + 1 }, (_, i) => ({ campaign: { id: String(i + 1), name: `C${i + 1}`, status: "ENABLED" } }));
  const c = world([rupee], T0 - DAY);
  const google = fakeGoogle((a) => {
    const m = /campaign\.id > (\d+) .* LIMIT (\d+)/.exec(a.query);
    return m && { body: [{ results: many.slice(Number(m[1]), Number(m[1]) + Number(m[2])) }] };
  });
  assertEquals((await c.run("daily", google)).state, "ok");
  assertEquals(google.asked.slice(-2).map((a) => /campaign\.id > (\d+)/.exec(a.query)![1]), ["0", String(CAMPAIGNS_PER_PAGE)]);
  assertEquals([...c.rows.keys()].filter((k) => k.includes("/campaign/")).length, CAMPAIGNS_PER_PAGE + 1);
});

Deno.test("an answer that is not what was asked for fails or is counted; it is never stored as something else", async () => {
  const today = { segments: { date: "2026-12-24" } };
  const only = (list: string, body: unknown) => fakeGoogle((a) => (a.what.endsWith(` ${list}`) ? { body } : null));
  const fails = async (list: string, body: unknown) => {
    const w = world([rupee], T0 - HOUR);
    await w.run("hourly", only(list, body));
    return [(w.done[0].outcome as { code?: string }).code, w.rows.size];
  };
  assertEquals(await fails("campaignDays", [{ results: [{ ...today, metrics: { costMicros: "1" } }] }]), ["bad_json", 0], "a campaign's day without its campaign");
  assertEquals(await fails("accountDays", { results: [] }), ["bad_json", 0], "not a list");
  assertEquals(await fails("customer", [{ results: [{ customer: { ...FIXTURES["9000000011"].customer, id: "9000000099" } }] }]), ["bad_json", 0], "another account");
  // An error in the middle of a good answer: the days before it are not taken for all days.
  const broken = [{ results: [FIXTURES["9000000011"].accountDays[0]] }, ...(refusal(403, "authorizationError", "USER_PERMISSION_DENIED").body as unknown[])];
  assertEquals(await fails("accountDays", broken), ["google.902", 0]);

  // Missing is not 0: a number that is not in the answer stays empty, and a day without its cost is not stored.
  const bare = world([rupee], T0 - HOUR);
  const out = await bare.run("hourly", only("accountDays", [{ results: [{ ...today, metrics: { costMicros: "10000" } }, { segments: { date: "2026-12-23" }, metrics: { clicks: "3" } }] }]));
  const row = bare.row(rupee, "day", "2026-12-24")!;
  assertEquals([row.spend, row.impressions, row.clicks, row.results, row.leads, row.purchases, row.revenue], ["1", null, null, null, null, null, null]);
  assertEquals([out.state, out.error, out.rows_failed], ["partial", "unusable_rows", 1]);
  // A purchase without its value: the revenue of the day is not known, not too low.
  const sold = (conversionsValue: number | undefined) => ({ segments: { conversionActionCategory: "PURCHASE" }, metrics: { conversions: 2, conversionsValue } });
  const day = (conversions: Record<string, unknown>[]) =>
    mapRecord({
      kind: "day",
      currency: "INR",
      counted: { leads: null, purchases: true },
      campaign: null,
      data: { ...today, metrics: { costMicros: "0", conversions: 4 } },
      conversions,
    });
  assertEquals([day([sold(9), sold(undefined)]).purchases, day([sold(9), sold(undefined)]).revenue, day([sold(9), sold(1)]).revenue], [4, null, "1000"]);
  // A budget for the whole life of a campaign is no daily budget.
  const total = { campaign: { id: "7" }, campaignBudget: { amountMicros: "5000000", period: "CUSTOM_PERIOD", explicitlyShared: false } };
  assertEquals(mapRecord({ kind: "campaign", currency: "INR", data: total }).daily_budget, null);
  // Nothing shown yet today is a known 0; days on which nothing happened have no row.
  const quiet = world([rupee], T0 - HOUR);
  await quiet.run("hourly", fakeGoogle((a) => (a.query.includes("segments.date") ? { body: [] } : null)));
  assertEquals([...quiet.rows.values()].map((r) => [r.kind, r.spend]), [["account", undefined], ["spend", "0"]]);
  assertEquals(mapRecord({ kind: "account", data: { descriptiveName: "Tea\0 store" } }).name, "Tea store", "a zero character would stop the whole account in the database");
});

Deno.test("a conversion that arrives late is read on its click's day for 31 days; so a month is final 31 days after its end", async () => {
  assertEquals(CHANGES_FOR_DAYS, 31);
  const at = (n: number) => new Date(T0 - n * DAY).toISOString().slice(0, 10);
  const rows = (n: number, purchases: number) => ({
    day: { segments: { date: at(n) }, metrics: { costMicros: "10000", impressions: "9", clicks: "1", conversions: purchases } },
    category: { campaign: { id: "70001" }, segments: { date: at(n), conversionActionCategory: "PURCHASE" }, metrics: { conversions: purchases, conversionsValue: purchases * 500 } },
  });
  /** Google as it stands: 2 purchases on each of these click days, or none yet. */
  const google = (purchases: number) =>
    fakeGoogle((a) => {
      const from = /BETWEEN '(\S+)'/.exec(a.query)?.[1] ?? "";
      const all = [3, 7, 8, 12, 30, 31, 32].map((n) => rows(n, purchases)).filter((r) => r.day.segments.date >= from);
      if (a.what.endsWith("accountDays")) return { body: [{ results: all.map((r) => r.day) }] };
      return a.what.endsWith("categories") ? { body: [{ results: purchases ? all.map((r) => r.category) : [] }] } : null;
    });
  const w = world([{ ...rupee, isNew: true }], T0 - DAY);
  await w.run("daily", google(0));
  w.clock.t += HOUR;
  await w.run("daily", google(2));
  assertEquals([3, 7, 8, 12, 30, 31, 32].map((n) => [n, w.row(rupee, "day", at(n))!.purchases, w.row(rupee, "day", at(n))!.revenue]), [
    ...[3, 7, 8, 12, 30, 31].map((n) => [n, 2, "100000"]),
    [32, 0, "0"],
  ]);
});

Deno.test("what 'leads' means is decided for the account, never by one day; an account that counts none has no value", async () => {
  const of = (...actions: Record<string, unknown>[]) => whatCounts(actions);
  assertEquals(of(action("SUBMIT_LEAD_FORM", 3), action("QUALIFIED_LEAD", 9), action("PURCHASE", 0)), { leads: 0, purchases: true });
  assertEquals(of(action("CONTACT", 3), action("IMPORTED_LEAD", 9)), { leads: 0, purchases: false }, "the form's lead sent back from a CRM is not added");
  assertEquals(of(action("IMPORTED_LEAD", 9), action("CONVERTED_LEAD", 1)).leads, 1);
  assertEquals(of(action("QUALIFIED_LEAD", 0), action("CONVERTED_LEAD", 0)).leads, 2, "none used yet: the first there is");
  assertEquals(of(action("SUBMIT_LEAD_FORM", 0), action("QUALIFIED_LEAD", 4)).leads, 2, "a form that nobody uses any more");
  assertEquals(of(action("SUBMIT_LEAD_FORM", 5, false), action("PURCHASE", 5, false), action("SIGNUP", 8)), { leads: null, purchases: false });

  /** An account that counts these actions, with this conversion on one of its days. */
  const month = async (actions: Record<string, unknown>[], category: string, n: number) => {
    const w = world([rupee], T0 - DAY);
    const results = [{ campaign: { id: "70001" }, segments: { date: "2026-12-10", conversionActionCategory: category }, metrics: { conversions: n, conversionsValue: 0 } }];
    await w.run("daily", fakeGoogle((a) => (a.what.endsWith("actions") ? { body: [{ results: actions }] } : a.what.endsWith("categories") ? { body: [{ results }] } : null)));
    return ["2026-12-10", "2026-12-17", "2026-12-23"].map((d) => w.row(rupee, "day", d)!).map((d) => [d.leads, d.purchases, d.revenue]);
  };
  // Found in the review: 3 qualified leads on one day, and 0 leads on every other one.
  assertEquals(await month([action("QUALIFIED_LEAD", 3)], "QUALIFIED_LEAD", 3), [[3, null, null], [0, null, null], [0, null, null]]);
  assertEquals(await month([action("PAGE_VIEW", 3)], "PAGE_VIEW", 3), [[null, null, null], [null, null, null], [null, null, null]]);
});

Deno.test("a closed account is lost, also when only its figures are refused", async () => {
  const google = (list: string, status: string) =>
    fakeGoogle((a) => {
      if (a.what === "9000000011 customer") return { body: [{ results: [{ customer: { ...FIXTURES["9000000011"].customer, status } }] }] };
      return a.what === `9000000011 ${list}` ? refusal(403, "authorizationError", "CUSTOMER_NOT_ENABLED") : null;
    });
  for (const [job, list] of [["hourly", "accountDays"], ["daily", "campaigns"]] as const) {
    const w = world([rupee, dollar], T0 - HOUR);
    await w.run(job, google(list, "CANCELED"));
    assertEquals(w.done.map((d) => (d.outcome.ok ? "ok" : `${d.outcome.code} ${d.outcome.status}`)), ["google.924 disconnected", "ok"]);
    assertEquals(w.finished[0].upToDate, true, "so it does not hold the other accounts back");
  }
  const open = world([rupee], T0 - HOUR);
  await open.run("hourly", google("accountDays", "ENABLED"));
  assertEquals(open.done[0].outcome, { ok: false, code: "google.924", status: null }, "its own status says it is open: a fault to look at");
});

Deno.test("a query that failed is asked again, the ones that were answered are not; a page that is too large is halved", async () => {
  const w = world([rupee], T0 - HOUR);
  let bad = 3;
  const google = fakeGoogle((a) => (a.what.endsWith("categories") && bad-- > 0 ? { status: 500 } : null));
  assertEquals([(await w.run("hourly", google)).state, w.used.operations], ["ok", 8], "5 queries, one of them 4 times");
  assertEquals(w.row(rupee, "day", "2026-12-24")!.purchases, 4);

  const big = world([rupee], T0 - DAY);
  const days = (q: string) => {
    const m = /BETWEEN '(\S+)' AND '(\S+)'/.exec(q);
    return m ? (Date.parse(m[2]) - Date.parse(m[1])) / DAY + 1 : 0;
  };
  const large = fakeGoogle((a) => (a.what.endsWith("campaignDays") && days(a.query) > 10 ? { headers: { "content-length": "5000001" } } : null));
  assertEquals((await big.run("daily", large)).state, "ok");
  const read = large.asked.filter((a) => a.what.endsWith("campaignDays")).map((a) => days(a.query));
  assertEquals(read, [32, 16, 8, 8, 8, 8], "every day once, and the size that fitted is kept for the next pages");
});

Deno.test("the database calls: names, arguments, and no text of an error", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const db: RpcClient = {
    rpc: (name, args) => ({
      abortSignal: () => {
        calls.push([name, args]);
        const data = name === "ads_sync_targets" ? [{ ad_account_id: rupee.id, external_id: "9000000011", objective: null, is_new: true, awaited: true }] : 4;
        return Promise.resolve({ data, error: null });
      },
    }),
  };
  const store = createAdsStore(db);
  assertEquals(await store.targets(), [{ id: rupee.id, externalId: "9000000011", isNew: true, awaited: true }]);
  assertEquals(await store.write(rupee.id, [{ kind: "day" }]), 4);
  await store.done(rupee.id, { ok: true, readTo: "2026-12-24T09:00:00Z" }, true);
  await store.done(rupee.id, { ok: false, code: "google.924", status: "disconnected" }, true);
  await store.tokenRefused("google.1718");
  await store.operations(7);
  assertEquals(calls, [
    ["ads_sync_targets", { p_provider: "google_ads" }],
    ["ads_sync_write_google", { p_ad_account_id: rupee.id, p_rows: [{ kind: "day" }] }],
    ["ads_sync_done", { p_ad_account_id: rupee.id, p_read_to: "2026-12-24T09:00:00Z", p_error: null, p_status: null, p_history_read: true }],
    ["ads_sync_done", { p_ad_account_id: rupee.id, p_read_to: null, p_error: "google.924", p_status: "disconnected", p_history_read: false }],
    ["ads_sync_token_refused", { p_provider: "google_ads", p_error: "google.1718" }],
    ["sync_run_operations", { p_provider: "google_ads", p_operations: 7 }],
  ]);
});

Deno.test("only the signed cron call gets in, and LIVE_CALLS off calls nothing", async () => {
  const google = fakeGoogle();
  const lines: string[] = [];
  const request = new Request("https://x.test/sync-google-ads", { method: "POST", body: '{"job":"google_ads.spend.hourly"}' });
  const deps = { store: {} as SyncStore, fetch: google.fetch, log: (l: string) => void lines.push(l) };
  assertEquals((await handleSync(request, "sync-google-ads", [], { ...deps, live: true, cronSecret: "s".repeat(40) })).status, 401);
  for (const connector of createGoogleConnectors({} as Parameters<typeof createGoogleConnectors>[0])) {
    assertEquals(await runConnector(connector, { ...deps, live: false }), [{ state: "live_off" }]);
    assertEquals(connector.openFirst, true);
    assertEquals(connector.hosts, ["googleads.googleapis.com", "oauth2.googleapis.com"]);
  }
  assertEquals(google.asked.length, 0);
  assert(new SyncError("target", "x").status === null);
});

Deno.test("the rows that the database test writes are what the connector sends", async () => {
  // supabase/tests/integrations/04_google_ads.test.sql plays them against the real SQL: one flow, in two halves.
  const lines: string[] = [];
  for (const job of ["hourly", "daily"] as const) {
    const w = world([rupee], T0 - HOUR);
    await w.run(job, fakeGoogle());
    w.writes.forEach(({ rows }, i) => lines.push(`  ('${job}', ${i + 1}, $j$${JSON.stringify(rows)}$j$)`));
  }
  const sql = await Deno.readTextFile(new URL("../../tests/integrations/04_google_ads.test.sql", import.meta.url));
  assertEquals(sql.match(/-- BEGIN rows\r?\n([^]*?);\r?\n-- END rows/)?.[1].replaceAll("\r", ""), lines.join(",\n"));
});
