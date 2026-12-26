// deno test (from supabase/functions/sync-social). The three social connectors on the real runner, over made-up
// platforms (fixtures.ts) and an in-memory store. No network (G-12). The SQL is tested in
// supabase/tests/integrations/05_social_sync.test.sql, with the rows that the last test here compares.
import { assert, assertEquals } from "@std/assert";
import type { TargetOutcome } from "../_shared/connector.ts";
import { type Finish, handleSync, type Resume, type RpcClient, runConnector, type SyncStore } from "../_shared/runner.ts";
import { Secret } from "../_shared/vault.ts";
import { ACCOUNT, type Answer, type Asked, fakePlatforms, GOOGLE, graphError, IDS, LINKEDIN_TOKEN, META_TOKEN, PAGE_TOKEN, SECRETS } from "./fixtures.ts";
import { createLinkedinConnector, VERSION } from "./linkedin.ts";
import { createMetaSocialConnector, GRAPH_VERSION } from "./meta_social.ts";
import { createSocialStore, dayIn, dayStart, figure, mapRecord, PACIFIC, type Row, type SocialStore, type SocialTarget } from "./social.ts";
import { createYoutubeConnector } from "./youtube.ts";

/** 02:30 on 25 December in India, 13:00 on the 24th in Los Angeles. */
const T0 = Date.parse("2026-12-24T21:00:00Z");
const HOUR = 3_600_000;
type Kind = "meta" | "youtube" | "linkedin";
const TOKEN: Record<Kind, string> = { meta: META_TOKEN, youtube: JSON.stringify(GOOGLE), linkedin: LINKEDIN_TOKEN };

function world(kind: Kind, entered: SocialTarget[], { cost = 0, token = TOKEN[kind] }: { cost?: number; token?: string } = {}) {
  const targets = structuredClone(entered);
  const clock = { t: T0 };
  const lines: string[] = [];
  const stored: string[] = [];
  const finished: Finish[] = [];
  /** What each write carried, and the rows by their natural keys. */
  const writes: { account: string; rows: Row[] }[] = [];
  const rows = new Map<string, Row>();
  const done: { account: string; outcome: TargetOutcome }[] = [];
  const notes: string[] = [];
  const refused: string[] = [];
  let resume: Resume | null = null;
  let complete: string | null = null;
  const store: SyncStore = {
    connections: () => Promise.resolve([{ id: "c1", ready: true }]),
    start: () => Promise.resolve({ state: "started", runId: "r1", accountRef: null, resume, lastComplete: complete ? new Date(complete) : null }),
    secret: () => Promise.resolve(new Secret(token)),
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
  const key = (account: string, r: Row) => [account, r.kind, r.date ?? r.id].join("/");
  const social: SocialStore = {
    targets: () => Promise.resolve(structuredClone(targets)),
    write: (account, batch) => {
      writes.push({ account, rows: structuredClone(batch) });
      for (const r of batch) rows.set(key(account, r), { ...rows.get(key(account, r)), ...r });
      return Promise.resolve(batch.length);
    },
    done: (account, outcome, note) => {
      done.push({ account, outcome });
      if (note) notes.push(`${account} ${note}`);
      // As public.social_sync_done and social_sync_targets do.
      if (outcome.ok) Object.assign(targets.find((t) => t.id === account)!, { awaited: false, isNew: false });
      return Promise.resolve();
    },
    tokenRefused: (provider, code) => {
      refused.push(`${provider} ${code}`);
      return Promise.resolve();
    },
  };
  const make = { meta: createMetaSocialConnector, youtube: createYoutubeConnector, linkedin: createLinkedinConnector }[kind];
  const run = async (platforms: ReturnType<typeof fakePlatforms>, live = true) => {
    // A new connector each time, as each call of the function makes one.
    const [out] = await runConnector(make(social, () => clock.t), {
      store,
      fetch: (input, init) => {
        clock.t += cost;
        return platforms.fetch(input, init);
      },
      live,
      log: (line) => lines.push(line),
      now: () => clock.t,
      sleep: (ms) => {
        clock.t += ms;
        return Promise.resolve();
      },
    });
    return out;
  };
  /** The rows of one kind of an account, in the order of their keys. */
  const of = (account: SocialTarget, kind: string) =>
    [...rows].filter(([k]) => k.startsWith(`${account.id}/${kind}/`)).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, { kind: _, ...r }]) => r);
  return { clock, lines, stored, finished, writes, rows, done, notes, refused, targets, run, of };
}
/** Another answer where the address has this in it. */
const instead = (match: string, answer: Answer | Error | (() => Answer | null)) => (asked: Asked) =>
  asked.url.href.includes(match) ? (typeof answer === "function" ? answer() : answer) : null;
