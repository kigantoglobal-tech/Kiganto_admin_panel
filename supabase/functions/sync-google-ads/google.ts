// The Google Ads connector (P3-T03, docs/08 "Google Ads API"), on the runner of _shared/runner.ts. The sister of
// sync-meta: the same jobs, windows and tables, through the same public.ads_sync_* functions.
//
// Two jobs on the one Google Ads connection, at different minutes (private.sync_registry_google_ads):
//   google_ads.spend.hourly    each account's health, today's spend (ad_spend_intraday) and the metrics of every day
//                              since the last read, for the account and for each campaign.
//   google_ads.metrics.daily   the metrics of today and the last 31 full days again: Google puts a conversion on the
//                              day of its click, and it can arrive 30 days after it. Back to the last read after an
//                              outage, up to 90 days; 35 days until a nightly read of the account was finished once.
//                              Then the list of campaigns.
//
// Which accounts: the ones the team entered (public.ads_sync_targets). Others under the manager account are never
// asked for and never created.
//
// The rules of the mapping:
//   money       everything is added up in micros (whole numbers, no floats, G-08) and becomes paise once, at the end:
//               10,000 micros are one paisa, half a paisa rounds up. An account that is not in INR is not converted:
//               its currency is stored, its money columns stay empty, its counts are kept.
//   days        the ad account's own time zone, as Google reports them.
//   results     metrics.conversions: the conversions the account optimises for (its "primary" actions). A Google
//               campaign has no objective, so its type (SEARCH, PERFORMANCE_MAX) is stored there.
//   leads, purchases, revenue   the same conversions by their category, so a value that somebody put on a lead is
//               never revenue. What "leads" means is decided for the account, from the conversion actions it counts
//               (whatCounts), never from one day. An account that counts none has no leads, purchases or revenue:
//               empty, not 0.
//   share       search_impression_share as Google gives it; Google says 0.0999 for anything under 10%.
//   missing     a number that is not in the answer stays empty, never 0 (G-10). A day on which nothing happened has
//               no row at Google and none here.
//
// Google counts every query against the project's daily limit; the number of a run is in sync_runs.operations.
// Secrets go into request headers and the token request's body only. Pure module: no Deno globals; index.ts passes
// the database. Tests use fixtures (G-12).

import { decode, encode } from "../_shared/base64url.ts";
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
import { GOOGLE_TOKEN_URL, TOKEN_EXPIRY_MARGIN_S } from "../_shared/gmail.ts";
import { withRetry } from "../_shared/retry.ts";
import type { RpcClient } from "../_shared/runner.ts";
import type { Secret } from "../_shared/vault.ts";
import { accountWindow, dayIn, scaled } from "../sync-meta/meta.ts";
import { classify, classifyToken, faultCode, type Says } from "./errors.ts";

/** Since 14 October 2026; Google ends it in November 2027. Read the release notes, then change it here. */
export const API_VERSION = "v26";
const HOST = "googleads.googleapis.com";
const SCOPE = "https://www.googleapis.com/auth/adwords";
/**
 * How long Google's numbers can still change: a click's conversions arrive for 30 days (its usual window), and a day
 * is only over at midnight. A longer window (90 days at most) is not covered. docs/07 section 6, docs/08.
 */
export const CHANGES_FOR_DAYS = 31;
/** Today and those days before it. */
const DAYS = CHANGES_FOR_DAYS + 1;
/** Days in one page: a first read of 35 is one page, in an account outside India too. Fewer when it is too large. */
export const DAYS_PER_PAGE = 36;
export const CAMPAIGNS_PER_PAGE = 2000;
const DAY_MS = 86_400_000;

// ---- The database side (20261226020000_30_ads_sync.sql, 20261226160000_30b_google_ads.sql) ------------------

export interface GoogleTarget extends Target {
  /** The customer id, digits only (a check on ad_accounts). */
  externalId: string;
  /** No nightly read of it was finished yet. */
  isNew: boolean;
}

/** One row for public.ads_sync_write_google; the kinds are described at public.ads_sync_write. */
export type Row = { kind: Raw["kind"] } & Record<string, unknown>;

