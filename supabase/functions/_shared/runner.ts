// The sync runner (P3-T01, docs/08): runs one connector over its provider's connection.
//
//   start     public.sync_start takes the connection's lock and opens the sync_runs row. Another run on the
//             same connection: "busy", nothing happens.
//   read      targets in the order of their ids; each page is mapped, upserted, and then saved as progress
//             (public.sync_progress: counts, the place to go on from, a longer lease).
//   trouble   rate limit or server error: wait and try again while there is time; if the wait is too long, the
//             target is left for the next run. A target that fails is counted and the run goes on. A refused
//             token stops the run and marks the connection.
//   fairness  while other targets wait, one takes at most half of the time that is left, then goes to the end
//             of the line. Pages that repeat, more than MAX_PAGES of them, or an answer that is too large fail
//             that target alone.
//   time      nothing new starts once the budget is spent: the run ends with its place saved, and the next run
//             goes on from there, in the same window. That is how a long backfill finishes. It then reads
//             today's window as well: after an outage the old days are not mistaken for fresh ones.
//   finish    public.sync_finish: ok, partial or failed, the counts, a short error code, the connection's
//             health, and the alert rules that read the data.
//
// A run that dies without finishing keeps its last saved place; its lock ends with the lease (5 minutes).
// With LIVE_CALLS not 1, or no token stored, nothing is called and nothing is recorded as synced.
// Nothing here logs or stores a token, a link, a provider's text or an account's name: codes and counts only.
//
// Pure module: no Deno globals; index.ts of each function passes the database, the fetch and the settings.

import { json, refuseUnlessCron } from "./auth.ts";
import { type Connector, type Context, createCall, type LostStatus, SyncError, type Target, type Window } from "./connector.ts";
import type { FetchLike } from "./http.ts";
import { withRetry } from "./retry.ts";
import { Secret } from "./vault.ts";

/** Under pg_net's 60 s, with room for one last request (15 s). */
export const BUDGET_MS = 40_000;
export const LEASE_S = 300;
export const BATCH = 500;
export const TRIES = 4;
/** Pages of one target in one window, over all the runs it takes. */
export const MAX_PAGES = 1000;
/** Targets begun and not finished at one time, and the length of a cursor: private.check_resume takes 30 000 characters. */
export const MAX_OPEN = 10;
export const MAX_CURSOR = 2000;

export type RunStatus = "ok" | "partial" | "failed";

/** Of one run. A target that is read twice in it (an older window, then today's) counts once. */
export interface Counts {
  rows_in: number;
  rows_upserted: number;
  rows_failed: number;
  targets_total: number;
  targets_failed: number;
}

/** A target that was begun and not finished. */
export interface Place {
  target: string;
  /** Its next page. */
  cursor: string | null;
  /** Pages read so far, in any run. */
  pages: number;
  /** The provider wanted a longer wait than a run has, and no page has been read since. The second time, it fails. */
  waited: boolean;
}

/** Where the next run goes on. */
export interface Resume {
  /** When this window was made: once it is read to its end, every target is read up to here. */
  at: string;
  window: Window;
  /** The last target begun, in the order of ids. Those after it are still to be read. */
  after: string | null;
  open: Place[];
  /** The first target's failure in this window, so that it is not forgotten when a later run finishes it. */
  failed: string | null;
}

export interface Finish {
  status: RunStatus;
  counts: Counts;
  error: string | null;
  resume: Resume | null;
  connectionStatus: LostStatus | null;
  /** False: only older days were read. Recorded, but not a fresh sync. */
  upToDate: boolean;
  /** Every target was read up to this time (Resume.at of the last window read to its end). */
  completeAt: string | null;
  alertRules: string[];
}

export type Started =
  | { state: "started"; runId: string; accountRef: string | null; resume: unknown; lastComplete: Date | null }
  | { state: "busy" | "not_connected" };

/** The five RPCs of 20261225110000_28_integrations.sql. */
export interface SyncStore {
  connections(provider: string): Promise<{ id: string; ready: boolean }[]>;
  start(connectionId: string, job: string): Promise<Started>;
  secret(runId: string): Promise<Secret | null>;
  progress(runId: string, counts: Counts, resume: Resume): Promise<boolean>;
  finish(runId: string, result: Finish): Promise<boolean>;
}

