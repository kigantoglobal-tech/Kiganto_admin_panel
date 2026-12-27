// The Meta ads connector (P3-T02, docs/08 "Meta Marketing API"), on the runner of _shared/runner.ts.
//
// Two jobs on the one Meta connection, at different minutes (private.sync_registry_meta):
//   meta.spend.hourly     each account's health, today's spend (ad_spend_intraday) and the metrics of every day
//                         since the last read, for the account and for each campaign.
//   meta.insights.daily   the metrics of the last 7 whole days and today again (conversions arrive late; back to the
//                         last read after an outage, up to 90 days; 35 days until a nightly read of the account was
//                         finished once, so that month to date is whole), then campaigns, ads with their fatigue inputs, and the ads that were
//                         archived or deleted.
//
// Which accounts: the ones the team entered (public.ads_sync_targets). An account the token can also reach but
// nobody entered is never asked for and never created.
//
// The rules of the mapping:
//   money       Insights give spend and values in the currency's units ("1234.56"), budgets in its smallest unit
//               (paise for INR). Read as text into whole paise, no floats (G-08). An account that is not in INR is
//               not converted: its currency is stored, its money columns stay empty, its counts are kept.
//   days        Meta's days are days in the ad account's own time zone, and are stored as such. "Today" and the
//               window are worked out in that zone from the runner's window, which is in India time.
//   conversions 7-day click plus 1-day view (Q-26 default), asked for by name in every insights request. Meta's
//               own "value" follows each ad set's setting, so it is never used. No such window in the answer: empty.
//   leads       the first of LEADS that is in the list; purchases and revenue, the first of PURCHASES. The first is
//               Meta's own total of the others, so they are never added together.
//   results     what the objective asks for (RESULTS): the campaign's own objective, and for the account's total
//               the objective the team entered. Awareness, or no objective: empty, not 0.
//   no row      Meta sends no row for a day without delivery, and none is stored.
//
// The token goes into the Authorization header only: Meta's own "next" links carry it, so only their cursor is used.
// Pure module: no Deno globals; index.ts passes the database. Tests use fixtures (G-12).

import {
  type Classify,
  type Connector,
  type Context,
  lastDays,
  type LostStatus,
  type Page,
  SyncError,
  type Target,
  type TargetOutcome,
  type Window,
} from "../_shared/connector.ts";
import { withRetry } from "../_shared/retry.ts";
import type { RpcClient } from "../_shared/runner.ts";

/** Current since 29 July 2026. An old version is refused with error 2635: read the changelog, then change it here. */
export const GRAPH_VERSION = "v26.0";
const HOST = "graph.facebook.com";
/** TODO(Q-26): the default, for every account. */
export const ATTRIBUTION = ["7d_click", "1d_view"] as const;
/** Today, which is two hours old when the nightly job runs, and the 7 whole days before it. */
const DAYS = 8;
const FIRST_DAYS = 35;
const DAY_MS = 86_400_000;

// ---- The database side (20261226020000_30_ads_sync.sql) ----------------------------------------------------

export interface MetaTarget extends Target {
  /** The account's number, digits only (a check on ad_accounts). */
  externalId: string;
  objective: string | null;
  /** No nightly read of it was finished yet. */
  isNew: boolean;
}

/** One row for public.ads_sync_write; the kinds are described there. */
export type Row = { kind: Raw["kind"] } & Record<string, unknown>;

export interface AdsStore {
  targets(): Promise<MetaTarget[]>;
  write(accountId: string, rows: Row[]): Promise<number>;
  /** historyRead: this was a nightly read. */
  done(accountId: string, outcome: TargetOutcome, historyRead: boolean): Promise<void>;
  /** The connection's token was refused: every account that worked shows it. */
  tokenRefused(code: string): Promise<void>;
}