const throws = (work: () => unknown) => {
  try {
    work();
    return false;
  } catch {
    return true;
  }
};
const headersOf = (asked: Asked) => asked.init.headers as Record<string, string>;

Deno.test("figures: whole numbers, sums only of parts that were all sent; missing is not 0", () => {
  assertEquals(
    [figure(12), figure("1230"), figure(0), figure(undefined), figure(null), figure([1, "2", 3]), figure([1, undefined]), figure([]), figure([3, -1]), figure([-1, 0])],
    [12, 1230, 0, null, null, 6, null, null, 2, 0],
  );
  for (const bad of ["1.5", "abc", {}, NaN, 1e21, true]) assert(throws(() => figure(bad)), `${bad} is no figure`);
  assertEquals(mapRecord({ kind: "day", date: "2026-12-24", figures: { reach: 0, saves: undefined } }), { kind: "day", date: "2026-12-24", reach: 0 });
  assertEquals(mapRecord({ kind: "day", date: "2026-12-24", figures: { saves: null } }), null, "a day without any figure is no row");
  assert(throws(() => mapRecord({ kind: "day", date: null, figures: { reach: 1 } })));
  assert(throws(() => mapRecord({ kind: "post", id: "1", url: null, at: 0, figures: {} })));
});

Deno.test("days: the platform's own, over clock changes too", () => {
  assertEquals([dayIn(T0, PACIFIC), dayIn(T0, "Asia/Kolkata"), dayIn(T0, "UTC")], ["2026-12-24", "2026-12-25", "2026-12-24"]);
  const starts = [
    ["2026-12-24", PACIFIC, "2026-12-24T08"],
    ["2026-07-01", PACIFIC, "2026-07-01T07"],
    ["2026-03-08", PACIFIC, "2026-03-08T08"],
    ["2026-03-09", PACIFIC, "2026-03-09T07"],
    ["2026-11-01", PACIFIC, "2026-11-01T07"],
    ["2026-11-02", PACIFIC, "2026-11-02T08"],
    ["2026-12-24", "UTC", "2026-12-24T00"],
  ];
  assertEquals(starts.map(([day, zone]) => new Date(dayStart(day, zone)).toISOString().slice(0, 13)), starts.map((s) => s[2]));
});

Deno.test("Instagram: found by its handle; followers of today, days that are over, posts over pages", async () => {
  const w = world("meta", [ACCOUNT.instagram]);
  const out = await w.run(fakePlatforms());
  assertEquals([out.state, out.error, out.targets_failed, out.rows_failed], ["ok", null, 0, 0]);
  assertEquals(w.of(ACCOUNT.instagram, "profile"), [{ id: IDS.instagram, handle: "demo.foods" }]);
  assertEquals(
    w.of(ACCOUNT.instagram, "day"),
    [
      { date: "2026-12-21", reach: 101, impressions: 201, engagements: 11, shares: 0, link_clicks: 3 },
      { date: "2026-12-22", reach: 102, impressions: 202, engagements: 12, shares: 0, link_clicks: 3 },
      { date: "2026-12-23", reach: 103, impressions: 203, engagements: 13, shares: 0, link_clicks: 3 },
      { date: "2026-12-24", followers: 1234 },
    ],
    "no saves in Meta's answer: none in the row",
  );
  assertEquals(
    w.of(ACCOUNT.instagram, "post"),
    [
      { id: "17900000000000001", url: "https://www.instagram.com/reel/DEMOreel01/", published_at: "2026-12-20T12:30:00.000Z", reach: 900, engagements: 77, views: 1500 },
      { id: "17900000000000002", url: "https://www.instagram.com/p/DEMOpost02/", published_at: "2026-12-18T12:30:00.000Z", reach: 400, engagements: 31, views: 610 },
      { id: "17900000000000003", url: "https://www.instagram.com/p/DEMOpost03/", published_at: "2026-12-10T12:30:00.000Z" },
    ],
    "a post without figures has none, not 0",
  );
});