export interface RunnerDeps {
  store: SyncStore;
  fetch: FetchLike;
  /** LIVE_CALLS=1 (liveFromEnv). False: nothing is called. */
  live: boolean;
  /** One line of counts and codes. */
  log(line: string): void;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  budgetMs?: number;
}

export interface Outcome extends Partial<Counts> {
  state: RunStatus | "busy" | "not_connected" | "live_off" | "lock_lost";
  error?: string | null;
  more?: boolean;
}

/** The codes that may be stored: the same list as private.sync_error_code (runner.test.ts compares them). */
export const CODES: readonly string[] =
  ("token_missing,token_changed,lease_expired,time_limit,rate_limited,catching_up,no_accounts,unusable_rows," +
    "page_repeats,too_many_pages,unsafe_cursor,too_large,bad_json,timeout,network,not_https,host_not_allowed," +
    "connector_error,internal_error").split(",");
/** And an HTTP status, or a provider's error number: too short for an account's id. */
const NUMBERED = /^(http_[1-5]\d{2}|(graph|google|youtube|linkedin)\.\d{1,6})$/;

/** A code that may be stored; anything else becomes unspecified_error (the database checks again). */
export function safeCode(code: string, secret?: Secret): string {
  return (CODES.includes(code) || NUMBERED.test(code)) && !secret?.appearsIn(code) ? code : "unspecified_error";
}

const isCursor = (value: unknown): value is string | null => value === null || typeof value === "string";

/** A saved place we wrote ourselves, or null when it is anything else. */
export function parseResume(value: unknown): Resume | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<Resume>;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof v.at !== "string" || Number.isNaN(Date.parse(v.at)) || !isCursor(v.after) || !Array.isArray(v.open)) return null;
  if (typeof v.window !== "object" || v.window === null) return null;
  const { from, to } = v.window;
  if (typeof from !== "string" || typeof to !== "string" || !day.test(from) || !day.test(to)) return null;
  const open: Place[] = [];
  for (const p of v.open as (Partial<Place> | null)[]) {
    if (typeof p?.target !== "string" || !isCursor(p.cursor) || !Number.isInteger(p.pages)) return null;
    open.push({ target: p.target, cursor: p.cursor, pages: p.pages!, waited: p.waited === true });
  }
  return { at: v.at, window: { from, to }, after: v.after, open, failed: typeof v.failed === "string" ? safeCode(v.failed) : null };
}

/** A next page nobody should ask for or keep: a link, the token, or a text that is no cursor. */
const unsafeCursor = (cursor: string, secret: Secret) =>
  cursor.length > MAX_CURSOR ||
  /:\/\/|^\s*[\\/]{2}|\p{Cc}|access_token|refresh_token|client_secret|bearer /iu.test(cursor) ||
  secret.appearsIn(cursor);

/** The run stops here and the next one goes on: its time is spent, or every target left has to wait. */
class Cut extends Error {}
/** The provider wants a longer wait than there is time for. */
class TooLong extends Error {
  /** A rate limit, not a server error. */
  readonly limited: boolean;
  constructor(limited: boolean, code: string) {
    super(code);
    this.limited = limited;
  }
}
class LockLost extends Error {}

export async function runConnector<T extends Target, Raw, Row>(
  connector: Connector<T, Raw, Row>,
  deps: RunnerDeps,
): Promise<Outcome[]> {
  const now = deps.now ?? (() => Date.now());
  const deadline = now() + (deps.budgetMs ?? BUDGET_MS);
  const say = (outcome: Outcome): Outcome => {
    const counts = outcome.rows_in === undefined
      ? ""
      : ` in=${outcome.rows_in} written=${outcome.rows_upserted} unusable=${outcome.rows_failed}` +
        ` targets=${outcome.targets_total} failed=${outcome.targets_failed}${outcome.more ? " more=1" : ""}`;
    deps.log(`[sync] ${connector.job} ${outcome.state}${counts}${outcome.error ? ` error=${outcome.error}` : ""}`);
    return outcome;
  };
  if (!deps.live) return [say({ state: "live_off" })];
  const ready = (await deps.store.connections(connector.provider)).filter((c) => c.ready);
  if (ready.length === 0) return [say({ state: "not_connected" })];
  const out: Outcome[] = [];
  for (const connection of ready) {
    if (now() >= deadline) break;
    out.push(say(await runConnection(connector, connection.id, deps, now, deadline)));
  }
  return out;
}