/** Over a service-role client. Every call may be repeated. Failures carry the function's name and a code only. */
export function createAdsStore(db: RpcClient): AdsStore {
  const call = (name: string, args: Record<string, unknown>) =>
    withRetry(async (signal) => {
      const { data, error } = await db.rpc(name, args).abortSignal(signal);
      if (error) throw new Error(`${name} failed (${error.code || "?"})`);
      return data;
    });
  return {
    targets: async () => {
      const data = await call("ads_sync_targets", { p_provider: "meta" });
      return (Array.isArray(data) ? data : []).map((a) => ({
        id: String(a.ad_account_id),
        externalId: String(a.external_id),
        objective: typeof a.objective === "string" ? a.objective : null,
        isNew: a.is_new === true,
        awaited: a.awaited === true,
      }));
    },
    write: async (accountId, rows) => Number(await call("ads_sync_write", { p_ad_account_id: accountId, p_rows: rows })),
    done: async (accountId, outcome, historyRead) => {
      await call("ads_sync_done", {
        p_ad_account_id: accountId,
        p_read_to: outcome.ok ? outcome.readTo : null,
        p_error: outcome.ok ? null : outcome.code,
        p_status: outcome.ok ? null : outcome.status,
        p_history_read: outcome.ok && historyRead,
      });
    },
    tokenRefused: async (code) => {
      await call("ads_sync_token_refused", { p_provider: "meta", p_error: code });
    },
  };
}

// ---- Numbers and days --------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
/** Without what Postgres cannot store (a zero character, half a surrogate pair): one name must not stop an account. */
const text = (v: unknown): string | null => (typeof v === "string" ? v.replaceAll("\0", "").toWellFormed().trim() || null : null);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);

/** A decimal as a whole number of 1/10^places, half rounded away from 0. Refuses anything that is not a number. */
export function scaled(value: unknown, places: number): bigint {
  const m = /^(-?)(\d{1,15})(?:\.(\d+))?$/.exec(String(value).trim());
  if (!m) throw new Error("not a number");
  const digits = (m[3] ?? "").padEnd(places + 1, "0");
  const n = BigInt(m[2] + digits.slice(0, places)) + (digits[places] >= "5" ? 1n : 0n);
  return m[1] ? -n : n;
}
/** Units of the currency to paise, as text for a bigint; null when the account is not in INR. */
export const paise = (value: unknown, currency: string | null): string | null =>
  currency === "INR" ? scaled(value, 2).toString() : null;
/** A count Meta did not send is not known (G-10). */
const count = (value: unknown): number | null => {
  if (value === undefined || value === null) return null;
  const n = Number(scaled(value, 0));
  if (n < 0 || !Number.isSafeInteger(n)) throw new Error("not a count");
  return n;
};

const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

/** The day at this moment in the account's time zone, YYYY-MM-DD. */
export function dayIn(ms: number, zone: string | null, offsetHours: unknown): string {
  if (zone !== null) {
    try {
      const format = new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" });
      const parts = format.formatToParts(ms);
      const part = (type: string) => parts.find((p) => p.type === type)!.value;
      return `${part("year")}-${part("month")}-${part("day")}`;
    } catch {
      // A name this runtime does not know: Meta also sends the offset of now.
    }
  }
  if (typeof offsetHours !== "number" || Math.abs(offsetHours) > 15) throw new Error("no time zone");
  return new Date(ms + offsetHours * 3_600_000).toISOString().slice(0, 10);
}

/**
 * The runner's window (India days, up to its today) as the account's own days, up to the account's today. Outside
 * India the moment of the last read can belong to the day before: that day was not over, so it is read again.
 */
export function accountWindow(window: Window, today: string, inIndia: boolean, isNew: boolean): Window {
  const from = inIndia ? window.from : addDays(window.from, -1);
  const longest = isNew ? addDays(today, 1 - FIRST_DAYS) : from;
  return { from: [from, longest, today].sort()[0], to: today };
}

// ---- Conversions -------------------------------------------------------------------------------------------

const LEADS = ["lead", "leadgen_grouped", "onsite_conversion.lead_grouped", "offsite_conversion.fb_pixel_lead"];
const PURCHASES = [
  "omni_purchase",
  "purchase",
  "offsite_conversion.fb_pixel_purchase",
  "onsite_conversion.purchase",
  "app_custom_event.fb_mobile_purchase",
];
const INSTALLS = ["omni_app_install", "app_install", "mobile_app_install"];
const CLICKS = ["link_click"];
const ENGAGEMENT = ["post_engagement"];

