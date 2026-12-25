// The sync runner (P3-T01, docs/08): runs one connector over each of its provider's connections.
//
//   start     public.sync_start takes the connection's lock and opens the sync_runs row. Another run on the
//             same connection: "busy", nothing happens.
//   read      targets in the order of their ids; each page is mapped, upserted, and then saved as progress
//             (public.sync_progress: counts, the place to go on from, a longer lease).
//   trouble   rate limit or server error: wait and try again while there is time. A target that fails is
//             counted and the run goes on. A refused token stops the run and marks the connection.
//   time      nothing new starts once the budget is spent: the run ends "partial" with its place saved and
//             the next run goes on from there, in the same window. That is how a long backfill finishes.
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

export type RunStatus = "ok" | "partial" | "failed";

export interface Counts {
  rows_in: number;
  rows_upserted: number;
  rows_failed: number;
  targets_total: number;
  targets_failed: number;
}

/** Where to go on: the window, the target, and the page in it. done: that target is finished. */
export interface Resume {
  window: Window;
  target: string;
  cursor: string | null;
  done: boolean;
}

export interface Finish {
  status: RunStatus;
  counts: Counts;
  error: string | null;
  resume: Resume | null;
  connectionStatus: LostStatus | null;
  alertRules: string[];
}

export type Started =
  | { state: "started"; runId: string; accountRef: string | null; resume: unknown }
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

const CODE = /^[a-z][a-z0-9_]{0,39}([.:][a-z0-9_]{1,39}){0,2}$/;

/** A code that may be stored; anything else becomes unspecified_error (the database checks again). */
export function safeCode(code: string, secret?: Secret): string {
  return code.length <= 80 && CODE.test(code) && !secret?.appearsIn(code) ? code : "unspecified_error";
}

/** A saved place we wrote ourselves, or null when it is anything else. */
export function parseResume(value: unknown): Resume | null {
  if (typeof value !== "object" || value === null) return null;
  const v = value as Partial<Resume>;
  const day = /^\d{4}-\d{2}-\d{2}$/;
  if (typeof v.target !== "string" || (v.cursor !== null && typeof v.cursor !== "string")) return null;
  if (typeof v.window !== "object" || v.window === null) return null;
  const { from, to } = v.window;
  if (typeof from !== "string" || typeof to !== "string" || !day.test(from) || !day.test(to)) return null;
  return { window: { from, to }, target: v.target, cursor: v.cursor ?? null, done: v.done === true };
}

