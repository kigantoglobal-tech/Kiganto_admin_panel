// The sync runner (P3-T01, docs/08): runs one connector over its provider's connection.
//
//   start     public.sync_start takes the connection's lock and opens the sync_runs row. Another run on the
//             same connection: "busy", nothing happens.
//   read      each run makes a round over all targets, in the order of their ids; each page is mapped, upserted,
//             and then saved as progress (public.sync_progress: counts, the place to go on from, a longer lease).
//   trouble   rate limit or server error: wait and try again while there is time; if the wait is too long, the
//             target is left for the next run. A target that fails is counted and the run goes on. A refused
//             token stops the run and marks the connection.
//   fairness  while others wait, a target takes at most half of the time that is left. One that is not finished
//             stays open, with its own window and page, and goes on after everyone was asked, with the time that
//             is left: in this run and the next ones. That is how a long backfill finishes. A run that could not
//             ask everyone is followed by one that first asks the rest. Pages that repeat, more than MAX_PAGES of
//             them, or an answer that is too large fail that target alone; the next round reads it again, from
//             where it was last read to.
//             With openFirst, what the last run left open goes on before those who were not asked yet.
//   good      the data is good up to the time to which EVERY target was read (everyoneReadTo). A slow or failing
//             target holds that time back, however often the others are read: the last good sync and the stale
//             alert go by it. Only a target without access (a SyncError with a status) does not.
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
/** Targets kept open, kept to begin again, and the length of a cursor: private.check_resume takes 40 000 characters. */
export const MAX_OPEN = 10;
export const MAX_AGAIN = 40;
export const MAX_CURSOR = 2000;

export type RunStatus = "ok" | "partial" | "failed";

/** Of one run. A target that is read twice in it counts once. */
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
  /** Read up to here before this place was begun; null: never. */
  since: string | null;
  /** When it was begun: read to its end, the target is read up to here. */
  at: string;
  window: Window;
  /** Its next page. */
  cursor: string | null;
  /** Pages read so far, in any run. */
  pages: number;
  /** The provider wanted a longer wait than a run has, and no page has been read since. The second time, it fails. */
  waited: boolean;
}

/** Where the next run goes on. */
export interface Resume {
  /** Every target that is not in open or again was read up to here; null: not yet. */
  read: string | null;
  /** When this round over all targets began, or the oldest place that was finished in it. */
  at: string;
  /** The last target asked in this round, in the order of ids. Those after it are still to be asked. */
  after: string | null;
  open: Place[];
  /**
   * Not finished, and to be read from its start in the next round: it failed, we have no access to it (lost), or
   * there was no room to keep it open.
   */
  again: { target: string; since: string | null; why: "failed" | "lost" | "room" }[];
  /** The first target's failure in this round, so that it is not forgotten when a later run finishes it. */
  failed: string | null;
}

/** The time up to which every target we have access to was read; null while one was never read. */
export function everyoneReadTo({ read, open, again }: Resume): string | null {
  const times = [read, ...open.map((p) => p.since), ...again.filter((p) => p.why !== "lost").map((p) => p.since)];
  return times.some((t) => t === null) ? null : (times as string[]).sort()[0];
}

export interface Finish {
  status: RunStatus;
  counts: Counts;
  error: string | null;
  resume: Resume | null;
  connectionStatus: LostStatus | null;
  /** False: not every target was read since the last time. Recorded, but not a good sync. */
  upToDate: boolean;
  /** Every target was read up to this time (everyoneReadTo), when it is later than before; else null. */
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
  ("token_missing,token_changed,lease_expired,time_limit,rate_limited,no_accounts,unusable_rows," +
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
  const time = (t: unknown): t is string => typeof t === "string" && !Number.isNaN(Date.parse(t));
  const maybe = (t: unknown): t is string | null => t === null || time(t);
  const day = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d);
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<Resume>;
  if (!maybe(v.read) || !time(v.at) || !isCursor(v.after) || !Array.isArray(v.open) || !Array.isArray(v.again)) return null;
  const open: Place[] = [];
  for (const p of v.open as (Partial<Place> | null)[]) {
    if (typeof p?.target !== "string" || !maybe(p.since) || !time(p.at) || !isCursor(p.cursor) || !Number.isInteger(p.pages)) return null;
    if (!day(p.window?.from) || !day(p.window.to)) return null;
    const window = { from: p.window.from, to: p.window.to };
    open.push({ target: p.target, since: p.since, at: p.at, window, cursor: p.cursor, pages: p.pages!, waited: p.waited === true });
  }
  const again: Resume["again"] = [];
  for (const p of v.again as (Partial<Resume["again"][number]> | null)[]) {
    if (typeof p?.target !== "string" || !maybe(p.since)) return null;
    again.push({ target: p.target, since: p.since, why: p.why === "lost" || p.why === "room" ? p.why : "failed" });
  }
  return { read: v.read, at: v.at, after: v.after, open, again, failed: typeof v.failed === "string" ? safeCode(v.failed) : null };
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

