// What the social connectors share (P3-T05, docs/08): the accounts and rows of the database side, numbers and days.
// The adapters (meta_social.ts, youtube.ts, linkedin.ts) ask their platform and hand over records; mapRecord turns
// every record into a row the same way.
//
//   which accounts  the ones the team entered, by handle. The platform's id is looked up once and then kept. An
//                   account the token can also reach but nobody entered is never read and never made.
//   missing         a figure the platform did not send is left out of the row, never 0 (G-10). A sum is only a sum when
//                   every part of it was sent.
//   days            the platform's own: Meta and YouTube count days in Pacific time, LinkedIn in UTC. Figures are read
//                   for days that are over; the follower count is today's.
//   posts           those of the last 28 days, every night again, because their figures keep growing. The database puts
//                   them on the calendar's posts by their link.
//
// Pure module: no Deno globals; index.ts passes the database. Tests use fixtures (G-12).

import { type Connector, type Context, lastDays, type Page, type Provider, SyncError, type Target, type TargetOutcome, type Window } from "../_shared/connector.ts";
import { withRetry } from "../_shared/retry.ts";
import type { RpcClient } from "../_shared/runner.ts";

/** Days read again every night: Meta says its figures can be 48 hours late. */
export const DAYS = 4;
/** An account's first read. */
export const FIRST_DAYS = 30;
/** How long a post's figures are read. */
export const POST_DAYS = 28;
const DAY_MS = 86_400_000;

export interface SocialTarget extends Target {
  platform: string;
  /** Without @ and in small letters (private.social_handle_key). */
  handle: string;
  externalId: string | null;
  /** Never read to its end. */
  isNew: boolean;
  /** Never read, and the platform may not have given us access yet. */
  awaited: boolean;
}

/** One row for public.social_sync_write; the kinds are described there. */
export type Row = { kind: Raw["kind"] } & Record<string, unknown>;

/** A figure as the platform sent it; a list is added up. */
type Figure = unknown;
const FIGURES = ["followers", "reach", "impressions", "engagements", "saves", "shares", "link_clicks", "views"] as const;
export type Figures = Partial<Record<(typeof FIGURES)[number], Figure>>;
export type Raw =
  | { kind: "profile"; id: unknown; handle: unknown }
  | { kind: "day"; date: unknown; figures: Figures }
  /** at: a time as text, or milliseconds. */
  | { kind: "post"; id: unknown; url: unknown; at: unknown; figures: Figures }
  /** A figure the platform does not give any more: counted as unusable, so the run says so. */
  | { kind: "gone" };

export interface SocialStore {
  targets(provider: Provider): Promise<SocialTarget[]>;
  write(accountId: string, rows: Row[]): Promise<number>;
  /** note: read to its end, but not everything of it: a code, shown with the account. */
  done(accountId: string, outcome: TargetOutcome, note?: string): Promise<void>;
  /** The connection's token was refused: every account that worked shows it. */
  tokenRefused(provider: Provider, code: string): Promise<void>;
}

/** Over a service-role client. Every call may be repeated. Failures carry the function's name and a code only. */
export function createSocialStore(db: RpcClient): SocialStore {
  const call = (name: string, args: Record<string, unknown>) =>
    withRetry(async (signal) => {
      const { data, error } = await db.rpc(name, args).abortSignal(signal);
      if (error) throw new Error(`${name} failed (${error.code || "?"})`);
      return data;
    });
  return {
    targets: async (provider) => {
      const data = await call("social_sync_targets", { p_provider: provider });
      return (Array.isArray(data) ? data : []).map((a) => ({
        id: String(a.social_account_id),
        platform: String(a.platform),
        handle: String(a.handle),
        externalId: typeof a.external_id === "string" ? a.external_id : null,
        isNew: a.is_new === true,
        awaited: a.awaited === true,
      }));
    },
    write: async (accountId, rows) => Number(await call("social_sync_write", { p_social_account_id: accountId, p_rows: rows })),
    done: async (accountId, outcome, note) => {
      await call("social_sync_done", {
        p_social_account_id: accountId,
        p_read_to: outcome.ok ? outcome.readTo : null,
        p_error: outcome.ok ? null : outcome.code,
        p_status: outcome.ok ? null : outcome.status,
        p_note: outcome.ok ? (note ?? null) : null,
      });
    },
    tokenRefused: async (provider, code) => {
      await call("social_sync_token_refused", { p_provider: provider, p_error: code });
    },
  };
}

// ---- Values ------------------------------------------------------------------------------------------------

export type Json = Record<string, unknown>;
export const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);
export const object = (v: unknown): Json => (isObject(v) ? v : {});
export const text = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);
/** Records of a list. An answer without its list is a fault, not an empty list: better a failed account than days missing without a word. */
export function records(v: unknown): Json[] {
  if (!Array.isArray(v)) throw new SyncError("target", "bad_json");
  return v.filter(isObject);
}

/**
 * A whole number, or a list of them added up; null when it, or any part, was not sent. Anything else is refused. LinkedIn
 * can send a negative part (a like that was taken back); no total is below 0.
 */
export function figure(value: Figure): number | null {
  const part = (v: unknown): number | null => {
    if (v === undefined || v === null) return null;
    if (!/^-?\d{1,15}$/.test(String(v))) throw new Error("not a count");
    return Number(v);
  };
  const parts = (Array.isArray(value) ? value : [value]).map(part);
  if (parts.length === 0 || parts.includes(null)) return null;
  return Math.max(0, (parts as number[]).reduce((a, b) => a + b, 0));
}

