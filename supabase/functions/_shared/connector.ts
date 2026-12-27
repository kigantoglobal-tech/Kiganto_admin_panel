// The connector contract (P3-T01, docs/08 "Connector contract"): what a sync has to say about its provider.
// Everything else (lock, sync_runs, tokens, paging, retries, rate limits, resuming, the time limit, the
// connection's health) is the runner's job (runner.ts).
//
// Pure module: no Deno globals; the fetch is passed in, so tests use fixtures and never the network (G-12).

import { type FetchLike, SEND_TIMEOUT_MS } from "./http.ts";
import type { Secret } from "./vault.ts";

/** The values of the database enum `provider` that a connector can serve. */
export type Provider =
  | "meta"
  | "google_ads"
  | "ga4"
  | "search_console"
  | "google_calendar"
  | "youtube"
  | "linkedin"
  | "kiganto_crm"
  | "finance_invoice"
  | "whatsapp";

/** What a failure can say about a connection or a target (enum connection_status). */
export type LostStatus = "token_expired" | "access_removed" | "payment_issue" | "disconnected";

/** The days a run reads, both included, YYYY-MM-DD in the account's own calendar. */
export interface Window {
  from: string;
  to: string;
}

/** One thing to read: an ad account, a page, a site. Its id is ours (the row's uuid) and gives the order. */
export interface Target {
  id: string;
  /**
   * It was never read, and we may not have been given access yet. A run in which every target is like that, and
   * is refused for want of access, says there is nothing to read; it is not a failed sync.
   */
  awaited?: boolean;
}

export interface Page<Raw> {
  records: Raw[];
  /**
   * Where the next page starts; null (or an empty text) at the end. The provider's cursor value only, never
   * its "next" link: that link often carries the token, and the runner and the database refuse it. A cursor
   * is the provider's text: put it into the query with URLSearchParams, never into the address itself.
   */
  next: string | null;
  /** Wait this long before the next page: the provider says the limit is near (Meta: usage over 75%). */
  pauseMs?: number;
}

export type ErrorKind =
  /** The token is refused: nothing else on this connection will work. The run stops. */
  | "auth"
  /**
   * The provider asks us to slow down. Waited out if there is time; else this target is left for the next run
   * and the others go on. Two targets in a row: the limit is the whole connection's, and the run stops there.
   */
  | "rate_limit"
  /** A server error, a timeout, a dropped line. Tried again up to 3 times, while there is time. */
  | "retry"
  /**
   * This target cannot be read. The run goes on with the next one. Give a status when we have no access to it
   * (removed, closed, unpaid): without one the sync keeps saying that not every account is read.
   */
  | "target";

/**
 * A failure, as a short code: small letters, digits and _, e.g. http_403 or graph.190. It goes into
 * sync_runs.error, so it never holds a provider's own text, an address, an id or a link. The codes that may be
 * stored are listed in runner.ts (safeCode) and in private.sync_error_code: add a new one to both.
 */
export class SyncError extends Error {
  readonly kind: ErrorKind;
  readonly code: string;
  readonly status: LostStatus | null;
  readonly retryAfterMs: number | null;

  constructor(kind: ErrorKind, code: string, more: { status?: LostStatus; retryAfterMs?: number } = {}) {
    super(code);
    this.name = "SyncError";
    this.kind = kind;
    this.code = code;
    this.status = more.status ?? (kind === "auth" ? "token_expired" : null);
    this.retryAfterMs = more.retryAfterMs ?? null;
  }
}

export interface Reply {
  body: unknown;
  headers: Headers;
}
/** Turns a provider's refusal into a SyncError, or null to use the HTTP status alone. */
export type Classify = (status: number, body: unknown, headers: Headers) => SyncError | null;
/**
 * One request, to the connector's own hosts only: https, 15 s and MAX_ANSWER_BYTES at most, no redirects.
 * Answers JSON or throws a SyncError.
 */
export type Call = (url: string, init?: RequestInit, classify?: Classify) => Promise<Reply>;

export interface Context {
  secret: Secret;
  /** integration_connections.account_ref: the Business Manager id, the MCC id. */
  accountRef: string | null;
  call: Call;
}

/** readTo: when its reading began; every change before that is in. */
export type TargetOutcome = { ok: true; readTo: string } | { ok: false; code: string; status: LostStatus | null };

