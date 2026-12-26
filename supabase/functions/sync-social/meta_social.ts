// Instagram and Facebook Pages (P3-T05, docs/08), through Meta's Graph API and the one Meta connection, which it
// shares with the ads jobs (sync-meta).
//
// The token is the system user's. Facebook answers questions about a Page only to that Page's own token, so each run
// asks for the Pages the system user was given (me/accounts), which come with their tokens. Those stay in memory, as
// Secrets, for the run. Tokens go into the Authorization header only: Meta's own "next" links carry them, so only
// their cursor is used.
//
// Instagram: followers now; for each day that is over its reach, views, interactions, saves, shares and clicks to the
// website, one request a day, because Meta gives those only as a total of the time asked for. Facebook: the same from
// the Page's daily insights, in one request. Then the posts of the last 28 days with their figures. Stories are not in
// Meta's list of posts and are not read.
//
// Meta retires figures from time to time and then refuses the whole request that names one. So the figures are asked one
// by one after such a refusal: the ones that are left are read, and the run and the account say that one is missing.

import { type Classify, type Context, type Page, SyncError } from "../_shared/connector.ts";
import { Secret } from "../_shared/vault.ts";
import {
  type Adapter, addDays, badPlace, dayIn, dayStart, type Json, notFound, object, PACIFIC, platformDays, postsSince, type Raw, readPlace, records,
  type SocialStore, socialConnector, type SocialTarget, text, writePlace,
} from "./social.ts";

/** The same as sync-meta's. An old version is refused with error 2635: read the changelog, then change both. */
export const GRAPH_VERSION = "v26.0";
const HOST = "graph.facebook.com";
/** Days of one Instagram account in one page of a run: one request each. */
const DAYS_PER_PAGE = 5;
const IG_DAY = ["reach", "views", "total_interactions", "saves", "shares", "website_clicks"];
const IG_POST = ["reach", "views", "total_interactions"];
const FB_DAY = ["page_follows", "page_media_view", "page_total_media_view_unique", "page_post_engagements"];
const FB_POST = ["post_media_view", "post_total_media_view_unique"];

/** The highest use of a limit in percent, and the longest wait, in Meta's usage headers. */
function usage(headers: Headers): { pct: number; waitMs: number } {
  const out = { pct: 0, waitMs: 0 };
  const walk = (value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    for (const [key, v] of Object.entries(value)) {
      if (typeof v !== "number") walk(v);
      else if (/^(call_count|total_cputime|total_time)$/.test(key)) out.pct = Math.max(out.pct, v);
      // Minutes.
      else if (key === "estimated_time_to_regain_access") out.waitMs = Math.max(out.waitMs, v * 60_000);
    }
  };
  for (const name of ["x-business-use-case-usage", "x-app-usage", "x-page-usage"]) {
    try {
      walk(JSON.parse(headers.get(name) ?? "null"));
    } catch {
      // Not JSON: it says nothing.
    }
  }
  return out;
}
/** docs/08: slow down when usage passes 75%. */
const pauseFor = (headers: Headers): number | undefined => {
  const { pct, waitMs } = usage(headers);
  if (waitMs > 0) return waitMs;
  return pct >= 95 ? 20_000 : pct > 75 ? 5_000 : undefined;
};

/**
 * Meta's error number to what the runner does. Only the first request for an account (own) says whether we have access
 * to it; a permission missing further on is a fault to look at. A refused Page token is that Page's alone: the system
 * user's has just answered.
 */
