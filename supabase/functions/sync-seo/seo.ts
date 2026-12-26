// The SEO connectors (P3-T06, docs/08 "GA4 and Search Console"), on the runner of _shared/runner.ts.
//
//   gsc.search.daily    Search Console: clicks, impressions and average position of each day, then the position of
//                       every tracked keyword over the last 7 days that have numbers.
//   ga4.organic.daily   Google Analytics 4: sessions and key events of each day from the channel "Organic Search".
//
// Which sites: the ones the team entered with a property (public.seo_sync_targets). A property the service account
// can also reach but nobody entered is never asked for.
//
// The rules of the mapping:
//   lag        Search Console answers final days only (dataState "final"), which are 2 to 3 days old; Google Analytics
//              may still change a day for 48 hours, and key events for up to 12 days. So each run reads the last 14
//              days again, back to the last read after an outage (90 days at most), and 480 days for a property that
//              was never read: Search Console keeps 16 months, and SEO-02 compares with the same month last year.
//   no row     Neither source sends a row for a day with nothing in it, and Search Console sends none for the days it
//              has not finished. None is stored: a missing day is missing, never 0 (G-10).
//   today      Google Analytics also sends the running day. It is left out, by the property's own time zone.
//   website    A GA4 number says nothing about its website, so only visits to the website it was entered for (and to parts
//              of it) are asked for: a wrong number gives no data instead of another client's.
//   days       Search Console's days are Pacific time, Google Analytics' the property's. They are stored as such.
//   keyword    One number over 7 days, averaged by Google over the searches, as one day alone jumps too much. A
//              keyword that was not seen in them keeps its last position for a week more (seo_sync_done).
//
// Sign-in: one service account per connection. Its key file (JSON) is the Vault secret; the run signs a JWT with it
// and gets an access token for an hour, kept in memory for this run only. Read-only scopes.
// Pure module: no Deno globals; index.ts passes the database. Tests use fixtures (G-12).

import {
  type Classify,
  type Connector,
  type Context,
  lastDays,
  type Page,
  SyncError,
  type Target,
  type TargetOutcome,
  type Window,
} from "../_shared/connector.ts";
import { assertionBody, GOOGLE_TOKEN_URL, signAssertion } from "../_shared/google_sa.ts";
import { withRetry } from "../_shared/retry.ts";
import type { RpcClient } from "../_shared/runner.ts";

export const GSC_SCOPE = "https://www.googleapis.com/auth/webmasters.readonly";
export const GA4_SCOPE = "https://www.googleapis.com/auth/analytics.readonly";
/**
 * Google's own channel. TODO(user question, 2026-12-26): visits from ChatGPT, Gemini and the like are its channel
 * "AI Assistant" and are not counted; the department is "SEO and AI search".
 */
const CHANNEL = "Organic Search";
const DAYS = 14;
export const FIRST_DAYS = 480;
/** The days a keyword's position is the average of. */
const KEYWORD_DAYS = 7;
/** Google allows 4096 characters in a filter; counted in bytes, for keywords in other scripts. */
const FILTER_BYTES = 4000;
const DAY_MS = 86_400_000;

// ---- The database side (20261226171000_32_seo_sync.sql) ----------------------------------------------------

export type SeoProvider = "search_console" | "ga4";

export interface SeoTarget extends Target {
  /** sc-domain:example.com, https://www.example.com/, or the GA4 property's number. */
  property: string;
  /** The website, example.com. */
  domain: string;
  /** This property was never read to its end, or not for 90 days: read all the history there is. */
  isNew: boolean;
  /** Tracked keywords, in the spelling the database keeps them in. Search Console only. */
  keywords: string[];
}

/** One row for public.seo_sync_write; the kinds are described there. */
export type Row = { kind: "day" | "keyword" } & Record<string, unknown>;

export interface SeoStore {
  targets(): Promise<SeoTarget[]>;
  write(site: SeoTarget, rows: Row[]): Promise<number>;
  done(site: SeoTarget, outcome: TargetOutcome): Promise<void>;
}

