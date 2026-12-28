// daily-client-report (P3-T09, docs/02 F15): sends the client reports that wait, daily and monthly, by email and WhatsApp.
//
// The database decides everything about a report: which one is due, its numbers, who gets it (contacts marked for it;
// WhatsApp only with a recorded opt-in) and that each message goes out once (20261226201000).
// private.run_client_reports() calls this function every 5 minutes, only when a message waits, signed with the
// shared secret. One run:
//   1. claim   public.client_report_claim(channels, n): the messages, each to one run only. Those of a channel
//              without a live provider become provider_off: with LIVE_CALLS off nothing leaves, and the row says what
//              would have been sent.
//   2. send    email through the provider of config.ts; WhatsApp with the approved template daily_report.
//   3. report  public.client_report_result([one result]) after each message, so that a run that dies loses at most
//              the ones it was sending, and WhatsApp's delivery status finds its message.
// A timeout, a lost connection or a gateway's 502 or 504 means nobody knows whether the message went out. Resend can tell
// a repeat for 24 hours (its idempotency key), so there it is tried again. Brevo can for 30 minutes: brevo.ts has asked a
// second time already, and a later try could come after that. So with Brevo and Gmail it is "no_answer", for a person to
// decide.
//
// WhatsApp's token is in Vault (integ_whatsapp) and is read through the integration framework (P3-T01): a sync_runs
// row that holds the connection's lock. So each run that sends on WhatsApp is recorded, and a refused token shows on
// the Integrations page.
//
// Logs hold counts only: no brand, name, address, number or message id. Pure module: index.ts wires Supabase.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import type { EmailProvider } from "../_shared/email.ts";
import type { FetchLike } from "../_shared/http.ts";
import type { SyncStore } from "../_shared/runner.ts";
import { createCloudSender, type TemplateResult, type TemplateSender } from "../_shared/whatsapp.ts";
import { type ReportData, reportEmail, reportParams } from "./render.ts";

/** The one template this function sends (docs/08). TODO(Q-27). */
export const TEMPLATE = { name: "daily_report", language: "en" } as const;

/** Nobody knows whether the service took the message (_shared/http.ts). */
const UNKNOWN = new Set(["timeout", "network", "http_502", "http_504"]);

/** One row of public.client_report_claim(). */
export interface ClaimedReport {
  delivery_id: string;
  attempt: number;
  channel: "email" | "whatsapp";
  address: string;
  contact_name: string;
  kind: string;
  revision: number;
  data: ReportData;
  summary: string | null;
}

/** One entry of the public.client_report_result() argument. */
export interface ReportResult {
  delivery_id: string;
  attempt: number;
  ok: boolean;
  retry: boolean;
  detail: string | null;
  provider?: string;
  message_id?: string;
}

export interface LineCounts {
  sent: number;
  failed: number;
  error: string | null;
  tokenRefused: boolean;
}

/** WhatsApp for one run: opened when the first message needs it, closed at the end. */
export interface WhatsAppLine {
  ready(): Promise<boolean>;
  open(): Promise<TemplateSender | "busy" | "not_connected">;
  close(counts: LineCounts): Promise<void>;
}

export interface Deps {
  cronSecret: string | undefined;
  claim(channels: string[], limit: number): Promise<ClaimedReport[]>;
  report(results: ReportResult[]): Promise<number>;
  /** null: LIVE_CALLS is off, or the channel is not set up. */
  email: EmailProvider | null;
  whatsapp: WhatsAppLine | null;
  log(line: string): void;
  now?: () => number;
  budgetMs?: number;
  batchSize?: number;
  concurrency?: number;
}

export interface Summary {
  claimed: number;
  sent: number;
  retry: number;
  failed: number;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, "daily-client-report");
  if (refused) return refused;
  try {
    const s = await runReports(deps);
    deps.log(`[daily-client-report] claimed=${s.claimed} sent=${s.sent} retry=${s.retry} failed=${s.failed}`);
    return json(200, { ok: true, ...s });
  } catch {
    deps.log("[daily-client-report] run failed (database)");
    return json(500, { error: "daily_client_report_failed" });
  }
}

export async function runReports(deps: Deps): Promise<Summary> {
  const now = deps.now ?? (() => Date.now());
  const until = now() + (deps.budgetMs ?? 40_000);
  const batch = deps.batchSize ?? 20;
  const summary: Summary = { claimed: 0, sent: 0, retry: 0, failed: 0 };
  const channels: string[] = [];
  if (deps.email) channels.push("email");
  if (deps.whatsapp && (await deps.whatsapp.ready())) channels.push("whatsapp");
  if (channels.length === 0) deps.log("[daily-client-report] no live channel: due messages are recorded as not sent");
  const line = new Line(deps.whatsapp);
  try {
    // With no channel the claim still runs: it records what would have been sent.
    while (now() < until) {
      const items = await deps.claim(channels, batch);
      summary.claimed += items.length;
      await eachLimited(items, deps.concurrency ?? 4, async (item) => {
        const result = await sendOne(item, deps.email, line);
        if (result.ok) summary.sent += 1;
        else if (result.retry) summary.retry += 1;
        else summary.failed += 1;
        await deps.report([result]);
      });
      if (items.length < batch) break;
    }
  } finally {
    await line.end();
  }
  return summary;
}