/** The run is out of time, or the provider wants a longer wait than there is time for. */
class Cut extends Error {}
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
  let firstError: string | null = null;
  let targetsOk = 0;
  let pages = 0;
  let secret: Secret | null = null;

  const close = async (status: RunStatus, error: string | null, place: Resume | null, lost: LostStatus | null = null) => {
    const code = status === "ok" ? null : safeCode(error ?? "unspecified_error", secret ?? undefined);
    const held = await store.finish(runId, {
      status,
      counts,
      error: code,
      resume: place,
      connectionStatus: lost,
      alertRules: connector.alertRules ?? [],
    });
    return held ? { state: status, error: code, more: place !== null, ...counts } : { state: "lock_lost" as const };
  };

  /** Waits if the wait fits in the budget; if not, the run is cut here. */
  const wait = async (ms: number, code: string) => {
    if (now() + ms >= deadline) throw new Cut(code);
    await sleep(ms);
  };
  /** Tries again on a rate limit or a server error, while there is time. */
  const patiently = async <R>(attempt: () => Promise<R>): Promise<R> => {
    for (let i = 0; ; i += 1) {
      try {
        return await attempt();
      } catch (error) {
        if (!(error instanceof SyncError) || (error.kind !== "rate_limit" && error.kind !== "retry")) throw error;
        const pause = Math.max(error.retryAfterMs ?? 0, 1000 * 2 ** i);
        if (error.kind === "rate_limit") await wait(pause, "rate_limited");
        else if (i + 1 >= TRIES) throw error;
        else await wait(pause, error.code);
      }
    }
  };

  /** Reads one target to its end, from `cursor`. */
  const readTarget = async (ctx: Context, target: T, window: Window, from: string | null) => {
    let cursor = from;
    for (;;) {
      resume = { window, target: target.id, cursor, done: false };
      if (now() >= deadline) throw new Cut("time_limit");
      const page = await patiently(() => connector.fetchPage(ctx, target, window, cursor));
      const rows: Row[] = [];
      for (const raw of page.records) {
        try {
          const row = connector.map(raw, target);
          if (row !== null) rows.push(row);
        } catch {
          counts.rows_failed += 1;
        }
      }
      if (page.next !== null && (page.next === cursor || /:\/\/|access_token/i.test(page.next) || ctx.secret.appearsIn(page.next))) {
        throw new SyncError("target", page.next === cursor ? "page_repeats" : "unsafe_cursor");
      }
      let written = 0;
      for (let i = 0; i < rows.length; i += BATCH) {
        written += await patiently(() => connector.upsert(rows.slice(i, i + BATCH), target));
      }
      counts.rows_in += page.records.length;
      counts.rows_upserted += written;
      pages += 1;
      cursor = page.next;
      resume = { window, target: target.id, cursor, done: cursor === null };
      if (!(await store.progress(runId, counts, resume))) throw new LockLost();
      if (cursor === null) return;
      if (page.pauseMs) await wait(page.pauseMs, "rate_limited");
    }
  };

  try {
    secret = await store.secret(runId);
    if (secret === null) return await close("failed", "token_missing", resume);
    const ctx: Context = { secret, accountRef: started.accountRef, call: createCall(deps.fetch, now) };
    const all = (await patiently(() => connector.listTargets(ctx))).sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    // Go on from the saved place; when nothing is left of it, this is a fresh run.
    let place = resume;
    let todo = place === null ? all : all.filter((t) => t.id > place!.target || (t.id === place!.target && !place!.done));
    if (todo.length === 0) {
      place = null;
      todo = all;
      resume = null;
    }
    const window = place?.window ?? connector.window(new Date(now()));
    counts.targets_total = todo.length;

    for (const target of todo) {
      const saved = place !== null && place.target === target.id ? place.cursor : null;
      try {
        const before = pages;
        try {
          await readTarget(ctx, target, window, saved);
        } catch (error) {
          // A saved page the provider no longer knows: this target once more, from its start.
          if (saved === null || pages !== before || !(error instanceof SyncError) || error.kind !== "target") throw error;
          await readTarget(ctx, target, window, null);
        }
        await connector.targetDone?.(target, { ok: true });
        targetsOk += 1;
      } catch (error) {
        if (error instanceof Cut || error instanceof LockLost || (error instanceof SyncError && error.kind === "auth")) throw error;
        // A fault in a connector is a failed target too: only its kind is known, its text is not repeated.
        const code = safeCode(error instanceof SyncError ? error.code : "connector_error", secret);
        counts.targets_failed += 1;
        firstError ??= code;
        await connector.targetDone?.(target, { ok: false, code, status: error instanceof SyncError ? error.status : null });
      }
    }
    if (targetsOk === 0 && counts.targets_failed > 0) return await close("failed", firstError, null);
    if (firstError !== null) return await close("partial", firstError, null);
    if (counts.rows_failed > 0) return await close("partial", "unusable_rows", null);
    return await close("ok", null, null);
  } catch (error) {
    if (error instanceof LockLost) return { state: "lock_lost" };
    if (error instanceof Cut) {
      // Nothing read at all is not a sync: the data is as old as before.
      return await close(pages > 0 ? "partial" : "failed", error.message, resume);
    }
    if (error instanceof SyncError) {
      const lost = error.kind === "auth" ? error.status : null;
      return await close(pages > 0 ? "partial" : "failed", error.code, resume, lost);
    }
    return await close("failed", "internal_error", resume);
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
