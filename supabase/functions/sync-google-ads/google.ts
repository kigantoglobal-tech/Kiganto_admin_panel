// The Google Ads connector (P3-T03, docs/08 "Google Ads API"), on the runner of _shared/runner.ts. The sister of
// sync-meta: the same jobs, windows and tables, through the same public.ads_sync_* functions.
//
// Two jobs on the one Google Ads connection, at different minutes (private.sync_registry_google_ads):
//   google_ads.spend.hourly    each account's health, today's spend (ad_spend_intraday) and the metrics of every day
//                              since the last read, for the account and for each campaign.
//   google_ads.metrics.daily   the metrics of the last 7 full days again (conversions arrive late; back to the last
//                              read after an outage, up to 90 days; 35 days until a nightly read of the account was
//                              finished once, so that month to date is whole), then the list of campaigns.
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
//   leads, purchases, revenue   the same conversions by their category (LEADS, PURCHASES), so a value that somebody
//               put on a lead is never revenue.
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
import { classify, classifyToken, faultCode } from "./errors.ts";

/** Since 14 October 2026; Google ends it in November 2027. Read the release notes, then change it here. */
export const API_VERSION = "v26";
const HOST = "googleads.googleapis.com";
const SCOPE = "https://www.googleapis.com/auth/adwords";
/** Today and the 7 full days before it. */
const DAYS = 8;
/** Days in one page: the usual night is one page, in an account outside India too. */
export const DAYS_PER_PAGE = 9;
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