Deno.test("Facebook: with the Page's own token; one request for the days; interactions added up", async () => {
  const p = fakePlatforms();
  const w = world("meta", [ACCOUNT.facebook]);
  assertEquals((await w.run(p)).state, "ok");
  assertEquals(
    w.of(ACCOUNT.facebook, "day"),
    [
      { date: "2026-12-21", followers: 490, impressions: 70, engagements: 0 },
      { date: "2026-12-22", followers: 491, impressions: 71, engagements: 1 },
      { date: "2026-12-23", followers: 492, impressions: 72, engagements: 2 },
      { date: "2026-12-24", followers: 500 },
    ],
    "no reach was sent: none in the row",
  );
  assertEquals(
    w.of(ACCOUNT.facebook, "post").map((r) => [r.id, r.views, r.reach, r.engagements]),
    [[`${IDS.page}_555000111`, 333, 222, 17], [`${IDS.page}_555000222`, undefined, undefined, 1]],
  );
  assertEquals(p.asked.filter((a) => a.url.pathname.endsWith("/insights")).length, 1);
  for (const asked of p.asked) {
    assertEquals(headersOf(asked).Authorization, `Bearer ${asked.url.pathname.includes(IDS.page) ? PAGE_TOKEN : META_TOKEN}`, asked.url.pathname);
  }
});

Deno.test("Meta: one API version, tokens in the header only, Pages nobody entered are not read", async () => {
  const p = fakePlatforms();
  await world("meta", [ACCOUNT.instagram, ACCOUNT.facebook]).run(p);
  assert(p.asked.length > 8);
  for (const { url } of p.asked) {
    assert(url.pathname.startsWith(`/${GRAPH_VERSION}/`), url.pathname);
    assert(!SECRETS.some((s) => decodeURIComponent(url.href).includes(s)), "a token in an address");
    assert(!url.href.includes("100000000000002"), "somebody else's Page");
  }
});

Deno.test("an account that is not found, or refused, fails alone; a fault further on is not a lost account", async () => {
  const w = world("meta", [ACCOUNT.instagram, ACCOUNT.facebook, ACCOUNT.unknown]);
  const out = await w.run(fakePlatforms(instead(`/${IDS.instagram}?`, graphError(10))));
  assertEquals([out.state, out.targets_total, out.targets_failed], ["partial", 3, 2]);
  assertEquals(w.done.filter((d) => !d.outcome.ok), [
    { account: ACCOUNT.instagram.id, outcome: { ok: false, code: "graph.10", status: "access_removed" } },
    { account: ACCOUNT.unknown.id, outcome: { ok: false, code: "http_404", status: "access_removed" } },
  ]);
  assertEquals(w.of(ACCOUNT.facebook, "post").length, 2, "Facebook was read");
  const later = world("meta", [ACCOUNT.instagram]);
  await later.run(fakePlatforms(instead("/insights?", graphError(10))));
  assertEquals(later.done.at(-1)?.outcome, { ok: false, code: "graph.10", status: null });
});

Deno.test("a refused token: the system user's stops the run and marks every account; a Page's only that Page", async () => {
  const w = world("meta", [ACCOUNT.instagram, ACCOUNT.facebook]);
  const out = await w.run(fakePlatforms(instead("me/accounts", graphError(190, { error_subcode: 463 }, 401))));
  assertEquals([out.state, out.error, w.finished[0].connectionStatus, w.refused, w.rows.size], ["failed", "graph.190", "token_expired", ["meta graph.190"], 0]);
  const page = world("meta", [ACCOUNT.instagram, ACCOUNT.facebook]);
  const two = await page.run(fakePlatforms(instead(`/${IDS.page}?`, graphError(190, {}, 401))));
  assertEquals([two.state, page.refused, page.finished[0].connectionStatus], ["partial", [], null]);
  assertEquals(page.done.find((d) => d.account === ACCOUNT.facebook.id)?.outcome, { ok: false, code: "graph.190", status: "token_expired" });
  assertEquals(page.of(ACCOUNT.instagram, "post").length, 3, "Instagram was read");
});