/** Objective (Meta's, old and new, or enum ad_objective) to what counts as a result. Any other: not known. */
const RESULTS = new Map<unknown, string[]>([
  ["sales", PURCHASES],
  ["OUTCOME_SALES", PURCHASES],
  ["CONVERSIONS", PURCHASES],
  ["PRODUCT_CATALOG_SALES", PURCHASES],
  ["leads", LEADS],
  ["OUTCOME_LEADS", LEADS],
  ["LEAD_GENERATION", LEADS],
  ["traffic", CLICKS],
  ["OUTCOME_TRAFFIC", CLICKS],
  ["LINK_CLICKS", CLICKS],
  ["app_installs", INSTALLS],
  ["OUTCOME_APP_PROMOTION", INSTALLS],
  ["APP_INSTALLS", INSTALLS],
  ["engagement", ENGAGEMENT],
  ["OUTCOME_ENGAGEMENT", ENGAGEMENT],
  ["POST_ENGAGEMENT", ENGAGEMENT],
]);

/**
 * One number out of actions or action_values, in hundredths (paise; or a count, which can be a fraction when Meta
 * models it): the first of these types that is in the list, its 7-day click plus its 1-day view (a conversion is
 * in one or the other). Not in the list: 0, Meta leaves out what did not happen. Null: no entry of the list has a
 * window we asked for, so its numbers are another attribution's.
 */
export function conversions(actions: unknown, types: readonly string[]): bigint | null {
  const all = list(actions);
  const windows = (a: Json) => ATTRIBUTION.filter((w) => a[w] !== undefined && a[w] !== null);
  if (all.length > 0 && !all.some((a) => windows(a).length > 0)) return null;
  const found = types.map((t) => all.find((a) => a.action_type === t)).find((a) => a !== undefined);
  return found ? windows(found).reduce((sum, w) => sum + scaled(found[w], 2), 0n) : 0n;
}
const conversionCount = (actions: unknown, types: readonly string[] | undefined): number | null => {
  const n = types ? conversions(actions, types) : null;
  return n === null ? null : Number(n) / 100;
};

// ---- One record to one row ---------------------------------------------------------------------------------

/** What Meta sent, with what we know about the account it came from. */
export type Raw =
  | { kind: "account"; data: Json }
  | { kind: "spend"; at: string; data: Json | undefined }
  | { kind: "day"; currency: string | null; data: Json }
  | { kind: "campaign"; currency: string | null; data: Json }
  | { kind: "ad"; currency: string | null; data: Json; ranges: Window[]; insights: Json[] }
  | { kind: "ad_gone"; data: Json };

/**
 * account_status (and disable_reason) to connection_status. We can read the account in every one of these, so
 * its figures are still synced; access_removed and token_expired come from a refused request instead.
 */
export function accountStatus(status: unknown, disableReason: unknown): "connected" | LostStatus {
  switch (status) {
    case 3: // unsettled
    case 7: // pending risk review
    case 8: // pending settlement
    case 9: // in grace period
      return "payment_issue";
    case 2: // disabled; reason 3 is RISK_PAYMENT, the others are a policy, a review or a closure
      return disableReason === 3 ? "payment_issue" : "disconnected";
    case 100: // pending closure
    case 101: // closed
      return "disconnected";
    default:
      return "connected";
  }
}

/** The format, where Meta says enough to know it. A reel cannot be told from another video: "video". */
export function creativeFormat(creative: Json): string | null {
  const spec = isObject(creative.object_story_spec) ? creative.object_story_spec : {};
  const link = isObject(spec.link_data) ? spec.link_data : isObject(spec.template_data) ? spec.template_data : {};
  if (list(link.child_attachments).length > 0) return "carousel";
  if (Array.isArray(link.collection_thumbnails) && link.collection_thumbnails.length > 0) return "collection";
  if (creative.object_type === "VIDEO" || text(creative.video_id) || isObject(spec.video_data)) return "video";
  if (creative.object_type === "PHOTO" || isObject(spec.photo_data) || text(link.image_hash) || text(link.picture)) return "static";
  if (creative.object_type === "STATUS" || isObject(spec.text_data)) return "text";
  return null;
}

/** "active" and "paused" as the spec has it (its campaign or ad set may be what is paused); else Meta's word. */
const adStatus = (value: unknown): string | null => {
  const status = text(value)?.toLowerCase() ?? null;
  return status === "campaign_paused" || status === "adset_paused" ? "paused" : status;
};