  const iso = () => new Date(now()).toISOString();
  const lastComplete = started.lastComplete?.toISOString() ?? null;
  const saved = parseResume(started.resume);
  const state: Resume = saved ?? { read: lastComplete, at: iso(), after: null, open: [], again: [], failed: null };
  /** Is there something for the next run? Until the targets are known: what was saved. */
  let more = saved !== null;

  const counts: Counts = { rows_in: 0, rows_upserted: 0, rows_failed: 0, targets_total: 0, targets_failed: 0 };
  let secret: Secret | null = null;
  const failedTargets = new Set<string>();
  let firstError: string | null = null;
  let targetsOk = 0;
  let pages = 0;
  /** A round over every target ended in this run with nothing left open. */
  let clean = false;
  /** Every target is still awaited, and nothing but its missing access was in the way (Target.awaited). */
  let onlyAwaited = false;

  const close = async (status: RunStatus, error: string | null, lost: LostStatus | null = null, nothingToRead = false) => {
    const code = status === "ok" ? null : safeCode(error ?? "unspecified_error", secret ?? undefined);
    // Up to when every target was read, whatever else this run did. Only a later time than before is news.
    const read = everyoneReadTo(state);
    const news = read !== null && (lastComplete === null || read > lastComplete);
    const held = await store.finish(runId, {
      status,
      counts,
      error: code,
      resume: more ? state : null,
      connectionStatus: lost,
      upToDate: nothingToRead || news,
      completeAt: news && !nothingToRead ? read : null,
      alertRules: connector.alertRules ?? [],
    });
    return held ? { state: status, error: code, more, ...counts } : { state: "lock_lost" as const };
  };
  /** Stopped before the end. Nothing read at all is not a sync: the data is as old as before. */
  const stop = (code: string, lost: LostStatus | null = null) =>
    close(pages > 0 ? "partial" : "failed", lost === null ? (firstError ?? code) : code, lost);
  /** Every target was asked. */
  const complete = () => {
    if (targetsOk === 0 && onlyAwaited) return close("partial", "no_accounts", null, true);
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

  /** One target's turn: true when it is read to its end, false when its share of the time is used. */
  const turn = async (ctx: Context, target: T, at: Place, until: number): Promise<boolean> => {
    let seen = new Set([at.cursor]);
    for (let first = true; ; first = false) {
      if (now() >= deadline) throw new Cut("time_limit");
      if (!first && now() >= until) return false;
      if (at.pages >= MAX_PAGES) throw new SyncError("target", "too_many_pages");
      let page;
      try {
        page = await patiently(() => connector.fetchPage(ctx, target, at.window, at.cursor), until);
      } catch (error) {
        // A saved page the provider no longer knows: once more from the target's start. Its pages still count,
        // but the way there is new, and may pass the refused page.
        if (!first || at.cursor === null || !(error instanceof SyncError) || error.kind !== "target") throw error;
        at.cursor = null;
        seen = new Set([null]);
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
      Object.assign(at, { cursor: next, pages: at.pages + 1, waited: false });
      if (next === null) {
        state.open = state.open.filter((p) => p !== at);
        // Begun before this round: the round is only as new as this target is.
        if (at.at < state.at) state.at = at.at;
        if (state.read !== null && at.at < state.read) state.read = at.at;
      }
      if (!(await store.progress(runId, counts, state))) throw new LockLost();
      if (next === null) return true;
      if (page.pauseMs) {
        if (now() + page.pauseMs >= until) throw new TooLong(true, "rate_limited");
        await sleep(page.pauseMs);
      }
    }
  };

  try {
    secret = await store.secret(runId);
    if (secret === null) return await close("failed", "token_missing");
    const ctx: Context = { secret, accountRef: started.accountRef, call: createCall(deps.fetch, connector.hosts, now) };
    const all = (await patiently(() => connector.listTargets(ctx), deadline)).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    if (all.length === 0) {
      // The connection works and there is nothing to read: said, not shown as a full success (G-10).
      more = false;
      return await close("partial", "no_accounts", null, true);
    }
    more = true;
    onlyAwaited = all.every((t) => t.awaited === true);
    counts.targets_total = all.length;
    const byId = new Map(all.map((t) => [t.id, t]));
    state.open = state.open.filter((p) => byId.has(p.target));
    state.again = state.again.filter((p) => byId.has(p.target));

    /** Not asked yet in this round. One that is open goes on where it is, and is not begun a second time. */
    let fresh: T[] = [];
    const listFresh = () => {
      const open = new Set(state.open.map((p) => p.target));
      fresh = all.filter((t) => (state.after === null || t.id > state.after) && !open.has(t.id));
    };
    const endRound = () => {
      const due = state.again.filter((p) => p.why !== "lost");
      clean = state.open.length === 0 && due.length === 0;
      // Too many to keep one by one (a bad day at the provider): everyone reaches back as far as the last of them.
      state.read = due.length > MAX_AGAIN ? everyoneReadTo(state) : state.at;
      if (due.length > MAX_AGAIN) state.again = [];
      else if (state.again.length > MAX_AGAIN) state.again = due;
    };
    /** What the last run left open. */
    const carried = new Set(state.open);
    /** Each run begins one round. What an earlier run left of its round comes first. */
    let mayBegin = saved !== null;
    const beginRound = () => {
      mayBegin = false;
      Object.assign(state, { at: iso(), after: null, failed: null });
      listFresh();
    };
    listFresh();
    if (saved !== null && fresh.length === 0) {
      endRound();
      beginRound();
    } else firstError = state.failed;

    const resting = new Set<Place>();
    const hadTurn = new Set<Place>();
    let restCode = "time_limit";
    let limitedInARow = 0;
    try {
      for (;;) {
        // While this run's own round has not begun, those left open have one turn each.
        const waiting = state.open.filter((p) => !resting.has(p) && !(mayBegin && hadTurn.has(p)));
        if (fresh.length === 0 && waiting.length === 0) {
          endRound();
          if (!mayBegin || now() >= deadline) break;
          beginRound();
          continue;
        }
        if (now() >= deadline) throw new Cut("time_limit");
        if (limitedInARow >= 2) throw new Cut("rate_limited");
        // Everyone is asked before those that need more than one turn, so that nobody waits behind them.
        // With openFirst, what the last run left has one turn before them.
        const first = connector.openFirst ? waiting.find((p) => carried.has(p) && !hadTurn.has(p)) : undefined;
        let at = first ?? waiting[0];
        if (first === undefined && fresh.length > 0) {
          const { id } = fresh.shift()!;
          state.after = id;
          const before = state.again.find((p) => p.target === id);
          const since = before ? before.since : state.read;
          // It needs more than one turn, and those that are open are unread for longer: it waits for a place.
          if (before?.why === "room" && state.open.length >= MAX_OPEN && !state.open.some((p) => (p.since ?? "") > (since ?? ""))) continue;
          const window = connector.window(new Date(now()), since === null ? null : new Date(since));
          at = { target: id, since, at: iso(), window, cursor: null, pages: 0, waited: false };
          state.again = state.again.filter((p) => p !== before);
          state.open.push(at);
        }
        const target = byId.get(at.target)!;
        const othersWait = mayBegin || fresh.length > 0 || waiting.some((p) => p !== at);
        /** From its start in the next round, reaching back to when it was last read. */
        const startAgain = (place: Place, why: Resume["again"][number]["why"]) => {
          state.open = state.open.filter((p) => p !== place);
          state.again.push({ target: place.target, since: place.since, why });
        };
        /** To the end of the line. No room: the one that was read last gives up its place, never the longest unread. */
        const keepOpen = () => {
          state.open = [...state.open.filter((p) => p !== at), at];
          if (state.open.length <= MAX_OPEN) return;
          startAgain(state.open.reduce((a, b) => ((b.since ?? "") >= (a.since ?? "") ? b : a)), "room");
        };
        const fail = async (code: string, status: LostStatus | null) => {
          startAgain(at, status !== null ? "lost" : "failed");
          if (status === null) onlyAwaited = false;
          failedTargets.add(target.id);
          counts.targets_failed = failedTargets.size;
          state.failed ??= code;
          firstError ??= code;
          // A connector that cannot even note the failure does not stop the others.
          await connector.targetDone?.(target, { ok: false, code, status }).catch(() => {});
        };
        let limited = false;
        try {
          if (await turn(ctx, target, at, othersWait ? now() + (deadline - now()) / 2 : deadline)) {
            await connector.targetDone?.(target, { ok: true, readTo: at.at });
            targetsOk += 1;
          } else {
            hadTurn.add(at);
            keepOpen();
          }
        } catch (error) {
          if (error instanceof LockLost || (error instanceof SyncError && error.kind === "auth")) throw error;
          if (error instanceof Cut) {
            keepOpen();
            throw error;
          }
          if (error instanceof TooLong) {
            limited = error.limited;
            if (at.waited) await fail(safeCode(error.message, secret), null);
            else {
              restCode = error.message;
              at.waited = true;
              resting.add(at);
              keepOpen();
            }
          } else if (error instanceof SyncError) await fail(safeCode(error.code, secret), error.status);
          // A fault in a connector is a failed target too: only its kind is known, its text is not repeated.
          else await fail("connector_error", null);
        }
        limitedInARow = limited ? limitedInARow + 1 : 0;
      }
    } catch (error) {
      // Everyone was read in this run already, with what an earlier run left: this was a second look.
      if (error instanceof Cut && clean && targetsOk > 0) return await complete();
      throw error;
    }
    if (state.open.length > 0 || (!clean && firstError === null)) return await stop(restCode);
    more = state.again.length > 0;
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