export interface Connector<T extends Target = Target, Raw = unknown, Row = unknown> {
  provider: Provider;
  /** The job's name in private.sync_registry_<name>() and sync_runs, e.g. "meta.insights.hourly". */
  job: string;
  /**
   * Every host this connector calls, in small letters ("graph.facebook.com"; no wildcards), the token endpoint
   * included. The token goes nowhere else: any other address is refused before the request.
   */
  hosts: readonly string[];
  /**
   * True: a run first goes on with what the last one left open, one turn each, and only then asks those who were
   * not asked yet. For a connector whose accounts together need more than one run: otherwise every run opens more
   * of them than it ends, and the time up to which everyone was read falls behind. A slow account still takes at
   * most half of the time. Without it: those who were not asked yet come first.
   */
  openFirst?: boolean;
  /** Alert rules that read this data: run as soon as the run ends (alert_rules.code). */
  alertRules?: string[];
  /**
   * The days to read of a target that is begun now. lastRead: it was read up to then (null: never). Start there
   * or earlier, or an outage leaves days that are never read: lastDays(now, 7, lastRead).
   */
  window(now: Date, lastRead: Date | null): Window;
  listTargets(ctx: Context): Promise<T[]>;
  /** One page. cursor null: the first. */
  fetchPage(ctx: Context, target: T, window: Window, cursor: string | null): Promise<Page<Raw>>;
  /** Pure. Null: nothing to keep. A throw counts the record as unusable and the run goes on. */
  map(raw: Raw, target: T): Row | null;
  /** On the natural key, at most 500 rows at a time: the same page twice must change nothing. */
  upsert(rows: Row[], target: T): Promise<number>;
  /**
   * After each target: its own last_synced_at and connection_status, where it has them. last_synced_at is
   * outcome.readTo, not now(): a long target may have been begun hours ago. Not told when the whole
   * connection's token is refused.
   */
  targetDone?(target: T, outcome: TargetOutcome): Promise<void>;
}

/** Seconds or a date, as ms from now; undefined when there is none. */
export function retryAfter(headers: Headers, nowMs: number): number | undefined {
  const raw = headers.get("retry-after");
  if (raw === null) return undefined;
  if (/^\d{1,6}$/.test(raw.trim())) return Number(raw) * 1000;
  const at = Date.parse(raw);
  return Number.isNaN(at) ? undefined : Math.max(0, at - nowMs);
}

function byStatus(status: number, headers: Headers, nowMs: number): SyncError {
  const code = `http_${status}`;
  if (status === 401) return new SyncError("auth", code);
  if (status === 403) return new SyncError("target", code, { status: "access_removed" });
  if (status === 429) return new SyncError("rate_limit", code, { retryAfterMs: retryAfter(headers, nowMs) });
  if (status === 408 || status === 425 || status >= 500) return new SyncError("retry", code);
  return new SyncError("target", code);
}

/** Larger answers are refused while they are read: ask the provider for smaller pages. */
export const MAX_ANSWER_BYTES = 5_000_000;

/** The address as fetch will read it, if it may be called: the parsed URL is judged and used, not the text. */
function allowed(url: string, hosts: readonly string[]): string {
  let at: URL;
  try {
    at = new URL(url);
  } catch {
    throw new SyncError("target", "host_not_allowed");
  }
  if (at.protocol !== "https:") throw new SyncError("target", "not_https");
  // port is empty for 443. "graph.facebook.com@evil.test" and "//evil.test" are the host evil.test here.
  if (at.username !== "" || at.password !== "" || at.port !== "" || !hosts.includes(at.hostname)) {
    throw new SyncError("target", "host_not_allowed");
  }
  return at.href;
}

/** The body as text; stops reading, and refuses it, past MAX_ANSWER_BYTES. */
async function limitedText(res: Response): Promise<string> {
  const tooLarge = () => new SyncError("target", "too_large");
  if (Number(res.headers.get("content-length") ?? 0) > MAX_ANSWER_BYTES) {
    await res.body?.cancel().catch(() => {});
    throw tooLarge();
  }
  if (res.body === null) return "";
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    if (size > MAX_ANSWER_BYTES) {
      await reader.cancel().catch(() => {});
      throw tooLarge();
    }
    text += decoder.decode(value, { stream: true });
  }
}

export function createCall(
  fetchFn: FetchLike,
  hosts: readonly string[],
  now: () => number = () => Date.now(),
  timeoutMs: number = SEND_TIMEOUT_MS,
): Call {
  return async (url, init = {}, classify) => {
    const address = allowed(url, hosts);
    let res: Response;
    let text: string;
    try {
      // A redirect would carry the Authorization header somewhere else.
      res = await fetchFn(address, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      text = await limitedText(res);
    } catch (error) {
      if (error instanceof SyncError) throw error;
      // The message can hold the address; only the kind of failure goes on.
      const name = error instanceof Error ? error.name : "";
      throw new SyncError("retry", name === "TimeoutError" || name === "AbortError" ? "timeout" : "network");
    }
    let body: unknown = null;
    let parsed = true;
    try {
      body = text === "" ? null : JSON.parse(text);
    } catch {
      parsed = false;
    }
    if (!res.ok) throw classify?.(res.status, body, res.headers) ?? byStatus(res.status, res.headers, now());
    if (!parsed) throw new SyncError("retry", "bad_json");
    return { body, headers: res.headers };
  };
}

/**
 * The last n days up to today, in Asia/Kolkata (G-09). lastDays(now, 1) is today. It starts on the day of
 * lastRead when that is earlier, so no day is left out after an outage; at most maxDays in all.
 */
export function lastDays(now: Date, n: number, lastRead: Date | null = null, maxDays = 90): Window {
  const DAY = 86_400_000;
  const day = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
  const start = now.getTime() - (n - 1) * DAY;
  const limit = now.getTime() - (Math.max(n, maxDays) - 1) * DAY;
  const from = Math.max(Math.min(start, lastRead?.getTime() ?? start), limit);
  return { from: day(from), to: day(now.getTime()) };
}