Deno.test("one post that cannot give figures: the others are asked one by one", async () => {
  const w = world("meta", [ACCOUNT.instagram]);
  const refuse = (asked: Asked) =>
    asked.url.pathname.endsWith("/media") && asked.url.searchParams.get("fields")!.includes("insights") ? graphError(100, { error_subcode: 2108006 }) : null;
  assertEquals((await w.run(fakePlatforms(refuse))).state, "ok");
  assertEquals(w.of(ACCOUNT.instagram, "post").map((r) => r.reach), [900, 400, undefined]);
});

Deno.test("a figure that Meta retired is left out and said; the account and its other figures are read", async () => {
  // Meta refuses every request that names one of these, however it is asked for.
  const without = (...names: string[]) => (asked: Asked) => {
    const named = `${asked.url.searchParams.get("metric")},${/insights\.metric\(([^)]*)\)/.exec(asked.url.searchParams.get("fields") ?? "")?.[1]}`.split(",");
    return names.some((n) => named.includes(n)) ? graphError(100) : null;
  };
  const p = fakePlatforms(without("website_clicks", "post_media_view"));
  const w = world("meta", [ACCOUNT.instagram, ACCOUNT.facebook]);
  const out = await w.run(p);
  assertEquals([out.state, out.error, out.targets_failed, w.finished[0].upToDate], ["partial", "unusable_rows", 0, true], "said in the run, and Meta is not out of date");
  assertEquals(w.done.map((d) => d.outcome.ok), [true, true]);
  assertEquals(w.notes, [`${ACCOUNT.instagram.id} unusable_rows`, `${ACCOUNT.facebook.id} unusable_rows`]);
  assertEquals(w.of(ACCOUNT.instagram, "day")[0], { date: "2026-12-21", reach: 101, impressions: 201, engagements: 11, shares: 0 });
  assertEquals(w.of(ACCOUNT.instagram, "post").length, 3);
  assertEquals(w.of(ACCOUNT.facebook, "post").map((r) => [r.views, r.reach, r.engagements]), [[undefined, 222, 17], [undefined, undefined, 1]]);
  // Learned once: one request a day after that.
  assertEquals(p.asked.filter((a) => a.url.pathname === `/${GRAPH_VERSION}/${IDS.instagram}/insights`).length, 3 + 1 + 6);
  // Every figure refused: something else is wrong, and the account says so.
  const all = world("meta", [ACCOUNT.instagram]);
  await all.run(fakePlatforms(instead("/insights?", graphError(100))));
  assertEquals(all.done.at(-1)?.outcome, { ok: false, code: "graph.100", status: null });
  const youtube = world("youtube", [ACCOUNT.youtube]);
  assertEquals((await youtube.run(fakePlatforms(instead("youtubeanalytics", { status: 400 })))).error, "unusable_rows");
  assertEquals([youtube.done[0].outcome.ok, youtube.of(ACCOUNT.youtube, "post").length], [true, 2]);
});

Deno.test("limits: waits, slows down past 75%, leaves an account that has to wait too long", async () => {
  const w = world("meta", [ACCOUNT.instagram]);
  let n = 0;
  await w.run(fakePlatforms(instead(`/${IDS.instagram}?`, () => (n++ === 0 ? graphError(4) : null))));
  assertEquals([w.clock.t - T0, w.done[0].outcome.ok], [1000, true]);
  const usage = (more: object) => ({ "x-business-use-case-usage": JSON.stringify({ x: [more] }) });
  const slow = world("meta", [ACCOUNT.instagram]);
  const profile = { id: IDS.instagram, username: "demo.foods", followers_count: 5 };
  await slow.run(fakePlatforms(instead(`/${IDS.instagram}?`, { status: 200, body: profile, headers: usage({ call_count: 80 }) })));
  assertEquals(slow.clock.t - T0, 5000);
  const long = world("meta", [ACCOUNT.instagram, ACCOUNT.facebook]);
  const out = await long.run(fakePlatforms(instead(`/${IDS.instagram}?`, { ...graphError(80_002), headers: usage({ estimated_time_to_regain_access: 30 }) })));
  assertEquals([out.state, out.error, out.more], ["partial", "rate_limited", true]);
  assertEquals(long.of(ACCOUNT.facebook, "post").length, 2, "the other one was read");
});

