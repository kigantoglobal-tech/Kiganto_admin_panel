// The sync runner (P3-T01, docs/08): runs one connector over each of its provider's connections.
//
//   start     public.sync_start takes the connection's lock and opens the sync_runs row. Another run on the
//             same connection: "busy", nothing happens.
//   read      targets in the order of their ids; each page is mapped, upserted, and then saved as progress
//             (public.sync_progress: counts, the place to go on from, a longer lease).
//   trouble   rate limit or server error: wait and try again while there is time. A target that fails is
//             counted and the run goes on; the error is kept until the run that gets to the end. A target whose
//             rate limit outlasts the run is set aside for the next one. A refused token stops the run and
//             marks the connection.
//   fairness  a target that has used half of what was left of the run, while others wait, is set aside and goes on
//             after them. Pages that repeat, more than MAX_PAGES of them, or an answer that is too large fail
//             that target alone.
//   time      nothing new starts once the budget is spent: the run ends "partial" with its place saved and
//             the next run goes on from there, in the same window. That is how a long backfill finishes.
//             When that window is older than today's, the run then reads today's as well. Until it has, it
//             says so (upToDate false) and does not count as a fresh sync.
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
/** Targets that can wait their turn in a saved place, and the length of one cursor (check_resume: 30 000). */
export const MAX_LATER = 10;
export const MAX_CURSOR = 2000;

export type RunStatus = "ok" | "partial" | "failed";

export interface Counts {
  rows_in: number;
  rows_upserted: number;
  rows_failed: number;
  targets_total: number;
  targets_failed: number;
}

/** A target set aside, and its next page. limited: because of a rate limit. */
export interface Later {
  target: string;
  cursor: string | null;
  pages: number;
  limited: boolean;
}

/**
 * Where to go on: the window, the target, and the page in it. done: that target is finished or set aside.
 * pages: read of that target so far. later: the targets set aside. failed: the first error in this window.
 */
export interface Resume extends Omit<Later, "limited"> {
  window: Window;
  done: boolean;
  later: Later[];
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

/** The runner's own codes, an HTTP status, or a provider's error number: never an id or a name. */
const CODES = new Set([
  "token_missing", "token_changed", "lease_expired", "time_limit", "rate_limited", "catching_up", "no_accounts",
  "unusable_rows", "page_repeats", "too_many_pages", "unsafe_cursor", "too_large", "bad_json", "timeout", "network",
  "not_https", "host_not_allowed", "connector_error", "internal_error",
]);
const NUMBERED = /^(http_[1-5]\d{2}|(graph|google|youtube|linkedin)\.\d{1,6})$/;

/** A code that may be stored; anything else becomes unspecified_error (private.sync_error_code checks again). */
export function safeCode(code: string, secret?: Secret): string {
  return (CODES.has(code) || NUMBERED.test(code)) && !secret?.appearsIn(code) ? code : "unspecified_error";
}

/** A saved place we wrote ourselves, or null when it is anything else. */
export function parseResume(value: unknown): Resume | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<Resume>;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const isCursor = (c: unknown): c is string | null => c === null || typeof c === "string";
  const count = (n: unknown) => (typeof n === "number" && Number.isInteger(n) && n > 0 ? n : 0);
  if (typeof v.target !== "string" || !isCursor(v.cursor)) return null;
  if (typeof v.window !== "object" || v.window === null) return null;
  const { from, to } = v.window;
  if (typeof from !== "string" || typeof to !== "string" || !day.test(from) || !day.test(to)) return null;
  const later = (Array.isArray(v.later) ? (v.later as Partial<Later>[]) : [])
    .filter((l) => typeof l?.target === "string" && isCursor(l.cursor))
    .map((l) => ({ target: l.target!, cursor: l.cursor!, pages: count(l.pages), limited: l.limited === true }));
  return {
    window: { from, to },
    target: v.target,
    cursor: v.cursor,
    done: v.done === true,
    pages: count(v.pages),
    later,
    failed: typeof v.failed === "string" ? safeCode(v.failed) : null,
  };
}

/** A next page nobody should ask for or keep: a link, the token, or a text far too long for a cursor. */
const unsafeCursor = (cursor: string, secret: Secret) =>
  cursor.length > MAX_CURSOR || /:\/\/|^\s*[\\/]{2}|access_token|refresh_token|client_secret|bearer /i.test(cursor) || secret.appearsIn(cursor);