const classify = (own: boolean, pageToken: boolean): Classify => (status, body, headers) => {
  const error = object(object(body).error);
  const code = error.code;
  if (typeof code !== "number" || !Number.isInteger(code) || code < 0 || code > 999_999) return null;
  const name = `graph.${code}`;
  if (code === 190 || code === 102 || status === 401) {
    return pageToken ? new SyncError("target", name, { status: "token_expired" }) : new SyncError("auth", name);
  }
  // The app's, the user's, the Page's or the Instagram account's limit, or a block that ends by itself.
  if ([4, 17, 32, 341, 368, 613].includes(code) || (code >= 80_000 && code <= 80_014)) {
    return new SyncError("rate_limit", name, { retryAfterMs: usage(headers).waitMs || undefined });
  }
  if (code === 1 || code === 2 || error.is_transient === true || status >= 500) return new SyncError("retry", name);
  const noAccess = code === 10 || (code >= 200 && code <= 299) || (code === 100 && error.error_subcode === 33) || code === 803;
  return new SyncError("target", name, own && noAccess ? { status: "access_removed" } : {});
};

interface PageAccess {
  id: string;
  username: string | null;
  token: Secret;
  instagram: { id: string; username: string | null } | null;
}

export function createMetaSocialConnector(store: SocialStore, now: () => number = () => Date.now()) {
  let pages: PageAccess[] = [];

  const get = async (ctx: Context, path: string, query: Record<string, string | null>, { own = false, token }: { own?: boolean; token?: Secret } = {}) => {
    const params = new URLSearchParams(Object.entries(query).filter((q): q is [string, string] => q[1] !== null));
    const { body, headers } = await ctx.call(
      `https://${HOST}/${GRAPH_VERSION}/${path}?${params}`,
      { headers: { Authorization: `Bearer ${(token ?? ctx.secret).reveal()}` } },
      classify(own, token !== undefined),
    );
    const answer = object(body);
    const paging = object(answer.paging);
    const cursor = text(object(paging.cursors).after);
    // Meta: the end is where there is no "next" link. The link itself holds the token and is not used.
    const more = text(paging.next) !== null;
    if ((more && cursor === null) || (cursor !== null && token?.appearsIn(cursor))) throw new SyncError("target", "bad_json");
    return { answer, after: more ? cursor : null, pauseMs: pauseFor(headers) };
  };
  /** One of Meta's insights as a figure: a total of the time asked for, or the only value of its list. */
  const insight = (list: Json[], name: string): unknown => {
    const found = object(list.find((i) => i.name === name));
    return object(found.total_value).value ?? (Array.isArray(found.values) ? object(found.values[0]).value : undefined);
  };
  /** Figures that Meta refused in this run, by the list they stand in. */
  const retired = new Map<string[], Set<string>>();
  const gone = (metrics: string[]): Raw[] => (retired.get(metrics)?.size ? [{ kind: "gone" }] : []);
  /**
   * Asks with these metrics; when Meta refuses the request, with each of them alone, and then with those it still knows.
   * When it knows none of them, or all of them, something else is wrong, and the refusal stands.
   */
  const withMetrics = async <R>(metrics: string[], ask: (names: string) => Promise<R>): Promise<R> => {
    const left = metrics.filter((m) => !retired.get(metrics)?.has(m));
    try {
      return await ask(left.join(","));
    } catch (error) {
      if (!(error instanceof SyncError) || error.kind !== "target" || error.code !== "graph.100") throw error;
      const known: string[] = [];
      for (const m of left) {
        try {
          await ask(m);
          known.push(m);
        } catch (e) {
          if (!(e instanceof SyncError) || e.kind !== "target" || e.code !== "graph.100") throw e;
        }
      }
      if (known.length === 0 || known.length === left.length) throw error;
      retired.set(metrics, new Set(metrics.filter((m) => !known.includes(m))));
      return await ask(known.join(","));
    }
  };
  const insightsOf = (post: Json): Json[] => (Array.isArray(object(post.insights).data) ? (object(post.insights).data as Json[]) : []);

  async function instagram(ctx: Context, target: SocialTarget, window: { from: string; to: string }, cursor: string | null): Promise<Page<Raw>> {
    const today = dayIn(now(), PACIFIC);
    if (cursor === null) {
      const id = target.externalId ?? pages.find((p) => p.instagram?.username === target.handle)?.instagram?.id;
      if (!id || !/^\d{1,25}$/.test(id)) throw notFound();
      const { answer, pauseMs } = await get(ctx, id, { fields: "id,username,followers_count" }, { own: true });
      const days = platformDays(window, target, today);
      return {
        records: [
          { kind: "profile", id: answer.id, handle: answer.username },
          { kind: "day", date: today, figures: { followers: answer.followers_count } },
        ],
        next: writePlace("days", id, days.from, days.to),
        pauseMs,
      };
    }
    const { stage, values } = readPlace(cursor);
    const id = values[0];
    if (!/^\d{1,25}$/.test(id ?? "")) throw badPlace();
    if (stage === "days") {
      const [, from, to] = values;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from ?? "") || !/^\d{4}-\d{2}-\d{2}$/.test(to ?? "")) throw badPlace();
      const out: Raw[] = [];
      let pauseMs: number | undefined;
      let day = from;
      for (let n = 0; n < DAYS_PER_PAGE && day <= to; n += 1, day = addDays(day, 1)) {
        const time = { since: String(dayStart(day, PACIFIC) / 1000), until: String(dayStart(addDays(day, 1), PACIFIC) / 1000 - 1) };
        const { answer, pauseMs: wait } = await withMetrics(IG_DAY, (metric) =>
          get(ctx, `${id}/insights`, { metric, metric_type: "total_value", period: "day", ...time }));
        const list = records(answer.data);
        const figures = {
          reach: insight(list, "reach"), impressions: insight(list, "views"), engagements: insight(list, "total_interactions"),
          saves: insight(list, "saves"), shares: insight(list, "shares"), link_clicks: insight(list, "website_clicks"),
        };
        out.push({ kind: "day", date: day, figures });
        pauseMs = Math.max(pauseMs ?? 0, wait ?? 0) || undefined;
      }
      return { records: [...out, ...gone(IG_DAY)], next: day <= to ? writePlace("days", id, day, to) : writePlace("posts", id, ""), pauseMs };
    }
    if (stage !== "posts") throw badPlace();
    const query = { since: String(Math.floor(postsSince(now()) / 1000)), after: values[1] || null };
    const fields = "id,permalink,timestamp";
    let page;
    try {
      page = await withMetrics(IG_POST, (metric) => get(ctx, `${id}/media`, { ...query, fields: `${fields},insights.metric(${metric})`, limit: "50" }));
    } catch (error) {
      // One post without figures (from before the account was a business account) refuses the whole page. Then the posts
      // are asked one by one, and only that one stays without.
      if (!(error instanceof SyncError) || error.code !== "graph.100") throw error;
      page = await get(ctx, `${id}/media`, { ...query, fields, limit: "10" });
      for (const post of records(page.answer.data)) {
        const postId = text(post.id);
        if (postId === null || !/^\d{1,30}$/.test(postId)) continue;
        post.insights = await withMetrics(IG_POST, (metric) => get(ctx, `${postId}/insights`, { metric })).then(
          (r) => r.answer,
          (e) => {
            if (e instanceof SyncError && e.kind === "target") return {};
            throw e;
          },
        );
      }
    }
    const posts = records(page.answer.data).map((post): Raw => {
      const list = insightsOf(post);
      return {
        kind: "post", id: post.id, url: post.permalink, at: post.timestamp,
        figures: { views: insight(list, "views"), reach: insight(list, "reach"), engagements: insight(list, "total_interactions") },
      };
    });
    return {
      records: [...posts, ...gone(IG_POST)],
      next: page.after === null ? null : writePlace("posts", id, page.after),
      pauseMs: page.pauseMs,
    };
  }

  async function facebook(ctx: Context, target: SocialTarget, window: { from: string; to: string }, cursor: string | null): Promise<Page<Raw>> {
    const page = pages.find((p) => (target.externalId !== null ? p.id === target.externalId : p.username === target.handle || p.id === target.handle));
    if (!page) throw notFound();
    const { token, id } = page;
    if (cursor === null) {
      const today = dayIn(now(), PACIFIC);
      const { answer, pauseMs } = await get(ctx, id, { fields: "id,username,followers_count" }, { own: true, token });
      return {
        records: [
          // A Page without a username is entered by its number.
          { kind: "profile", id: answer.id, handle: answer.username ?? answer.id },
          { kind: "day", date: today, figures: { followers: answer.followers_count } },
        ],
        next: "days",
        pauseMs,
      };
    }
    const { stage, values } = readPlace(cursor);
    if (stage === "days") {
      const days = platformDays(window, target, dayIn(now(), PACIFIC));
      const time = { since: String(dayStart(days.from, PACIFIC) / 1000), until: String(dayStart(addDays(days.to, 1), PACIFIC) / 1000) };
      const { answer, pauseMs } = await withMetrics(FB_DAY, (metric) => get(ctx, `${id}/insights`, { metric, period: "day", ...time }, { token }));
      const byDay = new Map<string, Json>();
      for (const metric of records(answer.data)) {
        for (const value of records(metric.values)) {
          // end_time is the moment the day ended.
          const end = Date.parse(String(value.end_time));
          if (Number.isNaN(end)) throw new SyncError("target", "bad_json");
          const day = dayIn(end - 1000, PACIFIC);
          if (day >= days.from && day <= days.to) byDay.set(day, { ...byDay.get(day), [String(metric.name)]: value.value });
        }
      }
      const rows = [...byDay].map(([date, v]): Raw => ({
        kind: "day", date,
        figures: { followers: v.page_follows, impressions: v.page_media_view, reach: v.page_total_media_view_unique, engagements: v.page_post_engagements },
      }));
      return {
        records: [...rows, ...gone(FB_DAY)],
        next: writePlace("posts", ""),
        pauseMs,
      };
    }
    if (stage !== "posts") throw badPlace();
    const counts = "id,permalink_url,created_time,shares,reactions.limit(0).summary(total_count),comments.limit(0).summary(total_count)";
    const { answer, after, pauseMs } = await withMetrics(FB_POST, (metric) =>
      get(
        ctx, `${id}/published_posts`,
        { fields: `${counts},insights.metric(${metric})`, since: String(Math.floor(postsSince(now()) / 1000)), limit: "25", after: values[0] || null },
        { token },
      ));
    const posts = records(answer.data).map((post): Raw => {
      const list = insightsOf(post);
      const total = (edge: unknown) => object(object(edge).summary).total_count;
      return {
        kind: "post", id: post.id, url: post.permalink_url, at: post.created_time,
        figures: {
          views: insight(list, "post_media_view"), reach: insight(list, "post_total_media_view_unique"),
          // Meta leaves "shares" out of a post that nobody shared; reactions and comments always have their total.
          engagements: [total(post.reactions), total(post.comments), object(post.shares).count ?? 0],
        },
      };
    });
    return {
      records: [...posts, ...gone(FB_POST)],
      next: after === null ? null : writePlace("posts", after),
      pauseMs,
    };
  }

  const adapter: Adapter = {
    provider: "meta",
    job: "meta.social.daily",
    hosts: [HOST],
    async prepare(ctx) {
      pages = [];
      for (let after: string | null = null, n = 0; n < 20; n += 1) {
        const page = await get(ctx, "me/accounts", { fields: "id,username,access_token,instagram_business_account{id,username}", limit: "100", after });
        for (const p of records(page.answer.data)) {
          const [id, token] = [text(p.id), text(p.access_token)];
          // Without a token of its own the system user may see the Page but not read it.
          if (id === null || !/^\d{1,25}$/.test(id) || token === null) continue;
          const ig = object(p.instagram_business_account);
          const igId = text(ig.id);
          pages.push({
            id, username: text(p.username)?.toLowerCase() ?? null, token: new Secret(token),
            instagram: igId === null ? null : { id: igId, username: text(ig.username)?.toLowerCase() ?? null },
          });
        }
        after = page.after;
        if (after === null) break;
      }
    },
    page: (ctx, target, window, cursor) => (target.platform === "facebook" ? facebook : instagram)(ctx, target, window, cursor),
  };
  return socialConnector(store, adapter);
}
