// dispatch (P1-T12, docs/03 §6): sends the push, email and WhatsApp copies of notifications.
//
// pg_cron calls it every minute through pg_net with the shared secret (x-cron-secret = CRON_SECRET);
// every other caller gets 401. One run:
//   1. claim  public.dispatch_claim(n): the database decides what is due on which channel (kind
//             defaults, preferences, quiet hours, the email delay, grouping, snoozes, expiry) and
//             claims it: state 'sending', attempt + 1, a 5-minute lease. Skips and holds stay there.
//   2. send   each claimed item through its channel adapter (config.ts: live or mock).
//   3. report public.dispatch_report(results): sent items get *_sent_at; failures wait for a retry
//             (1, 4, 16 minutes) or, after the 4th try, fail with a sync_runs row.
// Repeats while there is more and the run is under its time budget (45 s, well inside the lease).
//
// Idempotency: the database never claims a channel whose *_sent_at is stamped, and a report applies
// only to the claim it answers, so running dispatch twice never sends twice (handler.test.ts, and
// supabase/tests/delivery/02_dispatch.test.sql against the real SQL). Email also carries an idempotency
// key, so even a run that dies between sending and reporting does not send the same email twice.
//
// Pure module: no Deno globals and no network; index.ts wires Supabase and the adapters.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import type { EmailProvider } from "../_shared/email.ts";
import type { SendResult } from "../_shared/http.ts";
import { deepLink, notificationEmail } from "../_shared/render.ts";
import type { PushOptions, PushSender, PushSubscription } from "../_shared/webpush.ts";
import type { WhatsAppSender } from "../_shared/whatsapp.ts";

export type Channel = "push" | "email" | "whatsapp";
export type Priority = "low" | "normal" | "high" | "critical";

/** One row of public.dispatch_claim(). */
export interface ClaimedItem {
  notification_id: string;
  channel: Channel;
  attempt: number;
  recipient_id: string;
  kind: string;
  priority: Priority;
  title: string;
  link: string;
  email: string | null;
  display_name: string | null;
  phone: string | null;
  subscriptions: PushSubscription[] | null;
}

/** One entry of the public.dispatch_report() argument. */
export interface SendReport {
  notification_id: string;
  channel: Channel;
  attempt: number;
  ok: boolean;
  retry: boolean;
  detail: string | null;
  gone?: string[];
  /** The email provider that answered (gmail, resend), for sync_runs.provider when it fails. */
  provider?: string;
}

export interface Deps {
  cronSecret: string | undefined;
  claim(limit: number): Promise<ClaimedItem[]>;
  report(results: SendReport[]): Promise<number>;
  push: PushSender;
  email: EmailProvider;
  whatsapp: WhatsAppSender;
  appUrl: string;
  /** One line, no addresses, tokens or titles. */
  log(line: string): void;
  /** Milliseconds, for the time budget. */
  now?: () => number;
  batchSize?: number;
  budgetMs?: number;
  concurrency?: number;
}

export interface Summary {
  claimed: number;
  sent: number;
  retry: number;
  failed: number;
  reported: number;
  rounds: number;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret);
  if (refused) return refused;
  try {
    const summary = await runDispatch(deps);
    deps.log(
      `[dispatch] rounds=${summary.rounds} claimed=${summary.claimed} sent=${summary.sent} retry=${summary.retry} failed=${summary.failed}`,
    );
    return json(200, { ok: true, ...summary });
  } catch {
    deps.log("[dispatch] run failed (database)");
    return json(500, { error: "dispatch_failed" });
  }
}

export async function runDispatch(deps: Deps): Promise<Summary> {
  const now = deps.now ?? (() => Date.now());
  const batch = deps.batchSize ?? 100;
  const budget = deps.budgetMs ?? 45_000;
  const started = now();
  const summary: Summary = { claimed: 0, sent: 0, retry: 0, failed: 0, reported: 0, rounds: 0 };
  while (now() - started < budget && summary.rounds < 20) {
    const items = await deps.claim(batch);
    summary.rounds += 1;
    if (items.length === 0) break;
    summary.claimed += items.length;
    const results = await mapLimited(items, deps.concurrency ?? 8, (item) => sendOne(item, deps));
    for (const r of results) {
      if (r.ok) summary.sent += 1;
      else if (r.retry) summary.retry += 1;
      else summary.failed += 1;
    }
    summary.reported += await deps.report(results);
    if (items.length < batch) break;
  }
  return summary;
}

export function pushOptions(item: ClaimedItem): PushOptions {
  return {
    topic: item.notification_id.replace(/-/g, "").slice(0, 32),
    urgency: item.priority === "critical" || item.priority === "high" ? "high" : item.priority === "low" ? "low" : "normal",
    ttlSeconds: 24 * 3600,
  };
}

export async function sendOne(item: ClaimedItem, deps: Deps): Promise<SendReport> {
  const base = { notification_id: item.notification_id, channel: item.channel, attempt: item.attempt };
  let result: SendResult & { gone?: string[] };
  try {
    if (item.channel === "push") {
      const subscriptions = item.subscriptions ?? [];
      result = subscriptions.length === 0
        ? { ok: false, retry: false, detail: "no_device" }
        : await deps.push.send(subscriptions, { title: item.title, url: safePath(item.link) }, pushOptions(item));
    } else if (item.channel === "email") {
      if (!item.email) {
        result = { ok: false, retry: false, detail: "no_address" };
      } else {
        const mail = notificationEmail({
          displayName: item.display_name,
          title: item.title,
          url: deepLink(deps.appUrl, item.link),
        });
        result = await deps.email.send({
          to: item.email,
          ...mail,
          idempotencyKey: `notification-${item.notification_id}-email`,
        });
      }
    } else if (item.channel === "whatsapp") {
      result = item.phone
        ? await deps.whatsapp.send({ to: item.phone, title: item.title, url: deepLink(deps.appUrl, item.link) })
        : { ok: false, retry: false, detail: "no_address" };
    } else {
      result = { ok: false, retry: false, detail: "unknown_channel" };
    }
  } catch {
    result = { ok: false, retry: true, detail: "adapter_error" };
  }
  const report: SendReport = { ...base, ok: result.ok, retry: result.ok ? false : result.retry, detail: result.detail };
  if (result.gone && result.gone.length > 0) report.gone = result.gone;
  if (item.channel === "email" && deps.email.name !== "mock") report.provider = deps.email.name;
  return report;
}

/** The deep link as a path (push payloads are opened by the service worker on the panel's origin). */
export function safePath(link: string | null | undefined): string {
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//") && !link.includes("\\")
    ? link
    : "/inbox";
}

async function mapLimited<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, async () => {
    while (next < items.length) {
      const i = next;
      next += 1;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}