/** The run is out of time. */
class Cut extends Error {}
/** The provider wants a longer wait than there is time for. */
class Limited extends Error {}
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
  let firstError = resume?.failed ?? null;
  let targetsOk = 0;
  let pages = 0;
  /** Of the window being read now: is it today's, and what was read of it. */
  let current = false;
  let pagesBefore = 0;
  let okBefore = 0;
  let secret: Secret | null = null;

  const close = async (
    status: RunStatus,
    error: string | null,
    more: { resume?: Resume | null; lost?: LostStatus | null; upToDate?: boolean } = {},
  ) => {
    const code = status === "ok" ? null : safeCode(error ?? "unspecified_error", secret ?? undefined);
    const place = more.resume ?? null;
    const held = await store.finish(runId, {
      status,
      counts,
      error: code,
      resume: place,
      connectionStatus: more.lost ?? null,
      upToDate: more.upToDate ?? true,
      alertRules: connector.alertRules ?? [],
    });
    return held ? { state: status, error: code, more: place !== null, ...counts } : { state: "lock_lost" as const };
  };
  /** Stopped before the end. Nothing read at all is not a sync: the data is as old as before. */
  const stop = (code: string, lost: LostStatus | null = null) => {
    const upToDate = current && pages > pagesBefore;
    const why = lost === null ? (firstError ?? (code === "time_limit" && !upToDate && pages > 0 ? "catching_up" : code)) : code;
    return close(pages > 0 ? "partial" : "failed", why, { resume, lost, upToDate });
  };

  /** Tries again on a rate limit or a server error, while there is time. */
  const patiently = async <R>(attempt: () => Promise<R>): Promise<R> => {
    for (let i = 0; ; i += 1) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof SyncError) || (error.kind !== "rate_limit" && error.kind !== "retry")) throw error;
        if (error.kind === "retry" && i + 1 >= TRIES) throw error;
        const pause = Math.max(error.retryAfterMs ?? 0, 1000 * 2 ** i);
        if (now() + pause >= deadline) throw error.kind === "rate_limit" ? new Limited() : new Cut(error.code);
        await sleep(pause);
      }
    }
  };

  /**
   * Reads one target from `from`. Null: to its end. Else its next page, for later: its share of the run is used
   * while others wait, or its rate limit outlasts the run. keep: what the saved place is at this page.
   */
  const readTarget = async (
    ctx: Context,
    target: T,
    window: Window,
    from: Pick<Later, "cursor" | "pages">,
    keep: (cursor: string | null, read: number, done: boolean) => Resume,
    othersWait: () => boolean,
  ): Promise<Later | null> => {
    let { cursor, pages: read } = from;
    const seen = new Set([cursor]);
    const share = now() + (deadline - now()) / 2;
    const aside = (limited: boolean): Later => ({ target: target.id, cursor, pages: read, limited });
    for (let first = true; ; first = false) {
      resume = keep(cursor, read, false);
      if (now() >= deadline) throw new Cut("time_limit");
      if (!first && now() >= share && othersWait()) return aside(false);
      if (read >= MAX_PAGES) throw new SyncError("target", "too_many_pages");
      let page;
      try {
        page = await patiently(() => connector.fetchPage(ctx, target, window, cursor));
      } catch (error) {
        if (error instanceof Limited) return aside(true);
        throw error;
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
        written += await patiently(() => connector.upsert(rows.slice(i, i + BATCH), target));
      }
      counts.rows_in += page.records.length;
      counts.rows_upserted += written;
      pages += 1;
      read += 1;
      cursor = next;
      resume = keep(cursor, read, cursor === null);
      if (!(await store.progress(runId, counts, resume))) throw new LockLost();
      if (cursor === null) return null;
      if (page.pauseMs) {
        if (now() + page.pauseMs >= deadline) return aside(true);
        await sleep(page.pauseMs);
      }
    }
  };

  /** Reads one window: from `place`, or all of it. Returns when nothing of it is left; else throws. */
  const readWindow = async (ctx: Context, all: T[], window: Window, place: Resume | null) => {
    const byId = new Map(all.map((t) => [t.id, t]));
    const todo = place === null ? all : all.filter((t) => t.id > place.target || (t.id === place.target && !place.done));
    let waiting = (place?.later ?? []).filter((l) => byId.has(l.target));
    /** Rate limited in this run: not asked again before the next one. */
    const limited: Later[] = [];
    let inARow = 0;
    counts.targets_total += todo.length + waiting.length;
    pagesBefore = pages;
    okBefore = targetsOk;

    const read = async (
      item: Later,
      keep: (cursor: string | null, read: number, done: boolean) => Resume,
      othersWait: () => boolean,
    ) => {
      const target = byId.get(item.target)!;
      const fail = async (code: string, status: LostStatus | null) => {
        counts.targets_failed += 1;
        firstError ??= code;
        await connector.targetDone?.(target, { ok: false, code, status });
      };
      try {
        const before = pages;
        const roomToWait = () => waiting.length + limited.length < MAX_LATER && othersWait();
        let rest: Later | null;
        try {
          rest = await readTarget(ctx, target, window, item, keep, roomToWait);
        } catch (error) {
          // A saved page the provider no longer knows: this target once more, from its start.
          if (item.cursor === null || pages !== before || !(error instanceof SyncError) || error.kind !== "target") throw error;
          rest = await readTarget(ctx, target, window, { cursor: null, pages: 0 }, keep, roomToWait);
        }
        inARow = rest?.limited ? inARow + 1 : 0;
        if (rest === null) {
          await connector.targetDone?.(target, { ok: true });
          targetsOk += 1;
        } else if (!rest.limited) waiting.push(rest);
        // Set aside once already for this window: it has had its second chance.
        else if (item.limited || waiting.length + limited.length >= MAX_LATER) await fail("rate_limited", null);
        else limited.push(rest);
      } catch (error) {
        if (error instanceof Cut || error instanceof LockLost || (error instanceof SyncError && error.kind === "auth")) throw error;
        // A fault in a connector is a failed target too: only its kind is known, its text is not repeated.
        inARow = 0;
        await fail(safeCode(error instanceof SyncError ? error.code : "connector_error", ctx.secret), error instanceof SyncError ? error.status : null);
      }
      resume = keep(null, 0, true);
      if (inARow >= 2) throw new Cut("rate_limited");
    };

    for (const [i, target] of todo.entries()) {
      const saved = place !== null && place.target === target.id ? place : { cursor: null, pages: 0 };
      await read(
        { target: target.id, cursor: saved.cursor, pages: saved.pages, limited: false },
        (cursor, n, done) => ({ window, target: target.id, cursor, done, pages: n, later: [...waiting, ...limited], failed: firstError }),
        () => i + 1 < todo.length || waiting.length > 0,
      );
    }
    const last = todo.at(-1)?.id ?? place!.target;
    while (waiting.length > 0) {
      const [item, ...others] = waiting;
      waiting = others;
      await read(
        item,
        (cursor, n, done) => ({
          window,
          target: last,
          cursor: null,
          done: true,
          pages: 0,
          later: [...(done ? [] : [{ ...item, cursor, pages: n }]), ...waiting, ...limited],
          failed: firstError,
        }),
        () => waiting.length > 0,
      );
    }
    if (limited.length > 0) throw new Cut("rate_limited");
    resume = null;
  };

  try {
    secret = await store.secret(runId);
    if (secret === null) return await close("failed", "token_missing", { resume });
    const ctx: Context = { secret, accountRef: started.accountRef, call: createCall(deps.fetch, connector.hosts, now) };
    const all = (await patiently(() => connector.listTargets(ctx))).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    // It works, and there is nothing to read: said, not shown as a full success (G-10).
    if (all.length === 0) return await close("partial", "no_accounts");

    const today = connector.window(new Date(now()), started.lastComplete);
    const place = resume;
    const mainLeft = place !== null && all.some((t) => t.id > place.target || (t.id === place.target && !place.done));
    const left = mainLeft || (place !== null && place.later.some((l) => all.some((t) => t.id === l.target)));
    if (place !== null && left) {
      current = place.window.to >= today.to;
      await readWindow(ctx, all, place.window, place);
    }
    // Today's window: nothing was left of the saved place, it was of older days, or only stragglers were left.
    if (!left || !current || !mainLeft) {
      current = true;
      await readWindow(ctx, all, today, null);
    }
    if (targetsOk === 0) return await close("failed", firstError);
    const upToDate = targetsOk > okBefore;
    if (firstError !== null) return await close("partial", firstError, { upToDate });
    if (counts.rows_failed > 0) return await close("partial", "unusable_rows", { upToDate });
    return await close("ok", null, { upToDate });
  } catch (error) {
    if (error instanceof LockLost) return { state: "lock_lost" };
    if (error instanceof Limited) return await stop("rate_limited");
    if (error instanceof Cut) return await stop(error.message);
    if (error instanceof SyncError) return await stop(error.code, error.kind === "auth" ? error.status : null);
    return await close("failed", "internal_error", { resume });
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