/** Over a service-role client. Every call may be repeated. Failures carry the function's name and a code only. */
export function createSeoStore(db: RpcClient, provider: SeoProvider): SeoStore {
  const call = (name: string, args: Record<string, unknown>) =>
    withRetry(async (signal) => {
      const { data, error } = await db.rpc(name, { p_provider: provider, ...args }).abortSignal(signal);
      if (error) throw new Error(`${name} failed (${error.code || "?"})`);
      return data;
    });
  return {
    targets: async () => {
      const data = await call("seo_sync_targets", {});
      return (Array.isArray(data) ? data : []).map((s) => ({
        id: String(s.site_id),
        property: String(s.property),
        domain: String(s.domain),
        isNew: s.is_new === true,
        // Never read: while the client has not given access yet, the sync is not late (Target.awaited).
        awaited: s.awaited === true,
        keywords: Array.isArray(s.keywords) ? s.keywords.map(String) : [],
      }));
    },
    write: async (site, rows) =>
      Number(await call("seo_sync_write", { p_site_id: site.id, p_property: site.property, p_domain: site.domain, p_rows: rows })),
    done: async (site, outcome) => {
      await call("seo_sync_done", {
        p_site_id: site.id,
        p_property: site.property,
        p_domain: site.domain,
        p_read_to: outcome.ok ? outcome.readTo : null,
        p_error: outcome.ok ? null : outcome.code,
      });
    },
  };
}

// ---- Reading Google's answers ------------------------------------------------------------------------------

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.filter(isObject) : []);

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

/** A number Google sent, as a number or as text. Anything else makes the record unusable, never a 0. */
function amount(value: unknown, least: number, whole: boolean): number {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n < least || (whole && !Number.isSafeInteger(n))) throw new Error("not a usable number");
  return n;
}
function dayIn(value: unknown, window: Window): string {
  if (typeof value !== "string" || !DAY.test(value) || value < window.from || value > window.to) throw new Error("not a day that was asked for");
  return value;
}

const LIMITS = ["rateLimitExceeded", "userRateLimitExceeded", "quotaExceeded", "dailyLimitExceeded", "RATE_LIMIT_EXCEEDED"];
const SETUP = ["accessNotConfigured", "SERVICE_DISABLED", "ACCESS_TOKEN_SCOPE_INSUFFICIENT"];

/**
 * What Google's refusal means. 403 is used for three things: this property is not shared with the service account
 * (this site only), a limit (wait), and an API that is not switched on in the Google Cloud project (every site).
 */
export const refusal: Classify = (status, body) => {
  const error = isObject(body) && isObject(body.error) ? body.error : {};
  const reasons = [...list(error.errors), ...list(error.details)].map((e) => e.reason);
  if (status === 403 && reasons.some((r) => LIMITS.includes(String(r)))) return new SyncError("rate_limit", "rate_limited");
  if (status === 403 && reasons.some((r) => SETUP.includes(String(r)))) return new SyncError("auth", "http_403", { status: "access_removed" });
  if (status === 404) return new SyncError("target", "http_404", { status: "access_removed" });
  return null;
};

/** An access token for this run, asked for once. The key goes nowhere: only a signature made with it is sent. */
function tokens(scope: string, now: () => number) {
  const ofRun = new WeakMap<Context, Promise<string>>();
  const ask = async (ctx: Context): Promise<string> => {
    const email = ctx.secret.field("client_email");
    const privateKeyPem = ctx.secret.field("private_key");
    // The secret is not a service account's key file.
    if (!email || !privateKeyPem) throw new SyncError("auth", "token_missing");
    let assertion: string;
    try {
      assertion = await signAssertion({ email, privateKeyPem }, scope, now());
    } catch {
      throw new SyncError("auth", "token_missing");
    }
    const { body } = await ctx.call(
      GOOGLE_TOKEN_URL,
      { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: assertionBody(assertion) },
      // invalid_grant, invalid_client, disabled_client: the key was removed or the account is gone.
      (status) => (status === 429 || status === 408 || status >= 500 ? null : new SyncError("auth", `http_${status}`)),
    );
    const token = isObject(body) ? body.access_token : undefined;
    if (typeof token !== "string" || token === "") throw new SyncError("retry", "bad_json");
    return token;
  };
  return (ctx: Context): Promise<string> => {
    let token = ofRun.get(ctx);
    if (!token) {
      token = ask(ctx);
      ofRun.set(ctx, token);
      token.catch(() => ofRun.delete(ctx));
    }
    return token;
  };
}