/** What numeric(6,2) holds. */
const MAX_RATIO = 9999.99;
/** Clicks per 100 impressions; null when it was not shown. */
const ctr = (row: Json | undefined): number | null => {
  const [seen, clicks] = [count(row?.impressions), count(row?.clicks)];
  return seen !== null && seen > 0 && clicks !== null ? (clicks / seen) * 100 : null;
};
const frequency = (value: unknown): number | null =>
  value === undefined || value === null ? null : Math.min(Number(scaled(value, 2)) / 100, MAX_RATIO);
const need = (value: unknown): string => {
  const v = text(value);
  if (v === null) throw new Error("incomplete record");
  return v;
};

export function mapRecord(raw: Raw, target: Pick<MetaTarget, "objective">): Row {
  switch (raw.kind) {
    case "account":
      return {
        kind: "account",
        name: text(raw.data.name),
        currency: text(raw.data.currency),
        // The zone its days are cut in; the panel works with this one, not with what somebody typed (P3-T04).
        time_zone: text(raw.data.timezone_name),
        status: accountStatus(raw.data.account_status, raw.data.disable_reason),
      };
    case "spend":
      return { kind: "spend", at: raw.at, spend: paise(raw.data ? raw.data.spend : "0", "INR") };
    case "day": {
      const d = raw.data;
      const date = need(d.date_start);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || d.date_stop !== date) throw new Error("not one day");
      const campaign = text(d.campaign_id);
      const revenue = raw.currency === "INR" ? conversions(d.action_values, PURCHASES) : null;
      return {
        kind: "day",
        date,
        campaign,
        campaign_name: text(d.campaign_name),
        campaign_objective: text(d.objective),
        spend: paise(d.spend, raw.currency),
        impressions: count(d.impressions),
        clicks: count(d.clicks),
        results: conversionCount(d.actions, RESULTS.get(campaign === null ? target.objective : d.objective)),
        leads: conversionCount(d.actions, LEADS),
        purchases: conversionCount(d.actions, PURCHASES),
        revenue: revenue === null ? null : revenue.toString(),
        frequency: frequency(d.frequency),
      };
    }
    case "campaign": {
      const d = raw.data;
      return {
        kind: "campaign",
        id: need(d.id),
        name: text(d.name),
        status: text(d.effective_status),
        objective: text(d.objective),
        // Already in the smallest unit of the currency. Absent when the budget is on the ad sets, or for its lifetime.
        daily_budget: raw.currency === "INR" && d.daily_budget !== undefined ? scaled(d.daily_budget, 0).toString() : null,
        // "2026-12-20T09:00:00+0530": the time carries the account's own zone, so its day is as written.
        started_on: /^\d{4}-\d{2}-\d{2}T/.test(String(d.start_time)) ? String(d.start_time).slice(0, 10) : null,
      };
    }
    case "ad": {
      const d = raw.data;
      // The ranges of ads(): 28 days, the last 7 and the 7 before, all up to yesterday. No row: not shown then.
      const [month, week, before] = raw.ranges.map((r) => raw.insights.find((i) => i.date_start === r.from && i.date_stop === r.to));
      if ([month, week, before].filter((i) => i !== undefined).length !== raw.insights.length) throw new Error("not one of our ranges");
      const [monthCtr, now, then] = [ctr(month), ctr(week), ctr(before)];
      const creative = isObject(d.creative) ? d.creative : {};
      const thumbnail = text(creative.thumbnail_url);
      return {
        kind: "ad",
        id: need(d.id),
        name: text(d.name),
        status: adStatus(d.effective_status),
        format: creativeFormat(creative),
        // Meta's picture links stop working after a while; the next change of the ad's figures brings a new one.
        thumbnail_url: thumbnail !== null && thumbnail.startsWith("https://") && !/access_token/i.test(thumbnail) ? thumbnail : null,
        spend_28d: paise(month ? month.spend : "0", raw.currency),
        results_28d: conversionCount(month?.actions, RESULTS.get(isObject(d.campaign) ? d.campaign.objective : null)),
        ctr_28d: monthCtr === null ? null : Number(monthCtr.toFixed(3)),
        frequency_7d: frequency(week?.frequency),
        ctr_change_pct: now === null || !then ? null : Math.min(Number((((now - then) / then) * 100).toFixed(2)), MAX_RATIO),
      };
    }
    case "ad_gone":
      return { kind: "ad_gone", id: need(raw.data.id), status: adStatus(need(raw.data.effective_status)) };
  }
}

