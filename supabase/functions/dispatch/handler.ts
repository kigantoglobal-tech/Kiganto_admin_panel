// dispatch (P1-T12, docs/03 §6): sends the push, email and WhatsApp copies of notifications.
//
// pg_cron calls it every minute through pg_net signed with the shared secret (x-cron-signature, HMAC with CRON_SECRET);
// every other caller gets 401. One run:
//   1. claim  public.dispatch_claim(channels, n): the database decides what is due on which channel
//             (kind defaults, preferences, quiet hours, the email delay, grouping, snoozes, expiry, send
//             caps) and claims it on the channels this run has a live adapter for: state 'sending',
//             attempt + 1, a 5-minute lease. Due sends on the other channels become provider_off there.
//   2. send   each claimed item through its channel adapter (config.ts; null = provider off).
//   3. report public.dispatch_report(results): sent items get *_sent_at only when a live provider sent
//             them (the report names it); failures wait for a retry (1, 4, 16 minutes) or, after the
//             4th try, fail with a sync_runs row.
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
import { deepLink, isPlainPath, notificationEmail } from "../_shared/render.ts";
import type { PushOptions, PushSender, PushSubscription } from "../_shared/webpush.ts";
import type { WhatsAppSender } from "../_shared/whatsapp.ts";
import { liveChannels } from "../_shared/config.ts";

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
  /** The adapter that answered (web_push, brevo, gmail, resend; mock in tests). The database stamps a send only
   * when this names a live provider of the channel, and uses it for sync_runs.provider on failure. */
  provider?: string;
}

export interface Deps {
  cronSecret: string | undefined;
  /** channels: the ones with an adapter; the database claims nothing on the others. */
  claim(limit: number, channels: Channel[]): Promise<ClaimedItem[]>;
  report(results: SendReport[]): Promise<number>;
  /** null = no live provider for that channel (provider off). */
  push: PushSender | null;
  email: EmailProvider | null;
  whatsapp: WhatsAppSender | null;
  /** The panel's https origin, for absolute links; null only when every channel is off. */
  appUrl: string | null;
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
  const refused = await refuseUnlessCron(req, deps.cronSecret, "dispatch");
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
  // With no adapter at all the claim still runs: it records what fell due as provider_off (critical items
  // first wait 30 minutes for a provider set late) and writes a sync_runs row per channel (security L-7).
  const channels = deps.appUrl === null ? [] : liveChannels(deps);
  warnProviderOff("dispatch", channels, deps.log);
  while (now() - started < budget && summary.rounds < 20) {
    const items = await deps.claim(batch, channels);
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

/** Push and email are expected live on staging and production; say so in the log when one is not.
 * WhatsApp is off by design until P3 (TODO(Q-27)); the database still records its due sends. */
export function warnProviderOff(job: string, live: Channel[], log: (line: string) => void): void {
  for (const ch of ["push", "email"] as const) {
    if (!live.includes(ch)) {
      log(`[${job}] warning: no live ${ch} provider; ${ch} sends that fall due are recorded as provider_off (critical items wait 30 minutes), see sync_runs`);
    }
  }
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
  let provider: string | undefined;
  try {
    if (item.channel === "push") {
      const subscriptions = item.subscriptions ?? [];
      provider = deps.push?.name;
      result = !deps.push
        ? { ok: false, retry: false, detail: "provider_off" }
        : subscriptions.length === 0
        ? { ok: false, retry: false, detail: "no_device" }
        : await deps.push.send(subscriptions, { title: item.title, url: safePath(item.link) }, pushOptions(item));
    } else if (item.channel === "email") {
      provider = deps.email?.name;
      if (!deps.email || deps.appUrl === null) {
        result = { ok: false, retry: false, detail: "provider_off" };
      } else if (!item.email) {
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
      provider = deps.whatsapp?.name;
      result = !deps.whatsapp || deps.appUrl === null
        ? { ok: false, retry: false, detail: "provider_off" }
        : item.phone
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
  if (provider) report.provider = provider;
  return report;
}

/** The deep link as a path (push payloads are opened by the service worker on the panel's origin).
 * Same rule as render.ts deepLink: a plain path, no control characters or backslashes (security L-4). */
export function safePath(link: string | null | undefined): string {
  return isPlainPath(link) ? link : "/inbox";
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
