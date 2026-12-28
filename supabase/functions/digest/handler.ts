// digest (P1-T12, docs/03 §6 "Digest at 09:00"): one morning email listing what waits for the person:
// remarks assigned to them, their remarks to check, overdue tasks, alerts they own and reviews waiting.
// It is skipped when there is nothing.
//
// pg_cron calls it every 15 minutes through pg_net, signed with the shared secret (x-cron-signature); every other caller gets 401.
// public.digest_claim(n) decides who is due (their digest time, default 09:00 IST, on their working
// day, once a day), writes the day's digest notification (the in-app record, one per person per day)
// with its email claimed, and returns the sections. This function renders and sends the email and
// reports through public.dispatch_report(results, 'digest'): sent stamps email_sent_at; failures retry
// (1, 4, 16 minutes) on later runs, then fail with a sync_runs row. Running it twice never sends twice:
// a stamped digest is never claimed again, and the day's row exists only once.
// Email off (no live provider, config.ts): the run calls digest_claim with p_email_live false, which
// claims nothing; the digests due now are written in-app with email provider_off (none is sent later
// for that day) and a sync_runs row says so; the run logs a warning (security L-7). A report from any
// adapter that is not a live provider is recorded as provider_off (QA D1).
//
// Pure module: no Deno globals and no network; index.ts wires Supabase and the email adapter.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import type { EmailProvider } from "../_shared/email.ts";
import { type DigestSection, digestEmail } from "../_shared/render.ts";

/** One row of public.digest_claim(). */
export interface ClaimedDigest {
  notification_id: string;
  attempt: number;
  recipient_id: string;
  email: string | null;
  display_name: string | null;
  digest_date: string;
  title: string;
  sections: DigestSection[];
}

export interface DigestReport {
  notification_id: string;
  channel: "email";
  attempt: number;
  ok: boolean;
  retry: boolean;
  detail: string | null;
  /** The adapter that answered (brevo, gmail, resend; mock in tests): only a live provider's success is stamped. */
  provider?: string;
}

export interface Deps {
  cronSecret: string | undefined;
  /** emailLive false: the database claims nothing and records the due digests as provider_off. */
  claim(limit: number, emailLive: boolean): Promise<ClaimedDigest[]>;
  report(results: DigestReport[]): Promise<number>;
  /** null = email off. */
  email: EmailProvider | null;
  appUrl: string | null;
  log(line: string): void;
  now?: () => number;
  batchSize?: number;
  budgetMs?: number;
}

export interface Summary {
  claimed: number;
  sent: number;
  retry: number;
  failed: number;
  reported: number;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, "digest");
  if (refused) return refused;
  try {
    const summary = await runDigest(deps);
    deps.log(`[digest] claimed=${summary.claimed} sent=${summary.sent} retry=${summary.retry} failed=${summary.failed}`);
    return json(200, { ok: true, ...summary });
  } catch {
    deps.log("[digest] run failed (database)");
    return json(500, { error: "digest_failed" });
  }
}

export async function runDigest(deps: Deps): Promise<Summary> {
  const now = deps.now ?? (() => Date.now());
  const batch = deps.batchSize ?? 50;
  const budget = deps.budgetMs ?? 45_000;
  const started = now();
  const summary: Summary = { claimed: 0, sent: 0, retry: 0, failed: 0, reported: 0 };
  if (!deps.email || deps.appUrl === null) {
    deps.log("[digest] warning: no live email provider; due digests are recorded as provider_off, see sync_runs");
    await deps.claim(batch, false);
    return summary;
  }
  for (let round = 0; round < 20 && now() - started < budget; round += 1) {
    const digests = await deps.claim(batch, true);
    if (digests.length === 0) break;
    summary.claimed += digests.length;
    const results: DigestReport[] = [];
    for (const d of digests) {
      const r = await sendDigest(d, deps);
      if (r.ok) summary.sent += 1;
      else if (r.retry) summary.retry += 1;
      else summary.failed += 1;
      results.push(r);
    }
    summary.reported += await deps.report(results);
    if (digests.length < batch) break;
  }
  return summary;
}

export async function sendDigest(d: ClaimedDigest, deps: Deps): Promise<DigestReport> {
  const base = { notification_id: d.notification_id, channel: "email" as const, attempt: d.attempt };
  if (!deps.email || deps.appUrl === null) return { ...base, ok: false, retry: false, detail: "provider_off" };
  if (!d.email) return { ...base, ok: false, retry: false, detail: "no_address" };
  const sections = Array.isArray(d.sections) ? d.sections : [];
  if (sections.length === 0) return { ...base, ok: false, retry: false, detail: "nothing" };
  try {
    const mail = digestEmail({ displayName: d.display_name, title: d.title, appUrl: deps.appUrl, sections });
    const result = await deps.email.send({
      to: d.email,
      ...mail,
      idempotencyKey: `digest-${d.notification_id}-email`,
    });
    return { ...base, ok: result.ok, retry: result.ok ? false : result.retry, detail: result.detail, provider: deps.email.name };
  } catch {
    return { ...base, ok: false, retry: true, detail: "adapter_error" };
  }
}