Deno.test("YouTube: subscribers, the owner's days, and videos until they are too old", async () => {
  const p = fakePlatforms();
  const w = world("youtube", [ACCOUNT.youtube]);
  assertEquals((await w.run(p)).state, "ok");
  assertEquals(w.of(ACCOUNT.youtube, "profile"), [{ id: IDS.channel, handle: "@demofoods" }]);
  assertEquals(w.of(ACCOUNT.youtube, "day"), [
    { date: "2026-12-21", impressions: 40, engagements: 5, shares: 0 },
    { date: "2026-12-22", impressions: 45, engagements: 7, shares: 2 },
    { date: "2026-12-24", followers: 1230 },
  ]);
  assertEquals(
    w.of(ACCOUNT.youtube, "post"),
    [
      { id: "demovideo01", url: "https://www.youtube.com/watch?v=demovideo01", published_at: "2026-12-19T10:00:00.000Z", engagements: 35, views: 820 },
      { id: "demovideo02", url: "https://www.youtube.com/watch?v=demovideo02", published_at: "2026-12-15T10:00:00.000Z", views: 15 },
    ],
    "hidden likes: the sum is not known",
  );
  assertEquals(p.asked.filter((a) => a.url.hostname === "oauth2.googleapis.com").length, 1, "one token for the run");
  assert(!p.asked.some((a) => a.url.searchParams.get("pageToken") === "OLDER"), "an old page is the end");
  assert(p.asked.every((a) => !SECRETS.some((s) => decodeURIComponent(a.url.href).includes(s))));
});

Deno.test("YouTube: somebody else's channel, with hidden subscribers and no uploads: nothing is made up", async () => {
  const w = world("youtube", [ACCOUNT.channelId, { ...ACCOUNT.youtube, handle: "nosuchchannel" }]);
  const out = await w.run(fakePlatforms());
  assertEquals([out.state, out.targets_failed], ["partial", 1]);
  assertEquals([...w.rows.values()], [{ kind: "profile", id: ACCOUNT.channelId.handle, handle: ACCOUNT.channelId.handle }]);
  assertEquals(w.done.map((d) => d.outcome.ok), [false, true]);
});

Deno.test("YouTube: a refused refresh token, half a secret, and the day's units used up", async () => {
  const w = world("youtube", [ACCOUNT.youtube], { token: JSON.stringify({ ...GOOGLE, refresh_token: "Fixture-Old-Token-07" }) });
  const out = await w.run(fakePlatforms());
  assertEquals([out.state, out.error, w.refused], ["failed", "http_400", ["youtube http_400"]]);
  const half = world("youtube", [ACCOUNT.youtube], { token: "just-a-token-text" });
  assertEquals([(await half.run(fakePlatforms())).error, half.finished[0].connectionStatus], ["token_missing", "token_expired"]);
  const spent = world("youtube", [ACCOUNT.youtube]);
  const used = { status: 403, body: { error: { code: 403, errors: [{ reason: "quotaExceeded" }] } } };
  const third = await spent.run(fakePlatforms(instead("/channels", used)));
  assertEquals([third.error, third.more, spent.refused.length], ["rate_limited", true, 0]);
});

Deno.test("LinkedIn: found by its name; UTC days; a post that LinkedIn leaves out has 0, as its reference says", async () => {
  const p = fakePlatforms();
  const w = world("linkedin", [ACCOUNT.linkedin]);
  assertEquals((await w.run(p)).state, "ok");
  assertEquals(w.of(ACCOUNT.linkedin, "day"), [
    ...["2026-12-21", "2026-12-22", "2026-12-23"].map((date) => ({ date, reach: 30, impressions: 50, engagements: 0, shares: 1, link_clicks: 2 })),
    { date: "2026-12-24", followers: 321 },
  ]);
  assertEquals(
    w.of(ACCOUNT.linkedin, "post"),
    [
      { id: "urn:li:share:7001", url: "https://www.linkedin.com/feed/update/urn:li:share:7001", published_at: "2026-12-21T05:00:00.000Z", reach: 60, engagements: 10, views: 90 },
      { id: "urn:li:ugcPost:7002", url: "https://www.linkedin.com/feed/update/urn:li:ugcPost:7002", published_at: "2026-12-20T05:00:00.000Z", reach: 0, engagements: 0, views: 0 },
    ],
    "a draft is not a post",
  );
  for (const asked of p.asked) assertEquals([headersOf(asked)["Linkedin-Version"], headersOf(asked)["X-Restli-Protocol-Version"]], [VERSION, "2.0.0"]);
  const refused = world("linkedin", [ACCOUNT.linkedin]);
  await refused.run(fakePlatforms(instead("networkSizes", { status: 403, body: { message: "Fictional words" } })));
  assertEquals(refused.done[0].outcome, { ok: false, code: "http_403", status: "access_removed" });
  for (const step of ["timeIntervals", "posts?", "shares=List"]) {
    const further = world("linkedin", [ACCOUNT.linkedin]);
    await further.run(fakePlatforms(instead(step, { status: 403 })));
    assertEquals(further.done[0].outcome, { ok: false, code: "http_403", status: null }, `${step}: a fault, not a lost account`);
  }
  const expired = world("linkedin", [ACCOUNT.linkedin]);
  await expired.run(fakePlatforms(instead("api.linkedin.com", { status: 401 })));
  assertEquals(expired.refused, ["linkedin http_401"]);
});