/** Somebody got in touch. SIGNUP is not one of them: it can be a newsletter. */
const LEADS = [
  "SUBMIT_LEAD_FORM",
  "PHONE_CALL_LEAD",
  "MESSAGE_LEAD",
  "IMPORTED_LEAD",
  "CONTACT",
  "REQUEST_QUOTE",
  "BOOK_APPOINTMENT",
];
/** The same lead again at a later stage: never added to the leads. */
const LATER = ["QUALIFIED_LEAD", "CONVERTED_LEAD"];
const PURCHASES = ["PURCHASE", "STORE_SALE"];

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
  | { kind: "day"; currency: string | null; campaign: Json | null; data: Json; conversions: Json[] }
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
        status: accountStatus(raw.data.status),
      };
    case "spend":
      return { kind: "spend", at: raw.at, spend: paise(raw.data ? part(raw.data.metrics).costMicros : "0", "INR") };
    case "day": {
      const m = part(raw.data.metrics);
      const date = need(part(raw.data.segments).date);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error("not a day");
      const all = missing(m.conversions) ? null : millionths(m.conversions);
      const [leads, later, purchases] = [LEADS, LATER, PURCHASES].map((c) => inCategories(raw.conversions, c));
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
        // An account that counts only the later stages: how many leads there were is not known.
        leads: all === null || (leads.n === 0n && later.n !== 0n) ? null : conversions(leads.n),
        purchases: all === null ? null : conversions(purchases.n),
        revenue: all === null || purchases.value === null || raw.currency !== "INR" ? null : hundredths(purchases.value).toString(),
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

/** After the first page: what is read next, the days that are left, the currency, and the last campaign's id. */
interface Place {
  stage: "days" | "campaigns";
  window: Window;
  currency: string | null;
  after: string;
}
const writePlace = (p: Place) => [p.stage, p.window.from, p.window.to, p.currency ?? "", p.after].join("|");
function readPlace(cursor: string): Place {
  // The numbers and dates go into a query, so nothing else may stand here.
  const m = /^(days|campaigns)\|(\d{4}-\d{2}-\d{2})\|(\d{4}-\d{2}-\d{2})\|([A-Z]{3}|)\|(\d{1,19})$/.exec(cursor);
  // The runner then begins the account again.
  if (!m) throw new SyncError("target", "unsafe_cursor");
  return { stage: m[1] as Place["stage"], window: { from: m[2], to: m[3] }, currency: m[4] || null, after: m[5] };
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

  /** One query, every row of its answer. login-customer-id: the manager account through which we have access. */
  const search = async (ctx: Context, customer: string, token: string, query: string, accountNode = false): Promise<Json[]> => {
    const manager = (ctx.accountRef ?? "").replaceAll("-", "");
    used.set(ctx.secret, (used.get(ctx.secret) ?? 0) + 1);
    const { body, headers } = await ctx.call(
      `https://${HOST}/${API_VERSION}/customers/${customer}/googleAds:searchStream`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "login-customer-id": manager, "Content-Type": "application/json" },
        body: JSON.stringify({ query }),
      },
      classify(accountNode),
    );
    // A list of parts. Anything else, or an error in the middle of it: better a failed account than days that are
    // silently missing.
    if (!Array.isArray(body) || !body.every(isObject)) throw new SyncError("target", "bad_json");
    if (body.some((b) => b.error)) throw classify(accountNode)(200, body, headers) ?? new SyncError("retry", "bad_json");
    return body.flatMap((b) => {
      if (b.results !== undefined && !Array.isArray(b.results)) throw new SyncError("target", "bad_json");
      return ((b.results ?? []) as unknown[]).map(part);
    });
  };

  /** The newest days of the window, at most DAYS_PER_PAGE, for each campaign and for the account: three queries. */
  const days = async (ctx: Context, customer: string, token: string, window: Window, currency: string | null) => {
    const from = [addDays(window.to, 1 - DAYS_PER_PAGE), window.from].sort()[1];
    const when = `WHERE segments.date BETWEEN '${from}' AND '${window.to}'`;
    const [campaigns, account, byCategory] = await Promise.all([
      `SELECT segments.date, campaign.id, campaign.name, campaign.advertising_channel_type, ${DAY_METRICS} FROM campaign ${when}`,
      `SELECT segments.date, ${DAY_METRICS} FROM customer ${when}`,
      "SELECT segments.date, campaign.id, segments.conversion_action_category, metrics.conversions, metrics.conversions_value " +
      `FROM campaign ${when}`,
    ].map((query) => search(ctx, customer, token, query)));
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
    const day = (data: Json, campaign: Json | null): Raw => {
      return { kind: "day", currency, campaign, data, conversions: conversionsOf.get(key(data, campaign?.id)) ?? [] };
    };
    const records = [...campaigns.map((data) => day(data, part(data.campaign))), ...account.map((data) => day(data, null))];
    return { records, account, left: from > window.from ? { from: window.from, to: addDays(from, -1) } : null };
  };

  const connector = (hourly: boolean): Connector<GoogleTarget, Raw, Row> => {
    /** The days that are left, then (at night) the campaigns, then the end. */
    const next = (left: Window | null, window: Window, currency: string | null): string | null => {
      if (left !== null) return writePlace({ stage: "days", window: left, currency, after: "0" });
      return hourly ? null : writePlace({ stage: "campaigns", window, currency, after: "0" });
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
        true,
      );
      const node = part(rows[0]?.customer);
      if (String(node.id) !== customer) throw new SyncError("target", "bad_json");
      // A manager account has no ads of its own.
      if (node.manager === true) throw new SyncError("target", faultCode("REQUESTED_METRICS_FOR_MANAGER"), { status: "access_removed" });
      const zone = text(node.timeZone);
      const today = dayIn(at, zone, undefined);
      const own = accountWindow(window, today, zone === "Asia/Kolkata" || zone === "Asia/Calcutta", !hourly && target.isNew);
      const currency = /^[A-Z]{3}$/.test(String(node.currencyCode)) ? String(node.currencyCode) : null;
      const { records, account, left } = await days(ctx, customer, token, own, currency);
      if (hourly && currency === "INR") {
        // No row for today: nothing was spent yet, and that is known.
        records.push({ kind: "spend", at: new Date(at).toISOString(), data: account.find((r) => part(r.segments).date === today) });
      }
      return { records: [{ kind: "account", data: node }, ...records], next: next(left, own, currency) };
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
      );
      const last = String(part(rows.at(-1)?.campaign).id);
      const records = rows.map((data): Raw => ({ kind: "campaign", currency: place.currency, data }));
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
        try {
          const token = await accessToken(ctx);
          if (cursor === null) return await first(ctx, target, customer, token, window);
          const place = readPlace(cursor);
          if (place.stage === "campaigns") return await campaigns(ctx, customer, token, place);
          const { records, left } = await days(ctx, customer, token, place.window, place.currency);
          return { records, next: next(left, place.window, place.currency) };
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