export interface AdsStore {
  targets(): Promise<GoogleTarget[]>;
  write(accountId: string, rows: Row[]): Promise<number>;
  /** historyRead: this was a nightly read. */
  done(accountId: string, outcome: TargetOutcome, historyRead: boolean): Promise<void>;
  /** The connection's key was refused: every account that worked shows it. */
  tokenRefused(code: string): Promise<void>;
  /** What this run has used of Google's daily limit so far. */
  operations(used: number): Promise<void>;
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
      const data = await call("ads_sync_targets", { p_provider: "google_ads" });
      return (Array.isArray(data) ? data : []).map((a) => ({
        id: String(a.ad_account_id),
        externalId: String(a.external_id),
        isNew: a.is_new === true,
        awaited: a.awaited === true,
      }));
    },
    write: async (accountId, rows) => Number(await call("ads_sync_write_google", { p_ad_account_id: accountId, p_rows: rows })),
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
      await call("ads_sync_token_refused", { p_provider: "google_ads", p_error: code });
    },
    operations: async (used) => {
      await call("sync_run_operations", { p_provider: "google_ads", p_operations: used });
    },
  };
}

// ---- Numbers -----------------------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const part = (v: unknown): Json => (isObject(v) ? v : {});
/** Without what Postgres cannot store (a zero character, half a surrogate pair): one name must not stop an account. */
const text = (v: unknown): string | null => {
  const s = typeof v === "string" ? v.replaceAll("\0", "").toWellFormed().trim() : "";
  return s === "" ? null : s;
};
const missing = (v: unknown): v is undefined | null => v === undefined || v === null;

/** The one rounding rule: millionths to hundredths (micros to paise), half away from zero. */
export function hundredths(micros: bigint): bigint {
  const n = ((micros < 0n ? -micros : micros) + 5_000n) / 10_000n;
  return micros < 0n ? -n : n;
}
/** A whole number: Google sends int64 as text. */
const whole = (value: unknown): bigint => {
  if (!/^-?\d{1,18}$/.test(String(value))) throw new Error("not a whole number");
  return BigInt(String(value));
};
/** A decimal (a conversion count can be a fraction, a value is in the currency's units) as millionths. */
export const millionths = (value: unknown): bigint =>
  // A number this small is written with an exponent.
  typeof value === "number" && Math.abs(value) < 1e-6 ? 0n : scaled(value, 6);
const count = (value: unknown): number | null => {
  if (missing(value)) return null;
  const n = Number(whole(value));
  if (n < 0 || !Number.isSafeInteger(n)) throw new Error("not a count");
  return n;
};
/** A count of conversions, to 2 decimals. */
const conversions = (n: bigint): number => Number(hundredths(n)) / 100;

/** 0 to 1, to 4 decimals; empty when Google gave none. */
const share = (value: unknown): number | null => {
  if (missing(value)) return null;
  const n = Number(value);
  if (!(n >= 0 && n <= 1)) throw new Error("not a share");
  return Number(n.toFixed(4));
};

// ---- Conversions by category -------------------------------------------------------------------------------

/**
 * The stages of one lead: somebody got in touch; the same lead sent back from a CRM; qualified; converted. An account
 * can count several of them, so only one stage is "leads", or a lead would count twice. SIGNUP is in none: it can be a
 * newsletter.
 */
const LEAD_STAGES = [
  ["SUBMIT_LEAD_FORM", "PHONE_CALL_LEAD", "MESSAGE_LEAD", "CONTACT", "REQUEST_QUOTE", "BOOK_APPOINTMENT"],
  ["IMPORTED_LEAD"],
  ["QUALIFIED_LEAD"],
  ["CONVERTED_LEAD"],
];
const PURCHASES = ["PURCHASE", "STORE_SALE"];
/** How far back a conversion action must have been used to be preferred: the longest window Google has. */
const USED_DAYS = 90;

/** What an account counts, for every one of its days. leads: a stage of LEAD_STAGES, null: none is counted. */
export interface Counted {
  leads: number | null;
  purchases: boolean;
}
/**
 * From the account's conversion actions that go into metrics.conversions. The first stage that was used lately; when
 * none was, the first there is: a form that still stands there after the account went over to qualified leads must not
 * make them 0.
 */
