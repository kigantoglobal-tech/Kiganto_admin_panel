// LinkedIn company pages (P3-T05, docs/08): the Community Management API. LinkedIn has to approve the app first (docs/08
// says how), so this adapter has only ever answered to fixtures.
//
// The Vault secret is the access token of a member who is an administrator of the pages. LinkedIn counts days in UTC.
// Its versions end after about a year: a refused version answers with HTTP 426; read the migration page, then change
// VERSION here.

import { type Classify, type Context, SyncError } from "../_shared/connector.ts";
import {
  type Adapter, addDays, badPlace, dayIn, type Json, notFound, object, platformDays, postsSince, type Raw, readPlace, records, type SocialStore, socialConnector,
  text, writePlace,
} from "./social.ts";

export const VERSION = "202611";
const API = "https://api.linkedin.com/rest";
const PER_PAGE = 50;
const ORG = /^\d{1,20}$/;
const POST = /^urn:li:(share|ugcPost):\d{1,25}$/;

/** Only the first requests for a page say whether we have access to it; a 403 further on is a fault to look at. */
const later: Classify = (status) => (status === 403 ? new SyncError("target", "http_403") : null);

export function createLinkedinConnector(store: SocialStore, now: () => number = () => Date.now()) {
  /** path is put together from checked numbers and URNs only: Rest.li wants its brackets and commas as they are. */
  const get = async (ctx: Context, path: string, classify?: Classify, more: Record<string, string> = {}) => {
    const { body } = await ctx.call(`${API}/${path}`, {
      headers: { Authorization: `Bearer ${ctx.secret.reveal()}`, "Linkedin-Version": VERSION, "X-Restli-Protocol-Version": "2.0.0", ...more },
    }, classify);
    return object(body);
  };
  const orgUrn = (id: string) => encodeURIComponent(`urn:li:organization:${id}`);
  const interactions = (s: Json) => [s.likeCount, s.commentCount, s.shareCount];

  const adapter: Adapter = {
    provider: "linkedin",
    job: "linkedin.social.daily",
    hosts: ["api.linkedin.com"],
    async page(ctx, target, window, cursor) {
      const today = dayIn(now(), "UTC");
      if (cursor === null) {
        let id = target.externalId;
        if (id === null) {
          const found = records((await get(ctx, `organizations?q=vanityName&vanityName=${encodeURIComponent(target.handle)}`)).elements);
          id = found.length === 0 ? null : String(found[0].id);
        }
        if (id === null || !ORG.test(id)) throw notFound();
        const size = await get(ctx, `networkSizes/${orgUrn(id)}?edgeType=COMPANY_FOLLOWED_BY_MEMBER`);
        return {
          records: [{ kind: "profile", id, handle: null }, { kind: "day", date: today, figures: { followers: size.firstDegreeSize } }],
          next: writePlace("days", id),
        };
      }
      const { stage, values } = readPlace(cursor);
      const id = values[0];
      if (!ORG.test(id ?? "")) throw badPlace();
      const statistics = `organizationalEntityShareStatistics?q=organizationalEntity&organizationalEntity=${orgUrn(id)}`;
      if (stage === "days") {
        const days = platformDays(window, target, today);
        const range = `(start:${Date.parse(days.from)},end:${Date.parse(addDays(days.to, 1))})`;
        const answer = await get(ctx, `${statistics}&timeIntervals=(timeRange:${range},timeGranularityType:DAY)`, later);
        return {
          records: records(answer.elements).map((e): Raw => {
            const start = object(e.timeRange).start;
            const s = object(e.totalShareStatistics);
            return {
              kind: "day", date: typeof start === "number" ? new Date(start).toISOString().slice(0, 10) : null,
              // The reference spells it both ways.
              figures: {
                impressions: s.impressionCount, reach: s.uniqueImpressionsCount ?? s.uniqueImpressionsCounts, engagements: interactions(s),
                shares: s.shareCount, link_clicks: s.clickCount,
              },
            };
          }),
          next: writePlace("posts", id, 0),
        };
      }
      const start = values[1] ?? "";
      if (stage !== "posts" || !/^\d{1,6}$/.test(start)) throw badPlace();
      const page = records((await get(ctx, `posts?author=${orgUrn(id)}&q=author&count=${PER_PAGE}&start=${start}&sortBy=CREATED`, later, { "X-RestLi-Method": "FINDER" })).elements);
      const since = postsSince(now());
      const when = (p: Json) => Number(p.publishedAt ?? p.createdAt);
      const recent = page.filter((p) => p.lifecycleState === "PUBLISHED" && POST.test(String(p.id)) && when(p) >= since);
      const figures = new Map<string, Json>();
      for (const [name, field] of [["shares", "share"], ["ugcPosts", "ugcPost"]] as const) {
        const urns = recent.map((p) => String(p.id)).filter((urn) => urn.startsWith(`urn:li:${field}:`));
        if (urns.length === 0) continue;
        const answer = await get(ctx, `${statistics}&${name}=List(${urns.map(encodeURIComponent).join(",")})`, later);
        for (const e of records(answer.elements)) figures.set(String(e[field]), object(e.totalShareStatistics));
        // LinkedIn: a post that is not in the answer has 0 of everything. That is known, not missing.
        for (const urn of urns) if (!figures.has(urn)) figures.set(urn, { impressionCount: 0, uniqueImpressionsCount: 0, likeCount: 0, commentCount: 0, shareCount: 0 });
      }
      return {
        records: recent.map((p): Raw => {
          const s = figures.get(String(p.id)) ?? {};
          return {
            kind: "post", id: p.id, url: `https://www.linkedin.com/feed/update/${text(p.id)}`, at: when(p),
            figures: { views: s.impressionCount, reach: s.uniqueImpressionsCount ?? s.uniqueImpressionsCounts, engagements: interactions(s) },
          };
        }),
        // Newest first. A page can be shorter than asked for although there is more, so only an empty or an old one is the end.
        next: page.length > 0 && page.every((p) => Number(p.createdAt ?? 0) >= since) && Number(start) < 5000 ? writePlace("posts", id, Number(start) + PER_PAGE) : null,
      };
    },
  };
  return socialConnector(store, adapter);
}