/** WhatsApp messages of one run over one connection. */
class Line {
  #opened: ReturnType<WhatsAppLine["open"]> | null = null;
  readonly #counts: LineCounts = { sent: 0, failed: 0, error: null, tokenRefused: false };
  readonly whatsapp: WhatsAppLine | null;
  constructor(whatsapp: WhatsAppLine | null) {
    this.whatsapp = whatsapp;
  }

  async send(item: ClaimedReport): Promise<TemplateResult & { provider?: string }> {
    if (!this.whatsapp) return { ok: false, retry: false, detail: "not_live" };
    if (this.#counts.tokenRefused) return { ok: false, retry: false, detail: "graph.190" };
    this.#opened ??= this.whatsapp.open();
    const sender = await this.#opened;
    // Another run holds the connection: nothing was sent, so this one may wait.
    if (sender === "busy") return { ok: false, retry: true, detail: "busy" };
    if (sender === "not_connected") return { ok: false, retry: false, detail: "token_missing" };
    const result = await sender.send({
      to: item.address,
      template: TEMPLATE.name,
      language: TEMPLATE.language,
      params: reportParams({ data: item.data, contactName: item.contact_name }),
    });
    if (result.ok) this.#counts.sent += 1;
    else {
      this.#counts.failed += 1;
      this.#counts.error ??= result.detail;
      if (result.tokenRefused) this.#counts.tokenRefused = true;
    }
    return { ...result, provider: sender.name };
  }

  async end(): Promise<void> {
    const opened = await this.#opened?.catch(() => null);
    if (this.whatsapp && opened && typeof opened !== "string") await this.whatsapp.close(this.#counts);
  }
}

async function sendOne(item: ClaimedReport, email: EmailProvider | null, line: Line): Promise<ReportResult> {
  const base = { delivery_id: item.delivery_id, attempt: item.attempt };
  try {
    if (item.channel === "whatsapp") {
      const r = await line.send(item);
      return { ...base, ok: r.ok, retry: !r.ok && r.retry, detail: r.detail, provider: r.provider, message_id: r.messageId };
    }
    if (!email) return { ...base, ok: false, retry: false, detail: "not_live" };
    const mail = reportEmail({
      data: item.data,
      summary: item.summary,
      contactName: item.contact_name,
      corrected: item.revision > 1,
    });
    const r = await email.send({ to: item.address, ...mail, idempotencyKey: `client-report-${item.delivery_id}` });
    const unknown = !r.ok && UNKNOWN.has(r.detail ?? "") && email.name !== "resend";
    return {
      ...base,
      ok: r.ok,
      retry: !r.ok && r.retry && !unknown,
      detail: unknown ? "no_answer" : r.detail,
      provider: email.name,
    };
  } catch {
    return { ...base, ok: false, retry: false, detail: "internal_error" };
  }
}

async function eachLimited<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await fn(items[next++]);
  }));
}

/** The WhatsApp connection of the Integrations page: account id = the phone number id, token = Vault integ_whatsapp. */
export function whatsAppLine(
  store: Pick<SyncStore, "connections" | "start" | "secret" | "finish">,
  fetchFn: FetchLike,
): WhatsAppLine {
  let run: string | null = null;
  const connection = async () => (await store.connections("whatsapp")).find((c) => c.ready);
  const close = async (counts: LineCounts) => {
    if (run === null) return;
    const id = run;
    run = null;
    const nothing = counts.sent === 0 && counts.error !== null;
    await store.finish(id, {
      status: counts.error === null ? "ok" : nothing ? "failed" : "partial",
      counts: {
        rows_in: counts.sent + counts.failed,
        rows_upserted: counts.sent,
        rows_failed: counts.failed,
        targets_total: 1,
        targets_failed: nothing ? 1 : 0,
      },
      error: counts.error,
      resume: null,
      connectionStatus: counts.tokenRefused ? "token_expired" : null,
      upToDate: true,
      completeAt: null,
      alertRules: [],
    });
  };
  return {
    ready: async () => (await connection()) !== undefined,
    close,
    async open() {
      const found = await connection();
      if (!found) return "not_connected";
      const started = await store.start(found.id, "whatsapp.client_reports");
      if (started.state !== "started") return started.state;
      run = started.runId;
      const token = await store.secret(started.runId);
      const phoneNumberId = (started.accountRef ?? "").replace(/-/g, "");
      if (token === null || !/^\d{4,24}$/.test(phoneNumberId)) {
        await close({ sent: 0, failed: 0, error: "token_missing", tokenRefused: false });
        return "not_connected";
      }
      return createCloudSender({ phoneNumberId, token, fetch: fetchFn });
    },
  };
}