Deno.test("the first read goes back 30 days; the same night twice gives the same rows; half a first read is none", async () => {
  const fresh = { ...ACCOUNT.instagram, isNew: true };
  const w = world("meta", [fresh]);
  await w.run(fakePlatforms());
  const days = w.of(fresh, "day").map((r) => r.date);
  assertEquals([days.length, days[0], days.at(-2)], [31, "2026-11-24", "2026-12-23"]);
  const before = JSON.stringify([...w.rows]);
  w.clock.t += 20 * 60_000;
  await w.run(fakePlatforms());
  assertEquals(JSON.stringify([...w.rows]), before);
  const half = world("meta", [fresh]);
  let n = 0;
  await half.run(fakePlatforms(instead("/insights?", () => (++n > 12 ? graphError(200) : null))));
  assertEquals([half.targets[0].isNew, half.done.at(-1)?.outcome.ok], [true, false]);
  half.clock.t += HOUR;
  await half.run(fakePlatforms());
  assertEquals([half.of(fresh, "day")[0].date, half.targets[0].isNew], ["2026-11-24", false]);
});

Deno.test("after ten days without a sync no day is left out", async () => {
  const w = world("linkedin", [ACCOUNT.linkedin]);
  await w.run(fakePlatforms());
  w.clock.t += 10 * 24 * HOUR;
  await w.run(fakePlatforms());
  const days = w.of(ACCOUNT.linkedin, "day").filter((r) => r.reach !== undefined).map((r) => r.date);
  assertEquals([days.length, days[0], days.at(-1)], [13, "2026-12-21", "2027-01-02"]);
});

Deno.test("60 accounts at 1.2 s a request: all are read every night, and nothing is out of date", async () => {
  // Every made-up account answers as the one in the fixtures.
  const many = Array.from({ length: 60 }, (_, i): SocialTarget => ({
    ...ACCOUNT.instagram,
    id: `f5000000-0000-4000-8000-0000000001${String(i).padStart(2, "0")}`,
    externalId: IDS.instagram,
  }));
  const w = world("meta", many, { cost: 1200 });
  let oldest = 0;
  for (let night = 0; night < 3; night += 1) {
    // :17, :37 and :57 from 20:00 to 03:59 UTC: 24 times.
    for (let run = 0; run < 24; run += 1) {
      w.clock.t = Date.parse("2026-12-24T20:17:00Z") + night * 24 * HOUR + run * 20 * 60_000;
      const good = w.finished.findLast((f) => f.completeAt !== null)?.completeAt;
      if (night > 0) oldest = Math.max(oldest, good ? (w.clock.t - Date.parse(good)) / HOUR : Infinity);
      await w.run(fakePlatforms());
    }
  }
  assertEquals(new Set(w.done.filter((d) => d.outcome.ok).map((d) => d.account)).size, 60);
  assert(oldest < 30, `good up to ${oldest.toFixed(1)} hours ago; the alert opens at 30`);
});

Deno.test("nothing secret, and no platform's words, in what is logged or stored", async () => {
  const failures: (Answer | Error)[] = [
    graphError(1),
    graphError(100),
    graphError(999),
    { status: 500, body: META_TOKEN },
    { status: 502 },
    { status: 429, headers: { "retry-after": "100000" } },
    new Error(`connect ${META_TOKEN}`),
  ];
  for (const failure of failures) {
    for (const kind of ["meta", "youtube", "linkedin"] as const) {
      const w = world(kind, [{ meta: ACCOUNT.instagram, youtube: ACCOUNT.youtube, linkedin: ACCOUNT.linkedin }[kind]]);
      let n = 0;
      const out = await w.run(fakePlatforms((a) => (a.url.hostname !== "oauth2.googleapis.com" && ++n > 2 ? failure : null)));
      const text = JSON.stringify([w.lines, w.stored, w.done, w.refused, out]);
      assert(!SECRETS.some((s) => text.includes(s)) && !/Fictional words|demo\.foods|DEMO/.test(text), `${kind}: ${text}`);
      assert(out.state !== "ok", kind);
    }
  }
});