export function whatCounts(actions: Json[]): Counted {
  const counted = actions.filter((a) => part(a.conversionAction).includeInConversionsMetric === true);
  const has = (categories: string[], used: boolean) =>
    counted.some((a) =>
      categories.includes(String(part(a.conversionAction).category)) &&
      (!used || (Number(part(a.metrics).allConversions) || 0) > 0)
    );
  const stage = (used: boolean) => LEAD_STAGES.findIndex((categories) => has(categories, used));
  const leads = stage(true) >= 0 ? stage(true) : stage(false);
  return { leads: leads < 0 ? null : leads, purchases: has(PURCHASES, false) };
}

/** The conversions and their value in these categories, in millionths. */
function inCategories(rows: Json[], categories: string[]): { n: bigint; value: bigint | null } {
  let n = 0n;
  let value: bigint | null = 0n;
  for (const row of rows) {
    if (!categories.includes(String(part(row.segments).conversionActionCategory))) continue;
    const m = part(row.metrics);
    n += millionths(m.conversions);
    value = value === null || missing(m.conversionsValue) ? null : value + millionths(m.conversionsValue);
  }
  return { n, value };
}

// ---- One record to one row ---------------------------------------------------------------------------------

/** What Google sent, with what we know about the account it came from. */
export type Raw =
  | { kind: "account"; data: Json }
  /** The account's row of today; undefined: nothing was shown yet. */
  | { kind: "spend"; at: string; data: Json | undefined }
  /** conversions: the rows by category of the same day (and campaign). */
  | { kind: "day"; currency: string | null; counted: Counted; campaign: Json | null; data: Json; conversions: Json[] }
  | { kind: "campaign"; currency: string | null; data: Json };

/** CustomerStatus to connection_status. Google does not say whether a suspension is about a payment. */
export const accountStatus = (status: unknown): "connected" | LostStatus =>
  ["CANCELED", "SUSPENDED", "CLOSED"].includes(String(status)) ? "disconnected" : "connected";

/** In the words Meta's campaigns have, so that a page needs one list for both platforms. */
const STATUS: Readonly<Record<string, string>> = { ENABLED: "ACTIVE", PAUSED: "PAUSED", REMOVED: "DELETED" };

const need = (value: unknown): string => {
  const v = text(value);
  if (v === null) throw new Error("incomplete record");
  return v;
};
/** Whole micros to paise, as text for a bigint; null when the account is not in INR. */
const paise = (micros: unknown, currency: string | null): string | null =>
  currency === "INR" ? hundredths(whole(micros)).toString() : null;