export function mapRecord(raw: Raw): Row | null {
  if (raw.kind === "gone") throw new Error("a figure is not given any more");
  if (raw.kind === "profile") {
    const id = typeof raw.id === "number" ? String(raw.id) : text(raw.id);
    if (id === null) throw new Error("no id");
    return { kind: "profile", id, handle: text(raw.handle) };
  }
  const row: Record<string, number> = {};
  for (const name of FIGURES) {
    const n = figure(raw.figures[name]);
    if (n !== null) row[name] = n;
  }
  if (raw.kind === "day") {
    if (typeof raw.date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw.date)) throw new Error("not a day");
    return Object.keys(row).length === 0 ? null : { kind: "day", date: raw.date, ...row };
  }
  const [id, url] = [text(raw.id), text(raw.url)];
  if (id === null || url === null) throw new Error("incomplete post");
  const at = new Date(typeof raw.at === "number" ? raw.at : String(raw.at));
  return { kind: "post", id, url, published_at: Number.isNaN(at.getTime()) ? null : at.toISOString(), ...row };
}

// ---- Days --------------------------------------------------------------------------------------------------

export const PACIFIC = "America/Los_Angeles";
export const addDays = (day: string, n: number) => new Date(Date.parse(day) + n * DAY_MS).toISOString().slice(0, 10);

function parts(ms: number, zone: string) {
  const format = new Intl.DateTimeFormat("en-GB", {
    timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23",
  });
  const found = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, p.value]));
  return { day: `${found.year}-${found.month}-${found.day}`, ms: Date.parse(`${found.year}-${found.month}-${found.day}T${found.hour}:${found.minute}:${found.second}Z`) };
}
/** The day at this moment in the zone, YYYY-MM-DD. */
export const dayIn = (ms: number, zone: string) => parts(ms, zone).day;
/** When a day begins in the zone, in milliseconds. */
export function dayStart(day: string, zone: string): number {
  const utc = Date.parse(`${day}T00:00:00Z`);
  // The zone's offset at that moment; asked twice, because the first guess can lie on the other side of a clock change.
  const offset = (ms: number) => parts(ms, zone).ms - Math.floor(ms / 1000) * 1000;
  return utc - offset(utc - offset(utc));
}

/**
 * The days to read of an account, all over, in the zone its platform counts in. The runner's window is in India's days,
 * which are ahead of both zones, so one day more is read at its start. Null: no day is over since the last read.
 */
export function platformDays(window: Window, target: Pick<SocialTarget, "isNew">, today: string): Window {
  const to = addDays(today, -1);
  const from = target.isNew ? addDays(today, -FIRST_DAYS) : addDays(window.from, -1);
  return { from: from < to ? from : to, to };
}
/** Posts published since then are read. */
export const postsSince = (now: number) => now - POST_DAYS * DAY_MS;

// ---- The connector around an adapter -----------------------------------------------------------------------

/** Where an account goes on after its first page: a stage and the values it needs, none of them with a | in it. */
export const writePlace = (stage: string, ...values: (string | number)[]) => [stage, ...values].join("|");
export function readPlace(cursor: string): { stage: string; values: string[] } {
  const [stage, ...values] = cursor.split("|");
  return { stage, values };
}
/** The runner then begins the account again. */
export const badPlace = () => new SyncError("target", "unsafe_cursor");
/** The platform does not know this handle, or does not show us the account: we have no access to it (yet). */
export const notFound = () => new SyncError("target", "http_404", { status: "access_removed" });

export interface Adapter {
  provider: Provider;
  job: string;
  hosts: readonly string[];
  /** Before the accounts are read: something the platform tells about all of them at once. */
  prepare?(ctx: Context): Promise<void>;
  page(ctx: Context, target: SocialTarget, window: Window, cursor: string | null): Promise<Page<Raw>>;
}

export function socialConnector(store: SocialStore, adapter: Adapter): Connector<SocialTarget, Raw, Row> {
  /** Accounts of this run that were read without a figure the platform does not give any more. */
  const incomplete = new Set<string>();
  /** A refused token is the whole connection's: every account of it that worked says so. */
  const noting = async <T>(work: () => Promise<T>): Promise<T> => {
    try {
      return await work();
    } catch (error) {
      if (error instanceof SyncError && error.kind === "auth") await store.tokenRefused(adapter.provider, error.code).catch(() => {});
      throw error;
    }
  };
  return {
    provider: adapter.provider,
    job: adapter.job,
    hosts: adapter.hosts,
    // A night's accounts need more than one run.
    openFirst: true,
    window: (now, lastRead) => lastDays(now, DAYS, lastRead),
    listTargets: (ctx) =>
      noting(async () => {
        const targets = await store.targets(adapter.provider);
        if (targets.length > 0) await adapter.prepare?.(ctx);
        return targets;
      }),
    fetchPage: async (ctx, target, window, cursor) => {
      const page = await noting(() => adapter.page(ctx, target, window, cursor));
      if (page.records.some((r) => r.kind === "gone")) incomplete.add(target.id);
      return page;
    },
    map: (raw) => mapRecord(raw),
    upsert: (rows, target) => store.write(target.id, rows),
    targetDone: (target, outcome) => store.done(target.id, outcome, incomplete.has(target.id) ? "unusable_rows" : undefined),
  };
}