async function runConnection<T extends Target, Raw, Row>(
  connector: Connector<T, Raw, Row>,
  connectionId: string,
  deps: RunnerDeps,
  now: () => number,
  deadline: number,
): Promise<Outcome> {
  const { store } = deps;
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const started = await store.start(connectionId, connector.job);
  if (started.state !== "started") return { state: started.state };
  const { runId } = started;

  const counts: Counts = { rows_in: 0, rows_upserted: 0, rows_failed: 0, targets_total: 0, targets_failed: 0 };
  let resume = parseResume(started.resume);
  let secret: Secret | null = null;
  const targets = new Set<string>();
  const failedTargets = new Set<string>();
  let firstError = resume?.failed ?? null;
  let targetsOk = 0;
  let pages = 0;
  /** Of these, pages of today's window. */
  let freshPages = 0;
  let completeAt: string | null = null;

  const close = async (status: RunStatus, error: string | null, lost: LostStatus | null = null, upToDate = freshPages > 0) => {
    const code = status === "ok" ? null : safeCode(error ?? "unspecified_error", secret ?? undefined);
    const held = await store.finish(runId, {
      status,
      counts,
      error: code,
      resume,
      connectionStatus: lost,
      upToDate,
      completeAt,
      alertRules: connector.alertRules ?? [],
    });
    return held ? { state: status, error: code, more: resume !== null, ...counts } : { state: "lock_lost" as const };
  };
  /** Stopped before the end. Nothing read at all is not a sync: the data is as old as before. */
  const stop = (code: string, lost: LostStatus | null = null) => {
    const why = code === "time_limit" && pages > 0 && freshPages === 0 ? "catching_up" : code;
    return close(pages > 0 ? "partial" : "failed", lost === null ? (firstError ?? why) : code, lost);
  };
  /** Read to the end. */
  const complete = () => {
    if (targetsOk === 0) return close("failed", firstError);
    if (firstError !== null) return close("partial", firstError);
    return counts.rows_failed > 0 ? close("partial", "unusable_rows") : close("ok", null);
  };

  /** Tries again on a rate limit or a server error, while the wait ends before `until`. */
  const patiently = async <R>(attempt: () => Promise<R>, until: number): Promise<R> => {
    for (let i = 0; ; i += 1) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof SyncError) || (error.kind !== "rate_limit" && error.kind !== "retry")) throw error;
        const limited = error.kind === "rate_limit";
        if (!limited && i + 1 >= TRIES) throw error;
        const pause = Math.max(error.retryAfterMs ?? 0, 1000 * 2 ** i);
        if (now() + pause >= until) throw new TooLong(limited, limited ? "rate_limited" : error.code);
        await sleep(pause);
      }
    }
  };

  /** Reads one window to its end: all of it, or what a saved place left. today: is it today's? */
  const readWindow = async (ctx: Context, all: T[], place: Resume, today: boolean) => {
    const byId = new Map(all.map((t) => [t.id, t]));
    const fresh = all.filter((t) => place.after === null || t.id > place.after);
    const state: Resume = { ...place, open: place.open.filter((p) => byId.has(p.target)) };
    resume = state;
    for (const { id } of fresh) targets.add(id);
    for (const p of state.open) targets.add(p.target);
    counts.targets_total = targets.size;
    let okHere = 0;
    /** Left for the next run. */
    const resting = new Set<Place>();
    let restCode = "rate_limited";
    let limitedInARow = 0;

    /** One target's turn: true when it is read to its end, false when its share of the time is used. */
    const turn = async (target: T, at: Place, until: number): Promise<boolean> => {
      const seen = new Set([at.cursor]);
      for (let first = true; ; first = false) {
        if (now() >= deadline) throw new Cut("time_limit");
        if (!first && now() >= until) return false;
        if (at.pages >= MAX_PAGES) throw new SyncError("target", "too_many_pages");
        let page;
        try {
          page = await patiently(() => connector.fetchPage(ctx, target, state.window, at.cursor), until);
        } catch (error) {
          // A saved page the provider no longer knows: once more from the target's start. Its pages still count.
          if (!first || at.cursor === null || !(error instanceof SyncError) || error.kind !== "target") throw error;
          at.cursor = null;
          seen.add(null);
          continue;
        }
        const next = page.next === "" ? null : page.next;
        if (next !== null && unsafeCursor(next, ctx.secret)) throw new SyncError("target", "unsafe_cursor");
        if (next !== null && seen.has(next)) throw new SyncError("target", "page_repeats");
        seen.add(next);
        const rows: Row[] = [];
        for (const raw of page.records) {
          try {
            const row = connector.map(raw, target);
            if (row !== null) rows.push(row);
          } catch {
            counts.rows_failed += 1;
          }
        }
        let written = 0;
        for (let i = 0; i < rows.length; i += BATCH) {
          written += await patiently(() => connector.upsert(rows.slice(i, i + BATCH), target), until);
        }
        counts.rows_in += page.records.length;
        counts.rows_upserted += written;
        pages += 1;
        if (today) freshPages += 1;
        Object.assign(at, { cursor: next, pages: at.pages + 1, waited: false });
        if (next === null) state.open.splice(state.open.indexOf(at), 1);
        if (!(await store.progress(runId, counts, state))) throw new LockLost();
        if (next === null) return true;
        if (page.pauseMs) {
          if (now() + page.pauseMs >= until) throw new TooLong(true, "rate_limited");
          await sleep(page.pauseMs);
        }
      }
    };

    for (;;) {
      const waiting = state.open.filter((p) => !resting.has(p));
      if (fresh.length === 0 && waiting.length === 0) break;
      if (now() >= deadline) throw new Cut("time_limit");
      if (limitedInARow >= 2) throw new Cut("rate_limited");
      // Those not begun yet come first, so that no target waits behind the same one run after run.
      let at = waiting[0];
      if (fresh.length > 0 && state.open.length < MAX_OPEN) {
        state.after = fresh.shift()!.id;
        at = { target: state.after, cursor: null, pages: 0, waited: false };
        state.open.push(at);
      }
      const target = byId.get(at.target)!;
      const othersWait = fresh.length > 0 || waiting.some((p) => p !== at);
      const fail = async (code: string, status: LostStatus | null) => {
        state.open = state.open.filter((p) => p !== at);
        failedTargets.add(target.id);
        counts.targets_failed = failedTargets.size;
        state.failed ??= code;
        firstError ??= code;
        // A connector that cannot even note the failure does not stop the others.
        await connector.targetDone?.(target, { ok: false, code, status }).catch(() => {});
      };
      let limited = false;
      try {
        if (await turn(target, at, othersWait ? now() + (deadline - now()) / 2 : deadline)) {
          if (today) await connector.targetDone?.(target, { ok: true });
          targetsOk += 1;
          okHere += 1;
        } else {
          state.open = [...state.open.filter((p) => p !== at), at];
        }
      } catch (error) {
        if (error instanceof Cut || error instanceof LockLost || (error instanceof SyncError && error.kind === "auth")) throw error;
        if (error instanceof TooLong) {
          limited = error.limited;
          // In an older window nobody waits for it: today's comes next.
          if (at.waited || !today || state.open.length >= MAX_OPEN) await fail(safeCode(error.message, ctx.secret), null);
          else {
            at.waited = true;
            resting.add(at);
            restCode = error.message;
          }
        } else if (error instanceof SyncError) await fail(safeCode(error.code, ctx.secret), error.status);
        // A fault in a connector is a failed target too: only its kind is known, its text is not repeated.
        else await fail("connector_error", null);
      }
      limitedInARow = limited ? limitedInARow + 1 : 0;
    }
    if (state.open.length > 0) throw new Cut(restCode);
    resume = null;
    // Not when every target failed: the next window must still reach back to the last good one.
    if (okHere > 0) completeAt = state.at;
  };

  try {
    secret = await store.secret(runId);
    if (secret === null) return await close("failed", "token_missing");
    const ctx: Context = { secret, accountRef: started.accountRef, call: createCall(deps.fetch, connector.hosts, now) };
    const all = (await patiently(() => connector.listTargets(ctx), deadline)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (all.length === 0) {
      // The connection works and there is nothing to read: said, not shown as a full success (G-10).
      resume = null;
      return await close("partial", "no_accounts", null, true);
    }
    const todays = (last: Date | null): Resume => ({
      at: new Date(now()).toISOString(),
      window: connector.window(new Date(now()), last),
      after: null,
      open: [],
      failed: null,
    });
    const saved = resume;
    let last = started.lastComplete;
    let wasToday = false;
    if (saved !== null) {
      wasToday = saved.window.to >= todays(last).window.to;
      await readWindow(ctx, all, saved, wasToday);
      if (completeAt !== null) last = new Date(completeAt);
    }
    try {
      await readWindow(ctx, all, todays(last), true);
    } catch (error) {
      // Today's window was read to its end already, with what an earlier run left: this was a second look.
      if (error instanceof Cut && wasToday && targetsOk > 0) return await complete();
      throw error;
    }
    return await complete();
  } catch (error) {
    if (error instanceof LockLost) return { state: "lock_lost" };
    if (error instanceof Cut || error instanceof TooLong) return await stop(error.message);
    if (error instanceof SyncError) return await stop(error.code, error.kind === "auth" ? error.status : null);
    return await close("failed", "internal_error");
  }
}

