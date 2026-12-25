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
}

export interface Page<Raw> {
  records: Raw[];
  /**
   * Where the next page starts, or null at the end. The provider's cursor value only, never its "next"
   * link: that link often carries the token, and the database refuses it.
   */
  next: string | null;
  /** Wait this long before the next page: the provider says the limit is near (Meta: usage over 75%). */
  pauseMs?: number;
}

export type ErrorKind =
  /** The token is refused: nothing else on this connection will work. The run stops. */
  | "auth"
  /** The provider asks us to slow down. Waited out if there is time, else the next run goes on from here. */
  | "rate_limit"
  /** A server error, a timeout, a dropped line. Tried again up to 3 times. */
  | "retry"
  /** This target cannot be read. The run goes on with the next one. */
  | "target";

/**
 * A failure, as a short code: small letters, digits and _, e.g. http_403 or graph.190. It goes into
 * sync_runs.error, so it never holds a provider's own text, an address, an id or a link.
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
/** One request: https, 15 s at most, no redirects. Answers JSON or throws a SyncError. */
export type Call = (url: string, init?: RequestInit, classify?: Classify) => Promise<Reply>;

export interface Context {
  secret: Secret;
  /** integration_connections.account_ref: the Business Manager id, the MCC id. */
  accountRef: string | null;
  call: Call;
}

export type TargetOutcome = { ok: true } | { ok: false; code: string; status: LostStatus | null };

export interface Connector<T extends Target = Target, Raw = unknown, Row = unknown> {
  provider: Provider;
  /** The job's name in private.sync_registry_<name>() and sync_runs, e.g. "meta.insights.hourly". */
  job: string;
  /** Alert rules that read this data: run as soon as the run ends (alert_rules.code). */
  alertRules?: string[];
  /** The days to read, for a run that starts now. */
  window(now: Date): Window;
  listTargets(ctx: Context): Promise<T[]>;
  /** One page. cursor null: the first. */
  fetchPage(ctx: Context, target: T, window: Window, cursor: string | null): Promise<Page<Raw>>;
  /** Pure. Null: nothing to keep. A throw counts the record as unusable and the run goes on. */
  map(raw: Raw, target: T): Row | null;
  /** On the natural key, at most 500 rows at a time: the same page twice must change nothing. */
  upsert(rows: Row[], target: T): Promise<number>;
  /** After each target: its own last_synced_at and connection_status, where it has them. */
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

export function createCall(fetchFn: FetchLike, now: () => number = () => Date.now(), timeoutMs: number = SEND_TIMEOUT_MS): Call {
  return async (url, init = {}, classify) => {
    if (!/^https:\/\//.test(url)) throw new SyncError("target", "not_https");
    let res: Response;
    let text: string;
    try {
      // A redirect would carry the Authorization header somewhere else.
      res = await fetchFn(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
      text = await res.text();
    } catch (error) {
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

/** The last n days up to today, in Asia/Kolkata (G-09). lastDays(now, 1) is today. */
export function lastDays(now: Date, n: number): Window {
  const day = (ms: number) => new Date(ms + 5.5 * 3_600_000).toISOString().slice(0, 10);
  return { from: day(now.getTime() - (n - 1) * 86_400_000), to: day(now.getTime()) };
}
