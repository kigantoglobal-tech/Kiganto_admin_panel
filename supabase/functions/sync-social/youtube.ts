// YouTube (P3-T05, docs/08): the Data API for subscribers and videos, the Analytics API for the days.
//
// The Vault secret is one JSON object: {"client_id", "client_secret", "refresh_token"} of one Google user. Subscribers and
// the figures of public videos are public, so that user reads them for every channel. The figures of a day are only for
// a channel's owner: where the user is not one, Google answers 403 and the days stay empty, never 0.
// Subscribers are public to three digits (1,234 reads as 1,230), and a channel may hide them: then there is none.
// Each request costs 1 of the 10,000 units a day; a channel needs about 4.

import { type Classify, type Context, SyncError } from "../_shared/connector.ts";
import { Secret } from "../_shared/vault.ts";
import {
  type Adapter, badPlace, dayIn, notFound, object, PACIFIC, platformDays, postsSince, type Raw, readPlace, records, type SocialStore, socialConnector, text,
  writePlace,
} from "./social.ts";

const DATA = "https://www.googleapis.com/youtube/v3";
const ANALYTICS = "https://youtubeanalytics.googleapis.com/v2/reports";
const TOKEN = "https://oauth2.googleapis.com/token";

const classify: Classify = (status, body) => {
  const error = object(object(body).error);
  const reasons = Array.isArray(error.errors) ? error.errors.map((e) => object(e).reason) : [];
  // The day's units are used up: they come back at midnight in Pacific time, so no wait inside a run helps.
  if (reasons.some((r) => r === "quotaExceeded" || r === "dailyLimitExceeded")) return new SyncError("rate_limit", `youtube.${status}`, { retryAfterMs: 3_600_000 });
  if (reasons.some((r) => r === "rateLimitExceeded" || r === "userRateLimitExceeded")) return new SyncError("rate_limit", `youtube.${status}`);
  return null;
};
/** invalid_grant and invalid_client: the refresh token or the client is refused. */
const classifyToken: Classify = (status) => (status === 400 || status === 401 ? new SyncError("auth", `http_${status}`) : null);