Deno.test("only the signed cron call gets in, and LIVE_CALLS off calls nothing", async () => {
  const w = world("meta", [ACCOUNT.instagram]);
  const p = fakePlatforms();
  assertEquals([(await w.run(p, false)).state, p.asked.length, w.rows.size], ["live_off", 0, 0]);
  const none = {} as SocialStore;
  const connectors = [createMetaSocialConnector(none), createYoutubeConnector(none), createLinkedinConnector(none)];
  const deps = { store: {} as SyncStore, fetch: p.fetch, live: true, log: () => {}, cronSecret: "Fixture-Cron-Secret-0123456789abcdef" };
  const res = await handleSync(new Request("https://x.test/sync-social", { method: "POST", body: '{"job":"meta.social.daily"}' }), "sync-social", connectors, deps);
  assertEquals([res.status, p.asked.length], [401, 0]);
  const sql = await Deno.readTextFile(new URL("../../migrations/20261226183000_14h_social_cron.sql", import.meta.url));
  for (const c of connectors) assert(sql.includes(`('${c.job}', 'sync-social', '${c.provider}', 'daily'`), `${c.job} is scheduled`);
});

Deno.test("the database calls: names, arguments, and no text of an error", async () => {
  const calls: [string, Record<string, unknown>][] = [];
  const db = (data: unknown): RpcClient => ({
    rpc: (name, args) => {
      calls.push([name, args]);
      return { abortSignal: () => Promise.resolve({ data, error: null }) };
    },
  });
  const row = { social_account_id: "a1", platform: "instagram", handle: "demo", external_id: null, is_new: true, awaited: true };
  assertEquals(await createSocialStore(db([row])).targets("meta"), [{ id: "a1", platform: "instagram", handle: "demo", externalId: null, isNew: true, awaited: true }]);
  const store = createSocialStore(db(3));
  assertEquals(await store.write("a1", [{ kind: "profile", id: "1" }]), 3);
  await store.done("a1", { ok: true, readTo: "2026-12-24T21:00:00.000Z" });
  await store.done("a1", { ok: false, code: "graph.10", status: "access_removed" });
  await store.tokenRefused("meta", "graph.190");
  assertEquals(calls, [
    ["social_sync_targets", { p_provider: "meta" }],
    ["social_sync_write", { p_social_account_id: "a1", p_rows: [{ kind: "profile", id: "1" }] }],
    ["social_sync_done", { p_social_account_id: "a1", p_read_to: "2026-12-24T21:00:00.000Z", p_error: null, p_status: null, p_note: null }],
    ["social_sync_done", { p_social_account_id: "a1", p_read_to: null, p_error: "graph.10", p_status: "access_removed", p_note: null }],
    ["social_sync_token_refused", { p_provider: "meta", p_error: "graph.190" }],
  ]);
});

Deno.test("the rows that the database test writes are what the connectors send", async () => {
  // supabase/tests/integrations/05_social_sync.test.sql plays them against the real SQL: one flow, in two halves.
  const lines: string[] = [];
  const all = [["meta", ACCOUNT.instagram], ["meta", ACCOUNT.facebook], ["youtube", ACCOUNT.youtube], ["linkedin", ACCOUNT.linkedin]] as const;
  for (const [kind, account] of all) {
    const w = world(kind, [account]);
    await w.run(fakePlatforms());
    w.writes.forEach(({ rows }, i) => lines.push(`  ('${account.platform}', ${i + 1}, $j$${JSON.stringify(rows)}$j$)`));
  }
  const sql = await Deno.readTextFile(new URL("../../tests/integrations/05_social_sync.test.sql", import.meta.url));
  assertEquals(sql.match(/-- BEGIN rows\r?\n([^]*?);\r?\n-- END rows/)?.[1].replaceAll("\r", ""), lines.join(",\n"));
});