async function post(ctx: Context, token: string, url: string, body: Json): Promise<Json> {
  const reply = await ctx.call(
    url,
    { method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(body) },
    refusal,
  );
  if (!isObject(reply.body)) throw new SyncError("target", "bad_json");
  return reply.body;
}

const windowOf = (target: SeoTarget, window: Window): Window =>
  target.isNew ? { from: addDays(window.to, 1 - FIRST_DAYS), to: window.to } : window;

// ---- Search Console ----------------------------------------------------------------------------------------

export interface GscRaw {
  kind: "day" | "keyword";
  row: Json;
  window: Window;
}

/** Keywords as one RE2 pattern that matches each of them whole. */
export const keywordPattern = (keywords: readonly string[]): string =>
  `^(${keywords.map((k) => k.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")).join("|")})$`;

/** As many keywords from `at` on as fit one filter; at least one. */
export function keywordBatch(keywords: readonly string[], at: number): string[] {
  const size = (list: string[]) => new TextEncoder().encode(keywordPattern(list)).length;
  const batch = keywords.slice(at, at + 1);
  for (const keyword of keywords.slice(at + 1)) {
    if (size([...batch, keyword]) > FILTER_BYTES) break;
    batch.push(keyword);
  }
  return batch;
}

export function createSearchConsole(store: SeoStore, now: () => number = () => Date.now()): Connector<SeoTarget, GscRaw, Row> {
  const token = tokens(GSC_SCOPE, now);
  return {
    provider: "search_console",
    job: "gsc.search.daily",
    hosts: ["www.googleapis.com", "oauth2.googleapis.com"],
    window: (at, lastRead) => lastDays(at, DAYS, lastRead),
    listTargets: () => store.targets(),
    async fetchPage(ctx, target, given, cursor): Promise<Page<GscRaw>> {
      const url = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(target.property)}/searchAnalytics/query`;
      const ask = async (window: Window, more: Json) =>
        list((await post(ctx, await token(ctx), url, { startDate: window.from, endDate: window.to, type: "web", dataState: "final", ...more })).rows);
      if (cursor === null) {
        const window = windowOf(target, given);
        const rows = await ask(window, { dimensions: ["date"], rowLimit: 1000 });
        const days = rows.map((r) => String((r.keys as unknown[] | undefined)?.[0])).filter((d) => DAY.test(d)).sort();
        const last = days.at(-1);
        return {
          records: rows.map((row) => ({ kind: "day", row, window })),
          next: last !== undefined && target.keywords.length > 0 ? `keywords ${last} 0` : null,
        };
      }
      const [, last, from] = /^keywords (\d{4}-\d{2}-\d{2}) (\d{1,6})$/.exec(cursor) ?? [];
      if (last === undefined) throw new SyncError("target", "unsafe_cursor");
      const batch = keywordBatch(target.keywords, Number(from));
      // The list became shorter since the last run.
      if (batch.length === 0) return { records: [], next: null };
      const window = { from: addDays(last, 1 - KEYWORD_DAYS), to: last };
      const rows = await ask(window, {
        dimensions: ["query"],
        dimensionFilterGroups: [{ filters: [{ dimension: "query", operator: "includingRegex", expression: keywordPattern(batch) }] }],
        rowLimit: 25_000,
      });
      const next = Number(from) + batch.length;
      return {
        records: rows.map((row) => ({ kind: "keyword", row, window })),
        next: next < target.keywords.length ? `keywords ${last} ${next}` : null,
      };
    },
    map({ kind, row, window }, target) {
      const key = Array.isArray(row.keys) ? row.keys[0] : undefined;
      const position = amount(row.position, 1, false);
      if (kind === "keyword")
        return target.keywords.includes(String(key)) ? { kind, keyword: key, position, checked_on: window.to } : null;
      return { kind, date: dayIn(key, window), clicks: amount(row.clicks, 0, true), impressions: amount(row.impressions, 0, true), position };
    },
    upsert: (rows, target) => store.write(target, rows),
    targetDone: (target, outcome) => store.done(target, outcome),
  };
}

// ---- Google Analytics 4 ------------------------------------------------------------------------------------

export interface Ga4Raw {
  day: unknown;
  sessions: unknown;
  keyEvents: unknown;
  window: Window;
}

/** The website and its parts: example.com and www.example.com, not notexample.com. */
export const hostPattern = (domain: string): string => `^(.+\\.)?${domain.replace(/\./g, "\\.")}$`;

/** The day at this moment in a time zone; India's when the zone is not known. */
export function todayIn(ms: number, zone: unknown): string {
  const read = (timeZone: string) => new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(ms);
  try {
    return read(typeof zone === "string" && zone !== "" ? zone : "Asia/Kolkata");
  } catch {
    return read("Asia/Kolkata");
  }
}

export function createAnalytics(store: SeoStore, now: () => number = () => Date.now()): Connector<SeoTarget, Ga4Raw, Row> {
  const token = tokens(GA4_SCOPE, now);
  return {
    provider: "ga4",
    job: "ga4.organic.daily",
    hosts: ["analyticsdata.googleapis.com", "oauth2.googleapis.com"],
    window: (at, lastRead) => lastDays(at, DAYS, lastRead),
    listTargets: () => store.targets(),
    async fetchPage(ctx, target, given): Promise<Page<Ga4Raw>> {
      const window = windowOf(target, given);
      const body = await post(
        ctx,
        await token(ctx),
        `https://analyticsdata.googleapis.com/v1beta/properties/${encodeURIComponent(target.property)}:runReport`,
        {
          dateRanges: [{ startDate: window.from, endDate: window.to }],
          dimensions: [{ name: "date" }],
          metrics: [{ name: "sessions" }, { name: "keyEvents" }],
          dimensionFilter: {
            andGroup: {
              expressions: [
                { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: CHANNEL } } },
                { filter: { fieldName: "hostName", stringFilter: { matchType: "FULL_REGEXP", value: hostPattern(target.domain) } } },
              ],
            },
          },
          keepEmptyRows: false,
          limit: "1000",
        },
      );
      const names = list(body.metricHeaders).map((h) => h.name);
      const sessions = names.indexOf("sessions");
      const keyEvents = names.indexOf("keyEvents");
      const rows = list(body.rows);
      if (rows.length > 0 && (sessions < 0 || keyEvents < 0)) throw new SyncError("target", "bad_json");
      const today = todayIn(now(), isObject(body.metadata) ? body.metadata.timeZone : undefined);
      return {
        records: rows
          .map((r) => ({
            // 20261224
            day: String(list(r.dimensionValues)[0]?.value).replace(/^(\d{4})(\d{2})(\d{2})$/, "$1-$2-$3"),
            sessions: list(r.metricValues)[sessions]?.value,
            keyEvents: list(r.metricValues)[keyEvents]?.value,
            window,
          }))
          .filter((r) => r.day < today || !DAY.test(r.day)),
        next: null,
      };
    },
    // Key events can be parts of one: Google shares an event between the visits that led to it.
    map: ({ day, sessions, keyEvents, window }) => ({
      kind: "day",
      date: dayIn(day, window),
      sessions: amount(sessions, 0, true),
      key_events: amount(keyEvents, 0, false),
    }),
    upsert: (rows, target) => store.write(target, rows),
    targetDone: (target, outcome) => store.done(target, outcome),
  };
}