/** LIVE_CALLS=1, as for the delivery channels (config.ts). Never set in tests or CI (G-12). */
export const liveFromEnv = (env: (name: string) => string | undefined): boolean => env("LIVE_CALLS") === "1";

/** The part of a Supabase client the store needs. */
export interface RpcClient {
  rpc(name: string, args: Record<string, unknown>): {
    abortSignal(signal: AbortSignal): PromiseLike<{ data: unknown; error: { code?: string } | null }>;
  };
}

/** The store over a service-role client. Failures carry the function's name and an error code only. */
export function createSyncStore(db: RpcClient): SyncStore {
  const once = async (signal: AbortSignal, name: string, args: Record<string, unknown>) => {
    const { data, error } = await db.rpc(name, args).abortSignal(signal);
    if (error) throw new Error(`${name} failed (${error.code || "?"})`);
    return data;
  };
  const again = (name: string, args: Record<string, unknown>) => withRetry((signal) => once(signal, name, args));
  return {
    connections: async (provider) => {
      const data = await again("sync_connections", { p_provider: provider });
      return (Array.isArray(data) ? data : []).map((c) => ({ id: String(c.connection_id), ready: c.ready === true }));
    },
    // Not repeated: after a lost answer the row exists, and a second start would only find it busy.
    start: async (connectionId, job) => {
      const data = (await once(AbortSignal.timeout(15_000), "sync_start", {
        p_connection_id: connectionId,
        p_job: job,
        p_lease_seconds: LEASE_S,
      })) as Record<string, unknown> | null;
      if (data?.state === "started" && typeof data.run_id === "string") {
        return {
          state: "started",
          runId: data.run_id,
          accountRef: typeof data.account_ref === "string" ? data.account_ref : null,
          resume: data.resume ?? null,
          lastComplete: typeof data.last_complete_at === "string" ? new Date(data.last_complete_at) : null,
        };
      }
      return { state: data?.state === "busy" ? "busy" : "not_connected" };
    },
    secret: async (runId) => {
      const data = await again("sync_secret", { p_run_id: runId });
      return typeof data === "string" && data !== "" ? new Secret(data) : null;
    },
    progress: async (runId, counts, resume) =>
      (await again("sync_progress", { p_run_id: runId, p_counts: counts, p_resume: resume, p_lease_seconds: LEASE_S })) === true,
    finish: async (runId, r) =>
      (await again("sync_finish", {
        p_run_id: runId,
        p_status: r.status,
        p_counts: r.counts,
        p_error: r.error,
        p_resume: r.resume,
        p_connection_status: r.connectionStatus,
        p_alert_rules: r.alertRules,
        p_up_to_date: r.upToDate,
        p_complete_at: r.completeAt,
      })) === true,
  };
}

/**
 * The whole handler of a sync-* function: the signed cron call only, then the connector its body names
 * ({"job": "meta.insights.hourly"}). A function with one connector may leave the body empty.
 */
export async function handleSync(
  req: Request,
  name: string,
  // deno-lint-ignore no-explicit-any
  connectors: Connector<any, any, any>[],
  deps: RunnerDeps & { cronSecret: string | undefined },
): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, name);
  if (refused) return refused;
  let job: unknown;
  try {
    job = ((await req.json()) as { job?: unknown } | null)?.job;
  } catch {
    job = undefined;
  }
  const connector = job === undefined && connectors.length === 1 ? connectors[0] : connectors.find((c) => c.job === job);
  if (!connector) return json(400, { error: "unknown_job" });
  try {
    return json(200, { job: connector.job, runs: await runConnector(connector, deps) });
  } catch (error) {
    // Only the store throws here, and its messages are a function's name and a code.
    deps.log(`[sync] ${connector.job} error: ${error instanceof Error ? error.message.slice(0, 80) : "unknown"}`);
    return json(500, { error: "sync_failed" });
  }
}
