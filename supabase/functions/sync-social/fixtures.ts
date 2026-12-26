// Made-up answers of the three platforms for the tests (G-12, G-13). No account is connected yet, so nothing here was
// recorded: the shapes follow the platforms' references (docs/08 lists the pages). Every name, id and number is
// fictional; the tokens are words.

import type { FetchLike } from "../_shared/http.ts";
import type { SocialTarget } from "./social.ts";

export const META_TOKEN = "Fixture-System-User-Token-01";
export const PAGE_TOKEN = "Fixture-Page-Token-02";
export const GOOGLE = { client_id: "fixture-client.apps", client_secret: "Fixture-Client-Secret-03", refresh_token: "Fixture-Refresh-Token-04" };
export const GOOGLE_ACCESS = "Fixture-Access-Token-05";
export const LINKEDIN_TOKEN = "Fixture-Linkedin-Token-06";
export const SECRETS = [META_TOKEN, PAGE_TOKEN, ...Object.values(GOOGLE), GOOGLE_ACCESS, LINKEDIN_TOKEN];

const target = (n: number, platform: string, handle: string): SocialTarget => ({
  id: `f5000000-0000-4000-8000-00000000000${n}`,
  platform,
  handle,
  externalId: null,
  isNew: false,
  awaited: true,
});
export const ACCOUNT = {
  instagram: target(1, "instagram", "demo.foods"),
  facebook: target(2, "facebook", "demofoods"),
  unknown: target(3, "instagram", "not.ours"),
  youtube: target(4, "youtube", "demofoods"),
  channelId: target(5, "youtube", "UCaaaaaaaaaaaaaaaaaaaaaa"),
  linkedin: target(6, "linkedin", "demo-foods"),
};
export const IDS = { page: "100000000000001", instagram: "17800000000000001", channel: "UCdemofoods0000000000000", org: "9000001" };
const UPLOADS = "UUdemofoods0000000000000";

export interface Asked {
  url: URL;
  init: RequestInit;
}
export interface Answer {
  status: number;
  body?: unknown;
  headers?: Record<string, string>;
}
export const graphError = (code: number, more: object = {}, status = 400): Answer => ({
  status,
  body: { error: { message: `Fictional words of Meta with ${META_TOKEN} in them`, type: "OAuthException", code, fbtrace_id: "x", ...more } },
});
const ok = (body: unknown): Answer => ({ status: 200, body });
const metric = (name: string, value: number) => ({ name, period: "lifetime", values: [{ value }], id: `x/${name}` });
const total = (name: string, value: number) => ({ name, period: "day", total_value: { value }, id: `x/${name}` });
const next = "https://graph.facebook.com/v26.0/next?access_token=" + META_TOKEN;

const REELS = [
  { id: "17900000000000001", permalink: "https://www.instagram.com/reel/DEMOreel01/", timestamp: "2026-12-20T12:30:00+0000", figures: [900, 1500, 77] },
  { id: "17900000000000002", permalink: "https://www.instagram.com/p/DEMOpost02/", timestamp: "2026-12-18T12:30:00+0000", figures: [400, 610, 31] },
  { id: "17900000000000003", permalink: "https://www.instagram.com/p/DEMOpost03/", timestamp: "2026-12-10T12:30:00+0000", figures: null },
];
/** Meta answers only the figures that were asked for. */
const only = <T extends { name: string }>(names: string | null | undefined, all: T[]) => ({ data: all.filter((m) => names?.split(",").includes(m.name)) });
const inFields = (q: URLSearchParams) => /insights\.metric\(([^)]*)\)/.exec(q.get("fields") ?? "")?.[1];
const insightsOf = (names: string | null | undefined, f: number[] | null) =>
  only(names, f === null ? [] : [metric("reach", f[0]), metric("views", f[1]), metric("total_interactions", f[2])]);