export function createYoutubeConnector(store: SocialStore, now: () => number = () => Date.now()) {
  let access: { token: Secret; until: number } | null = null;

  const accessToken = async (ctx: Context): Promise<Secret> => {
    if (access !== null && now() < access.until) return access.token;
    const [id, secret, refresh] = ["client_id", "client_secret", "refresh_token"].map((name) => ctx.secret.field(name));
    if (!id || !secret || !refresh) throw new SyncError("auth", "token_missing");
    const { body } = await ctx.call(
      TOKEN,
      {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: id, client_secret: secret, refresh_token: refresh }).toString(),
      },
      classifyToken,
    );
    const { access_token, expires_in } = object(body);
    const token = text(access_token);
    if (token === null) throw new SyncError("retry", "bad_json");
    access = { token: new Secret(token), until: now() + (typeof expires_in === "number" ? Math.max(0, expires_in - 60) : 0) * 1000 };
    return access.token;
  };
  const get = async (ctx: Context, url: string, query: Record<string, string>) => {
    const token = await accessToken(ctx);
    const { body } = await ctx.call(`${url}?${new URLSearchParams(query)}`, { headers: { Authorization: `Bearer ${token.reveal()}` } }, classify);
    return object(body);
  };
  const CHANNEL = /^UC[A-Za-z0-9_-]{22}$/;
  const LIST = /^[A-Za-z0-9_-]{10,60}$/;

  const adapter: Adapter = {
    provider: "youtube",
    job: "youtube.social.daily",
    hosts: ["www.googleapis.com", "youtubeanalytics.googleapis.com", "oauth2.googleapis.com"],
    async page(ctx, target, window, cursor) {
      if (cursor === null) {
        const id = target.externalId ?? (CHANNEL.test(target.handle) ? target.handle : null);
        const answer = await get(ctx, `${DATA}/channels`, { part: "snippet,statistics,contentDetails", ...(id ? { id } : { forHandle: target.handle }) });
        // No such channel: Google leaves the list out.
        const channel = object((Array.isArray(answer.items) ? answer.items : [])[0]);
        const channelId = text(channel.id);
        if (channelId === null || !CHANNEL.test(channelId)) throw notFound();
        const statistics = object(channel.statistics);
        const uploads = text(object(object(channel.contentDetails).relatedPlaylists).uploads);
        return {
          records: [
            // customUrl is the @handle; an account that was entered by its channel id keeps it.
            { kind: "profile", id: channelId, handle: CHANNEL.test(target.handle) ? target.handle : object(channel.snippet).customUrl },
            { kind: "day", date: dayIn(now(), PACIFIC), figures: { followers: statistics.hiddenSubscriberCount === true ? null : statistics.subscriberCount } },
          ],
          next: writePlace("days", channelId, uploads !== null && LIST.test(uploads) ? uploads : ""),
        };
      }
      const { stage, values } = readPlace(cursor);
      if (stage === "days") {
        const [channelId, uploads] = values;
        if (!CHANNEL.test(channelId ?? "")) throw badPlace();
        const days = platformDays(window, target, dayIn(now(), PACIFIC));
        let rows: Raw[] = [];
        try {
          const answer = await get(ctx, ANALYTICS, {
            ids: `channel==${channelId}`, startDate: days.from, endDate: days.to, dimensions: "day", metrics: "views,likes,comments,shares",
          });
          // No rows: nothing to report for these days. Google leaves out the days it is not done with.
          rows = (Array.isArray(answer.rows) ? answer.rows : []).map((row): Raw => {
            const [date, views, likes, comments, shares] = Array.isArray(row) ? row : [];
            return { kind: "day", date, figures: { impressions: views, engagements: [likes, comments, shares], shares } };
          });
        } catch (error) {
          // 403: not the owner of this channel, see above. 400: a figure Google does not give any more; that is said.
          // What is public is still read.
          if (!(error instanceof SyncError) || error.kind !== "target" || !["http_403", "http_400"].includes(error.code)) throw error;
          if (error.code === "http_400") rows = [{ kind: "gone" }];
        }
        return { records: rows, next: uploads ? writePlace("posts", uploads, "") : null };
      }
      const [uploads, pageToken] = values;
      if (stage !== "posts" || !LIST.test(uploads ?? "")) throw badPlace();
      let list;
      try {
        list = await get(ctx, `${DATA}/playlistItems`, { part: "contentDetails", playlistId: uploads, maxResults: "50", ...(pageToken ? { pageToken } : {}) });
      } catch (error) {
        // A channel that never uploaded anything has no such list.
        if (error instanceof SyncError && error.code === "http_404") return { records: [], next: null };
        throw error;
      }
      const since = postsSince(now());
      const items = records(list.items).map((item) => object(item.contentDetails));
      const recent = items.filter((v) => Date.parse(String(v.videoPublishedAt)) >= since).map((v) => String(v.videoId)).filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
      const videos = recent.length === 0 ? [] : records((await get(ctx, `${DATA}/videos`, { part: "snippet,statistics", id: recent.join(",") })).items);
      const next = text(list.nextPageToken);
      return {
        records: videos.map((video): Raw => {
          const s = object(video.statistics);
          return {
            kind: "post", id: video.id, url: `https://www.youtube.com/watch?v=${String(video.id)}`, at: object(video.snippet).publishedAt,
            // Likes can be hidden and comments switched off: then the sum is not known.
            figures: { views: s.viewCount, engagements: [s.likeCount, s.commentCount] },
          };
        }),
        // Newest first: a page with nothing recent on it is the end.
        next: next !== null && recent.length > 0 ? writePlace("posts", uploads, next) : null,
      };
    },
  };
  return socialConnector(store, adapter);
}