// ---- Asking Meta -------------------------------------------------------------------------------------------

/** The highest percentage, and the longest wait, in Meta's three usage headers. */
function usage(headers: Headers): { pct: number; waitMs: number } {
  const out = { pct: 0, waitMs: 0 };
  const walk = (value: unknown) => {
    if (typeof value !== "object" || value === null) return;
    for (const [key, v] of Object.entries(value)) {
      if (typeof v !== "number") walk(v);
      else if (/^(call_count|total_cputime|total_time|app_id_util_pct|acc_id_util_pct)$/.test(key)) out.pct = Math.max(out.pct, v);
      // Minutes.
      else if (key === "estimated_time_to_regain_access") out.waitMs = Math.max(out.waitMs, v * 60_000);
    }
  };
  for (const name of ["x-business-use-case-usage", "x-fb-ads-insights-throttle", "x-app-usage"]) {
    try {
      walk(JSON.parse(headers.get(name) ?? "null"));
    } catch {
      // Not JSON: it says nothing.
    }
  }
  return out;
}
/** docs/08: slow down when usage passes 75%. */
export function pauseFor(headers: Headers): number | undefined {
  const { pct, waitMs } = usage(headers);
  if (waitMs > 0) return waitMs;
  return pct >= 95 ? 20_000 : pct > 75 ? 5_000 : undefined;
}

/**
 * Meta's error number to what the runner does. Only the request for the account itself (accountNode) says whether
 * we have access to it; a permission missing further on is a fault to look at, not a lost account.
 */
export const classify = (accountNode: boolean): Classify => (status, body, headers) => {
  const error = isObject(body) && isObject(body.error) ? body.error : null;
  const code = error?.code;
  // Refused by something before Meta's API, further on: no lost account either (the runner's default for 403).
  if (code === undefined && status === 403 && !accountNode) return new SyncError("target", "http_403");
  if (typeof code !== "number" || !Number.isInteger(code) || code < 0 || code > 999_999) return null;
  const name = `graph.${code}`;
  // Expired, revoked, password changed, app removed (190 with any subcode), or the session behind it is gone.
  if (code === 190 || code === 102 || status === 401) return new SyncError("auth", name);
  // The app's, the user's or the ad account's limit (80000 to 80014: per account), or a block that ends by itself.
  if ([4, 17, 32, 341, 368, 613].includes(code) || (code >= 80_000 && code <= 80_014)) {
    return new SyncError("rate_limit", name, { retryAfterMs: usage(headers).waitMs || undefined });
  }
  if (code === 1 || code === 2 || error?.is_transient === true || status >= 500) return new SyncError("retry", name);
  // 10 and 200 to 299: no permission. 100 with subcode 33, and 803: no such account for this token.
  const noAccess = code === 10 || (code >= 200 && code <= 299) || (code === 100 && error?.error_subcode === 33) || code === 803;
  return new SyncError("target", name, accountNode && noAccess ? { status: "access_removed" } : {});
};

const DAY_FIELDS = "spend,impressions,clicks,frequency,actions,action_values";
/** Every state but archived and deleted. */
const LIVE_ADS =
  "ACTIVE,PAUSED,CAMPAIGN_PAUSED,ADSET_PAUSED,PENDING_REVIEW,DISAPPROVED,PREAPPROVED,PENDING_BILLING_INFO,IN_PROCESS,WITH_ISSUES".split(",");
const CAMPAIGNS = ["ACTIVE", "PAUSED", "IN_PROCESS", "WITH_ISSUES", "ARCHIVED", "DELETED"];
const GONE = ["ARCHIVED", "DELETED"];
/** Ads of one page: each has at most three rows of insights, asked for in one second request. */
export const ADS_PER_PAGE = 50;

/** After the first page: what is read next, the account's own window, its currency, and Meta's cursor. */
interface Place {
  stage: "days" | "campaigns" | "ads" | "gone";
  window: Window;
  currency: string | null;
  after: string | null;
}
const writePlace = (p: Place) => [p.stage, p.window.from, p.window.to, p.currency ?? "", p.after ?? ""].join("|");
function readPlace(cursor: string): Place {
  const m = /^(days|campaigns|ads|gone)\|(\d{4}-\d{2}-\d{2})\|(\d{4}-\d{2}-\d{2})\|([A-Z]{3}|)\|(.*)$/.exec(cursor);
  // The runner then begins the account again.
  if (!m) throw new SyncError("target", "unsafe_cursor");
  return { stage: m[1] as Place["stage"], window: { from: m[2], to: m[3] }, currency: m[4] || null, after: m[5] || null };
}