export function mapRecord(raw: Raw): Row {
  switch (raw.kind) {
    case "account":
      return {
        kind: "account",
        name: text(raw.data.descriptiveName),
        currency: text(raw.data.currencyCode),
        time_zone: text(raw.data.timeZone),
        status: accountStatus(raw.data.status),
      };
    case "spend":
      return { kind: "spend", at: raw.at, spend: paise(raw.data ? part(raw.data.metrics).costMicros : "0", "INR") };
    case "day": {
      const m = part(raw.data.metrics);
      const date = need(part(raw.data.segments).date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("not a day");
      const all = missing(m.conversions) ? null : millionths(m.conversions);
      const { counted } = raw;
      const leads = all === null || counted.leads === null ? null : inCategories(raw.conversions, LEAD_STAGES[counted.leads]);
      const purchases = all === null || !counted.purchases ? null : inCategories(raw.conversions, PURCHASES);
      return {
        kind: "day",
        date,
        campaign: raw.campaign === null ? null : need(raw.campaign.id),
        campaign_name: text(raw.campaign?.name),
        campaign_objective: text(raw.campaign?.advertisingChannelType),
        spend: paise(m.costMicros, raw.currency),
        impressions: count(m.impressions),
        clicks: count(m.clicks),
        results: all === null ? null : conversions(all),
        leads: leads === null ? null : conversions(leads.n),
        purchases: purchases === null ? null : conversions(purchases.n),
        // A purchase whose value is not in the answer: the revenue of that day is not known.
        revenue: purchases === null || purchases.value === null || raw.currency !== "INR" ? null : hundredths(purchases.value).toString(),
        frequency: null,
        search_impression_share: share(m.searchImpressionShare),
      };
    }
    case "campaign": {
      const c = part(raw.data.campaign);
      const budget = part(raw.data.campaignBudget);
      // A shared budget is not this campaign's own: on each of its campaigns it would count several times.
      const own = budget.period === "DAILY" && budget.explicitlyShared !== true && !missing(budget.amountMicros);
      return {
        kind: "campaign",
        id: need(c.id),
        name: text(c.name),
        status: STATUS[String(c.status)] ?? text(c.status),
        objective: text(c.advertisingChannelType),
        daily_budget: own ? paise(budget.amountMicros, raw.currency) : null,
        // "2026-12-21 00:00:00", in the account's own time zone.
        started_on: /^\d{4}-\d{2}-\d{2}/.exec(String(c.startDateTime))?.[0] ?? null,
      };
    }
  }
}

// ---- Signing in --------------------------------------------------------------------------------------------

/**
 * The Vault secret integ_google_ads is one JSON object, either
 *   a service account's key file, as Google gives it: client_email, private_key; or
 *   a person's sign-in: client_id, client_secret, refresh_token.
 * TODO(Q-23): which one Kiganto uses. Both work.
 */
async function grant(secret: Secret, nowMs: number): Promise<Record<string, string>> {
  const [email, key] = [secret.field("client_email"), secret.field("private_key")];
  if (email && key) {
    const utf8 = new TextEncoder();
    const pem = key.replace(/\\n/g, "\n").replace(/-----[^-]+-----/g, "").replace(/\s+/g, "");
    const rs256 = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const signer = await crypto.subtle.importKey("pkcs8", decode(pem) as Uint8Array<ArrayBuffer>, rs256, false, ["sign"]);
    const iat = Math.floor(nowMs / 1000);
    const unsigned = [{ alg: "RS256", typ: "JWT" }, { iss: email, scope: SCOPE, aud: GOOGLE_TOKEN_URL, iat, exp: iat + 3600 }]
      .map((x) => encode(utf8.encode(JSON.stringify(x)))).join(".");
    const signature = await crypto.subtle.sign(rs256.name, signer, utf8.encode(unsigned));
    return { grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${unsigned}.${encode(new Uint8Array(signature))}` };
  }
  const [client_id, client_secret, refresh_token] = ["client_id", "client_secret", "refresh_token"].map((f) => secret.field(f));
  if (!client_id || !client_secret || !refresh_token) throw new Error("not a key we know");
  return { grant_type: "refresh_token", client_id, client_secret, refresh_token };
}

async function signIn(ctx: Context, nowMs: number): Promise<{ token: string; until: number }> {
  let form: Record<string, string>;
  try {
    form = await grant(ctx.secret, nowMs);
  } catch {
    // Its message could quote the key.
    throw new SyncError("auth", "token_missing");
  }
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  const { body } = await ctx.call(
    GOOGLE_TOKEN_URL,
    { method: "POST", headers, body: new URLSearchParams(form).toString() },
    classifyToken,
  );
  const token = text(part(body).access_token);
  if (token === null) throw new SyncError("retry", "bad_json");
  const lives = Number(part(body).expires_in) || 3600;
  return { token, until: nowMs + (lives - TOKEN_EXPIRY_MARGIN_S) * 1000 };
}

// ---- Asking Google -----------------------------------------------------------------------------------------

/** What the first page found out about the account, for its other pages. */
interface About {
  currency: string | null;
  counted: Counted;
  /** Cancelled, suspended or closed, by its own status. */
  closed: boolean;
}
/** After the first page: what is read next, the days that are left, and the days in a page or the last campaign's id. */
interface Place {
  stage: "days" | "campaigns";
  window: Window;
  about: About;
  after: string;
}
/** days|2026-11-01|2026-11-19|INR|0PO|18: leads are stage 0, purchases are counted, the account is open. */
const writePlace = ({ stage, window, about: { currency, counted, closed }, after }: Place) =>
  [stage, window.from, window.to, currency ?? "", `${counted.leads ?? "N"}${counted.purchases ? "P" : "N"}${closed ? "C" : "O"}`, after].join("|");
function readPlace(cursor: string): Place {
  // The numbers and dates go into a query, so nothing else may stand here.
  const m = /^(days|campaigns)\|(\d{4}-\d{2}-\d{2})\|(\d{4}-\d{2}-\d{2})\|([A-Z]{3}|)\|([0-3N])([PN])([CO])\|(\d{1,19})$/.exec(cursor);
  // The runner then begins the account again.
  if (!m) throw new SyncError("target", "unsafe_cursor");
  const counted = { leads: m[5] === "N" ? null : Number(m[5]), purchases: m[6] === "P" };
  const about = { currency: m[4] || null, counted, closed: m[7] === "C" };
  return { stage: m[1] as Place["stage"], window: { from: m[2], to: m[3] }, about, after: m[8] };
}
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

const DAY_METRICS = "metrics.cost_micros, metrics.impressions, metrics.clicks, metrics.conversions, metrics.search_impression_share";

export function createGoogleConnectors(store: AdsStore, now: () => number = () => Date.now()): Connector<GoogleTarget, Raw, Row>[] {
  /** One sign-in per run: the token lives for an hour, in memory only. */
  const tokens = new WeakMap<Secret, Promise<{ token: string; until: number }>>();
  const accessToken = async (ctx: Context): Promise<string> => {
    const kept = await tokens.get(ctx.secret)?.catch(() => null);
    if (kept && now() < kept.until) return kept.token;
    const fresh = signIn(ctx, now());
    tokens.set(ctx.secret, fresh);
    return (await fresh).token;
  };

  /** Queries sent by this run, those that failed included. A run has a Secret of its own. */
  const used = new WeakMap<Secret, number>();

  /**
   * The answers of the page that is being read. The runner asks a page again when one of its queries failed; the ones
   * that were answered are not asked again, because Google counts every query.
   */
  let answered = { page: "", rows: new Map<string, Promise<Json[]>>() };
  const search = (ctx: Context, customer: string, token: string, query: string, says: Says = {}): Promise<Json[]> => {
    const key = `${customer} ${query}`;
    const kept = answered.rows.get(key);
    if (kept) return kept;
    const { rows } = answered;
    const answer = ask(ctx, customer, token, query, says);
    rows.set(key, answer);
    answer.catch(() => rows.delete(key));
    return answer;
  };

  /** One query, every row of its answer. login-customer-id: the manager account through which we have access. */
  const ask = async (ctx: Context, customer: string, token: string, query: string, says: Says): Promise<Json[]> => {
    const manager = (ctx.accountRef ?? "").replaceAll("-", "");
    used.set(ctx.secret, (used.get(ctx.secret) ?? 0) + 1);
    const { body, headers } = await ctx.call(
      `https://${HOST}/${API_VERSION}/customers/${customer}/googleAds:searchStream`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "login-customer-id": manager, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      },
      classify(says),
    );
    // A list of parts. Anything else, or an error in the middle of it: better a failed account than days that are
    // silently missing.
    if (!Array.isArray(body) || !body.every(isObject)) throw new SyncError("target", "bad_json");
    if (body.some((b) => b.error)) throw classify(says)(200, body, headers) ?? new SyncError("retry", "bad_json");
    return body.flatMap((b) => {
      if (b.results !== undefined && !Array.isArray(b.results)) throw new SyncError("target", "bad_json");
      return ((b.results ?? []) as unknown[]).map(part);
    });
  };

  /** The newest days of the window, at most `span`, for each campaign and for the account: three queries. */
  const figures = async (ctx: Context, customer: string, token: string, window: Window, closed: boolean, span: number) => {
    const from = [addDays(window.to, 1 - span), window.from].sort()[1];
    const when = `WHERE segments.date BETWEEN '${from}' AND '${window.to}'`;
    const [campaigns, account, byCategory] = await Promise.all([
      `SELECT segments.date, campaign.id, campaign.name, campaign.advertising_channel_type, ${DAY_METRICS} FROM campaign ${when}`,
      `SELECT segments.date, ${DAY_METRICS} FROM customer ${when}`,
      "SELECT segments.date, campaign.id, segments.conversion_action_category, metrics.conversions, metrics.conversions_value " +
      `FROM campaign ${when}`,
    ].map((query) => search(ctx, customer, token, query, { closed })));
    // Without its campaign a row would be stored as the account's total.
    if ([...campaigns, ...byCategory].some((r) => text(part(r.campaign).id) === null)) throw new SyncError("target", "bad_json");
    const key = (row: Json, campaign: unknown = "") => `${part(row.segments).date}|${campaign}`;
    const conversionsOf = new Map<string, Json[]>();
    for (const row of byCategory) {
      // Of its campaign, and of the account: the account's leads and purchases are those of all its campaigns,
      // removed ones included.
      for (const k of [key(row), key(row, part(row.campaign).id)]) {
        const rows = conversionsOf.get(k);
        if (rows) rows.push(row);
        else conversionsOf.set(k, [row]);
      }
    }
    /** What to store needs to know what the account counts, which the first page asks at the same time. */
    const records = ({ currency, counted }: About): Raw[] => {
      const day = (data: Json, campaign: Json | null): Raw => {
        return { kind: "day", currency, counted, campaign, data, conversions: conversionsOf.get(key(data, campaign?.id)) ?? [] };
      };
      return [...campaigns.map((data) => day(data, part(data.campaign))), ...account.map((data) => day(data, null))];
    };
    return { records, account, span, left: from > window.from ? { from: window.from, to: addDays(from, -1) } : null };
  };
  /** The same with half the days, and so on, when an answer is too large. The next pages begin with what fitted. */
  const days = async (ctx: Context, customer: string, token: string, window: Window, closed: boolean, most: number) => {
    const inWindow = (Date.parse(window.to) - Date.parse(window.from)) / DAY_MS + 1;
    for (let span = Math.min(most, inWindow);; span = Math.ceil(span / 2)) {
      try {
        return await figures(ctx, customer, token, window, closed, span);
      } catch (error) {
        if (!(error instanceof SyncError) || error.code !== "too_large" || span <= 1) throw error;
      }
    }
  };

  const connector = (hourly: boolean): Connector<GoogleTarget, Raw, Row> => {
    /** The days that are left, then (at night) the campaigns, then the end. */
    const next = (left: Window | null, span: number, window: Window, about: About): string | null => {
      if (left !== null) return writePlace({ stage: "days", window: left, about, after: String(span) });
      return hourly ? null : writePlace({ stage: "campaigns", window, about, after: "0" });
    };

    /** The account and the newest of its days: one page. */
    const first = async (ctx: Context, target: GoogleTarget, customer: string, token: string, window: Window): Promise<Page<Raw>> => {
      const at = now();
      const rows = await search(
        ctx,
        customer,
        token,
        "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.status, " +
          "customer.manager FROM customer LIMIT 1",
        { account: true },
      );
      const node = part(rows[0]?.customer);
      if (String(node.id) !== customer) throw new SyncError("target", "bad_json");
      // A manager account has no ads of its own.
      if (node.manager === true) throw new SyncError("target", faultCode("REQUESTED_METRICS_FOR_MANAGER"), { status: "access_removed" });
      const zone = text(node.timeZone);
      const today = dayIn(at, zone, undefined);
      const own = accountWindow(window, today, zone === "Asia/Kolkata" || zone === "Asia/Calcutta", !hourly && target.isNew);
      const currency = /^[A-Z]{3}$/.test(String(node.currencyCode)) ? String(node.currencyCode) : null;
      const closed = accountStatus(node.status) !== "connected";
      const [{ records: recordsOf, account, span, left }, actions] = await Promise.all([
        days(ctx, customer, token, own, closed, DAYS_PER_PAGE),
        // The dates are not selected, so an action without conversions has its row too.
        search(
          ctx,
          customer,
          token,
          "SELECT conversion_action.id, conversion_action.category, conversion_action.include_in_conversions_metric, " +
            "metrics.all_conversions FROM conversion_action WHERE conversion_action.status = 'ENABLED' " +
            `AND segments.date BETWEEN '${addDays(today, 1 - USED_DAYS)}' AND '${today}'`,
          { closed },
        ),
      ]);
      const about = { currency, counted: whatCounts(actions), closed };
      const records = recordsOf(about);
      if (hourly && currency === "INR") {
        // No row for today: nothing was spent yet, and that is known.
        records.push({ kind: "spend", at: new Date(at).toISOString(), data: account.find((r) => part(r.segments).date === today) });
      }
      return { records: [{ kind: "account", data: node }, ...records], next: next(left, span, own, about) };
    };

    /** Every campaign, the removed ones too, in the order of their ids. */
    const campaigns = async (ctx: Context, customer: string, token: string, place: Place): Promise<Page<Raw>> => {
      const rows = await search(
        ctx,
        customer,
        token,
        "SELECT campaign.id, campaign.name, campaign.status, campaign.advertising_channel_type, campaign.start_date_time, " +
          "campaign_budget.amount_micros, campaign_budget.period, campaign_budget.explicitly_shared " +
          `FROM campaign WHERE campaign.id > ${place.after} ORDER BY campaign.id LIMIT ${CAMPAIGNS_PER_PAGE}`,
        { closed: place.about.closed },
      );
      const last = String(part(rows.at(-1)?.campaign).id);
      const records = rows.map((data): Raw => ({ kind: "campaign", currency: place.about.currency, data }));
      return { records, next: rows.length < CAMPAIGNS_PER_PAGE ? null : writePlace({ ...place, after: last }) };
    };

    return {
      provider: "google_ads",
      job: hourly ? "google_ads.spend.hourly" : "google_ads.metrics.daily",
      hosts: [HOST, new URL(GOOGLE_TOKEN_URL).hostname],
      // Rules that read this data (P3-T04 adds them; a name with no rule yet does nothing).
      alertRules: hourly ? ["ad_account_disconnected", "ad_spend_cap"] : ["ad_account_disconnected"],
      // From about 10 accounts, everyone takes more than one run.
      openFirst: true,
      window: (at, lastRead) => lastDays(at, hourly ? 1 : DAYS, lastRead),
      listTargets: () => store.targets(),
      async fetchPage(ctx, target, window, cursor) {
        const customer = target.externalId;
        // An account number, but not Google's 10 digits: refused without asking. The other accounts go on.
        if (!/^\d{10}$/.test(customer)) throw new SyncError("target", faultCode("INVALID_CUSTOMER_ID"), { status: "access_removed" });
        // The connection has no manager account id: our settings, so no account is marked.
        if (!/^\d{3}-?\d{3}-?\d{4}$/.test(ctx.accountRef ?? "")) throw new SyncError("target", faultCode("INVALID_LOGIN_CUSTOMER_ID"));
        const page = `${customer} ${cursor ?? ""}`;
        if (answered.page !== page) answered = { page, rows: new Map() };
        const read = async (token: string): Promise<Page<Raw>> => {
          if (cursor === null) return await first(ctx, target, customer, token, window);
          const place = readPlace(cursor);
          if (place.stage === "campaigns") return await campaigns(ctx, customer, token, place);
          const { records, span, left } = await days(ctx, customer, token, place.window, place.about.closed, Number(place.after));
          return { records: records(place.about), next: next(left, span, place.window, place.about) };
        };
        try {
          const done = await read(await accessToken(ctx));
          // Read to its end: the next time it is asked, it is a new question.
          answered = { page: "", rows: new Map() };
          return done;
        } catch (error) {
          // The run stops here and the runner tells no account: they are marked together.
          if (error instanceof SyncError && error.kind === "auth") await store.tokenRefused(error.code).catch(() => {});
          throw error;
        } finally {
          // The figures matter more than the count: without it the sync goes on.
          const n = used.get(ctx.secret);
          if (n !== undefined) await store.operations(n).catch(() => {});
        }
      },
      map: mapRecord,
      upsert: (rows, target) => store.write(target.id, rows),
      targetDone: (target, outcome) => store.done(target.id, outcome, !hourly),
    };
  };
  return [connector(true), connector(false)];
}