function graph(url: URL, token: string): Answer {
  const path = url.pathname.replace(/^\/v[\d.]+\//, "");
  const q = url.searchParams;
  if (path === "me/accounts") {
    if (q.get("after") === null) {
      const instagram = { id: IDS.instagram, username: "Demo.Foods" };
      return ok({
        data: [{ id: IDS.page, username: "DemoFoods", access_token: PAGE_TOKEN, instagram_business_account: instagram }],
        paging: { cursors: { after: "PAGES2" }, next },
      });
    }
    // A Page nobody entered, and one the system user may see but not read.
    return ok({
      data: [
        { id: "100000000000002", username: "somebodyelse", access_token: "Fixture-Page-Token-99" },
        { id: "100000000000003", username: "seenonly" },
      ],
      paging: { cursors: { after: "PAGES3" } },
    });
  }
  if (path === IDS.instagram) return ok({ id: IDS.instagram, username: "demo.foods", followers_count: 1234 });
  if (path === `${IDS.instagram}/insights`) {
    const n = Math.round((Number(q.get("since")) - Date.parse("2026-12-20T08:00:00Z") / 1000) / 86_400);
    // Meta sends no saves for this account: missing, not 0.
    const all = [total("reach", 100 + n), total("views", 200 + n), total("total_interactions", 10 + n), total("shares", 0), total("website_clicks", 3)];
    return ok(only(q.get("metric"), all));
  }
  if (path === `${IDS.instagram}/media`) {
    const last = q.get("after") === "MEDIA2";
    const withInsights = q.get("fields")!.includes("insights");
    return ok({
      data: (last ? REELS.slice(2) : REELS.slice(0, 2)).map(({ figures, ...post }) => (withInsights ? { ...post, insights: insightsOf(inFields(q), figures) } : post)),
      paging: { cursors: { after: last ? "MEDIA3" : "MEDIA2" }, ...(last ? {} : { next }) },
    });
  }
  const reel = REELS.find((r) => path === `${r.id}/insights`);
  if (reel) return reel.figures === null ? graphError(100, { error_subcode: 2108006 }) : ok(insightsOf(q.get("metric"), reel.figures));
  if (token !== PAGE_TOKEN) return graphError(190, {}, 401);
  if (path === IDS.page) return ok({ id: IDS.page, username: "DemoFoods", followers_count: 500 });
  if (path === `${IDS.page}/insights`) {
    const daily = (name: string, value: (n: number) => number) => ({
      name,
      period: "day",
      values: ["2026-12-22T08:00:00+0000", "2026-12-23T08:00:00+0000", "2026-12-24T08:00:00+0000"].map((end_time, n) => ({ value: value(n), end_time })),
    });
    return ok(only(q.get("metric"), [daily("page_follows", (n) => 490 + n), daily("page_media_view", (n) => 70 + n), daily("page_post_engagements", (n) => n)]));
  }
  if (path === `${IDS.page}/published_posts`) {
    return ok({
      data: [
        {
          id: `${IDS.page}_555000111`,
          permalink_url: "https://www.facebook.com/demofoods/posts/pfbid0DEMO",
          created_time: "2026-12-21T06:00:00+0000",
          reactions: { data: [], summary: { total_count: 12 } },
          comments: { data: [], summary: { total_count: 3 } },
          shares: { count: 2 },
          insights: only(inFields(q), [metric("post_media_view", 333), metric("post_total_media_view_unique", 222)]),
        },
        {
          id: `${IDS.page}_555000222`,
          permalink_url: "https://www.facebook.com/demofoods/posts/555000222",
          created_time: "2026-12-22T06:00:00+0000",
          reactions: { data: [], summary: { total_count: 1 } },
          comments: { data: [], summary: { total_count: 0 } },
        },
      ],
      paging: { cursors: { after: "FEED2" } },
    });
  }
  return graphError(100, { error_subcode: 33 });
}

const googleError = (code: number, reason: string): Answer => ({ status: code, body: { error: { code, errors: [{ reason }] } } });

function google(url: URL, init: RequestInit): Answer {
  const q = url.searchParams;
  if (url.hostname === "oauth2.googleapis.com") {
    const sent = new URLSearchParams(String(init.body));
    if (sent.get("refresh_token") !== GOOGLE.refresh_token) return { status: 400, body: { error: "invalid_grant" } };
    return ok({ access_token: GOOGLE_ACCESS, expires_in: 3599, token_type: "Bearer" });
  }
  if (url.hostname === "youtubeanalytics.googleapis.com") {
    if (q.get("ids") !== `channel==${IDS.channel}`) return googleError(403, "forbidden");
    return ok({ kind: "youtubeAnalytics#resultTable", columnHeaders: [], rows: [["2026-12-21", 40, 4, 1, 0], ["2026-12-22", 45, 5, 0, 2]] });
  }
  if (url.pathname === "/youtube/v3/channels") {
    if (q.get("forHandle") === "demofoods" || q.get("id") === IDS.channel) {
      return ok({
        items: [{
          id: IDS.channel,
          snippet: { title: "Fictional", customUrl: "@demofoods" },
          contentDetails: { relatedPlaylists: { likes: "", uploads: UPLOADS } },
          statistics: { viewCount: "99999", subscriberCount: "1230", hiddenSubscriberCount: false, videoCount: "3" },
        }],
      });
    }
    if (q.get("id") === ACCOUNT.channelId.handle) {
      const contentDetails = { relatedPlaylists: { uploads: "UUaaaaaaaaaaaaaaaaaaaaaa" } };
      return ok({ items: [{ id: ACCOUNT.channelId.handle, snippet: {}, contentDetails, statistics: { subscriberCount: "0", hiddenSubscriberCount: true } }] });
    }
    return ok({ kind: "youtube#channelListResponse", pageInfo: { totalResults: 0 } });
  }
  if (url.pathname === "/youtube/v3/playlistItems") {
    if (q.get("playlistId") !== UPLOADS) return googleError(404, "playlistNotFound");
    const old = q.get("pageToken") === "OLD";
    const items = old ? [["oldvideo001", "2026-10-01T00:00:00Z"]] : [["demovideo01", "2026-12-19T10:00:00Z"], ["demovideo02", "2026-12-15T10:00:00Z"]];
    return ok({
      items: items.map(([videoId, videoPublishedAt]) => ({ contentDetails: { videoId, videoPublishedAt } })),
      nextPageToken: old ? "OLDER" : "OLD",
    });
  }
  if (url.pathname === "/youtube/v3/videos") {
    return ok({
      items: q.get("id")!.split(",").map((id, n) => ({
        id,
        snippet: { publishedAt: n === 0 ? "2026-12-19T10:00:00Z" : "2026-12-15T10:00:00Z" },
        // The second one hides its likes.
        statistics: n === 0 ? { viewCount: "820", likeCount: "31", commentCount: "4" } : { viewCount: "15", commentCount: "0" },
      })),
    });
  }
  return { status: 404 };
}

function linkedin(url: URL): Answer {
  const path = url.pathname.replace("/rest/", "");
  const q = url.search;
  if (path === "organizations") return ok({ elements: q.includes("vanityName=demo-foods") ? [{ id: Number(IDS.org), vanityName: "demo-foods" }] : [] });
  if (path === `networkSizes/urn%3Ali%3Aorganization%3A${IDS.org}`) return ok({ firstDegreeSize: 321 });
  if (path === "posts") {
    if (url.searchParams.get("start") !== "0") return ok({ elements: [] });
    const post = (id: string, at: string, lifecycleState = "PUBLISHED") => ({ id, lifecycleState, publishedAt: Date.parse(at), createdAt: Date.parse(at) });
    return ok({
      elements: [
        post("urn:li:share:7001", "2026-12-21T05:00:00Z"),
        post("urn:li:ugcPost:7002", "2026-12-20T05:00:00Z"),
        post("urn:li:share:7003", "2026-12-19T05:00:00Z", "DRAFT"),
      ],
    });
  }
  if (path === "organizationalEntityShareStatistics") {
    if (q.includes("shares=List")) {
      const totalShareStatistics = { impressionCount: 90, uniqueImpressionsCount: 60, likeCount: 7, commentCount: 1, shareCount: 2, clickCount: 5 };
      return ok({ elements: [{ share: "urn:li:share:7001", totalShareStatistics }] });
    }
    if (q.includes("ugcPosts=List")) return ok({ elements: [] });
    const range = /start:(\d+),end:(\d+)/.exec(q)!;
    const elements = [];
    for (let start = Number(range[1]); start < Number(range[2]); start += 86_400_000) {
      const totalShareStatistics = { impressionCount: 50, uniqueImpressionsCounts: 30, likeCount: -1, commentCount: 0, shareCount: 1, clickCount: 2 };
      elements.push({ timeRange: { start, end: start + 86_400_000 }, totalShareStatistics });
    }
    return ok({ elements });
  }
  return { status: 404 };
}

/** The three platforms; `override` may answer first (null: the platform does). asked: every request, in order. */
export function fakePlatforms(override: (asked: Asked) => Answer | Error | null = () => null) {
  const asked: Asked[] = [];
  const fetch: FetchLike = (input, init) => {
    const one = { url: new URL(input), init };
    asked.push(one);
    const token = String((init.headers as Record<string, string>)?.Authorization ?? "").replace("Bearer ", "");
    const { hostname } = one.url;
    const platform = () => (hostname === "graph.facebook.com" ? graph(one.url, token) : hostname === "api.linkedin.com" ? linkedin(one.url) : google(one.url, init));
    const answer = override(one) ?? platform();
    if (answer instanceof Error) return Promise.reject(answer);
    return Promise.resolve(new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status, headers: answer.headers }));
  };
  return { fetch, asked };
}