export function createMetaConnectors(store: AdsStore, now: () => number = () => Date.now()): Connector<MetaTarget, Raw, Row>[] {
  /** GET, with the token in the header. `after`: the next page's cursor, null at the end. */
  const get = async (ctx: Context, path: string, query: Record<string, string | null>, accountNode = false) => {
    const params = new URLSearchParams(Object.entries(query).filter((q): q is [string, string] => q[1] !== null));
    const { body, headers } = await ctx.call(
      `https://${HOST}/${GRAPH_VERSION}/${path}?${params}`,
      { headers: { Authorization: `Bearer ${ctx.secret.reveal()}` } },
      classify(accountNode),
    );
    const answer = isObject(body) ? body : {};
    const paging = isObject(answer.paging) ? answer.paging : {};
    const cursor = isObject(paging.cursors) ? text(paging.cursors.after) : null;
    // Meta: the end is where there is no "next" link. The link itself holds the token and is not used.
    const more = text(paging.next) !== null;
    // An answer without its list, or more pages and no cursor to ask for them: better a failed account than days
    // that are silently missing.
    if (!accountNode && (!Array.isArray(answer.data) || (more && cursor === null))) throw new SyncError("target", "bad_json");
    return { answer, data: list(answer.data), after: more ? cursor : null, pauseMs: pauseFor(headers) };
  };
  const insights = (ctx: Context, account: string, query: Record<string, string | null>) =>
    get(ctx, `${account}/insights`, { action_attribution_windows: JSON.stringify(ATTRIBUTION), ...query });
  const range = (w: Window) => ({ since: w.from, until: w.to });
  const longer = (a?: number, b?: number) => Math.max(a ?? 0, b ?? 0) || undefined;

  /** The account, and its own total for each day of the window: two requests, one page. */
  const first = async (ctx: Context, target: MetaTarget, account: string, window: Window, hourly: boolean): Promise<Page<Raw>> => {
    const at = now();
    const fields = "name,currency,timezone_name,timezone_offset_hours_utc,account_status,disable_reason";
    const node = await get(ctx, account, { fields }, true);
    const zone = text(node.answer.timezone_name);
    const today = dayIn(at, zone, node.answer.timezone_offset_hours_utc);
    const own = accountWindow(window, today, zone === "Asia/Kolkata" || zone === "Asia/Calcutta", !hourly && target.isNew);
    const currency = /^[A-Z]{3}$/.test(String(node.answer.currency)) ? String(node.answer.currency) : null;
    const days = await insights(ctx, account, {
      level: "account",
      time_increment: "1",
      time_range: JSON.stringify(range(own)),
      fields: DAY_FIELDS,
      // One row a day and at most 92 days: always one page.
      limit: "200",
    });
    if (days.after !== null) throw new SyncError("target", "too_large");
    const records: Raw[] = [{ kind: "account", data: node.answer }, ...days.data.map((data): Raw => ({ kind: "day", currency, data }))];
    if (hourly && currency === "INR") {
      // No row for today: nothing was spent yet, and that is known.
      records.push({ kind: "spend", at: new Date(at).toISOString(), data: days.data.find((d) => d.date_start === today) });
    }
    return { records, next: writePlace({ stage: "days", window: own, currency, after: null }), pauseMs: longer(node.pauseMs, days.pauseMs) };
  };

  type Read = (ctx: Context, account: string, place: Place) => Promise<{ records: Raw[]; after: string | null; pauseMs?: number }>;
  const read: Record<Place["stage"], Read> = {
    /** The same days for each campaign. A row brings its campaign's id and name, so it needs nothing read before. */
    async days(ctx, account, { window, currency, after }) {
      const page = await insights(ctx, account, {
        level: "campaign",
        time_increment: "1",
        time_range: JSON.stringify(range(window)),
        fields: `campaign_id,campaign_name,objective,${DAY_FIELDS}`,
        limit: "200",
        after,
      });
      // Without its campaign a row would be stored as the account's total.
      if (page.data.some((d) => text(d.campaign_id) === null)) throw new SyncError("target", "bad_json");
      return { ...page, records: page.data.map((data) => ({ kind: "day", currency, data })) };
    },

    async campaigns(ctx, account, { currency, after }) {
      const page = await get(ctx, `${account}/campaigns`, {
        fields: "id,name,effective_status,objective,daily_budget,start_time",
        effective_status: JSON.stringify(CAMPAIGNS),
        limit: "200",
        after,
      });
      return { ...page, records: page.data.map((data) => ({ kind: "campaign", currency, data })) };
    },

    /** A page of ads and their three ranges of insights. Today is left out: it is not over. */
    async ads(ctx, account, { window, currency, after }) {
      const page = await get(ctx, `${account}/ads`, {
        fields: "id,name,effective_status,campaign{objective},creative{object_type,video_id,thumbnail_url,object_story_spec}",
        effective_status: JSON.stringify(LIVE_ADS),
        limit: String(ADS_PER_PAGE),
        after,
      });
      if (page.data.length === 0) return { ...page, records: [] };
      const until = addDays(window.to, -1);
      const ranges: Window[] = [
        { from: addDays(until, -27), to: until },
        { from: addDays(until, -6), to: until },
        { from: addDays(until, -13), to: addDays(until, -7) },
      ];
      const figures = await insights(ctx, account, {
        level: "ad",
        time_ranges: JSON.stringify(ranges.map(range)),
        filtering: JSON.stringify([{ field: "ad.id", operator: "IN", value: page.data.map((ad) => ad.id) }]),
        fields: "ad_id,spend,impressions,clicks,frequency,actions",
        limit: "200",
      });
      if (figures.after !== null) throw new SyncError("target", "too_large");
      const records = page.data.map((data): Raw => {
        return { kind: "ad", currency, data, ranges, insights: figures.data.filter((i) => i.ad_id === data.id) };
      });
      return { ...page, records, pauseMs: longer(page.pauseMs, figures.pauseMs) };
    },

    /** So that an ad that is gone does not look active for ever. Only ads we already have are changed. */
    async gone(ctx, account, { after }) {
      const page = await get(ctx, `${account}/ads`, {
        fields: "id,effective_status",
        effective_status: JSON.stringify(GONE),
        limit: "500",
        after,
      });
      return { ...page, records: page.data.map((data) => ({ kind: "ad_gone", data })) };
    },
  };

  const connector = (hourly: boolean): Connector<MetaTarget, Raw, Row> => {
    // Each is read to its end, then the next begins.
    const stages: Place["stage"][] = hourly ? ["days"] : ["days", "campaigns", "ads", "gone"];
    return {
      provider: "meta",
      job: hourly ? "meta.spend.hourly" : "meta.insights.daily",
      hosts: [HOST],
      // Rules that read this data (P3-T04 adds them; a name with no rule yet does nothing).
      alertRules: hourly ? ["ad_account_disconnected", "ad_spend_cap"] : ["ad_account_disconnected"],
      // From about 10 accounts, everyone takes more than one run.
      openFirst: true,
      window: (at, lastRead) => lastDays(at, hourly ? 1 : DAYS, lastRead),
      listTargets: () => store.targets(),
      async fetchPage(ctx, target, window, cursor) {
        const account = `act_${encodeURIComponent(target.externalId)}`;
        try {
          if (cursor === null) return await first(ctx, target, account, window, hourly);
          const place = readPlace(cursor);
          const { records, after, pauseMs } = await read[place.stage](ctx, account, place);
          const stage = after !== null ? place.stage : stages[stages.indexOf(place.stage) + 1];
          return { records, next: stage ? writePlace({ ...place, stage, after }) : null, pauseMs };
        } catch (error) {
          // The run stops here and the runner tells no account: they are marked together.
          if (error instanceof SyncError && error.kind === "auth") await store.tokenRefused(error.code).catch(() => {});
          throw error;
        }
      },
      map: mapRecord,
      upsert: (rows, target) => store.write(target.id, rows),
      targetDone: (target, outcome) => store.done(target.id, outcome, !hourly),
    };
  };
  return [connector(true), connector(false)];
}
