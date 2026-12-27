// sync-calendar (P2-T08, docs/02 F16, docs/08): keeps meetings and Google Calendar the same.
//
// pg_cron calls it every 15 minutes, and a saved meeting asks for a run at once, both through pg_net with
// the signed header (x-cron-signature); every other caller gets 401. One run:
//   1. work    public.calendar_work(live): what to send, what to read. With no credentials (calendar
//              null) the database hands out nothing and marks Google Calendar as not connected.
//   2. push    meetings that changed: the event is made, changed or cancelled on the organiser's calendar.
//              Google's answer carries the Meet link; none is ever made up here.
//   3. pull    answers, times and cancellations made in Google; a missing Meet link is asked for again.
//   4. busy    each person's busy times for the next 14 days: times only, never a title.
//   5. finish  public.calendar_finish(): one line about the run, and whether Google is connected.
// Every push, pull and person is reported on its own as soon as Google has answered
// (public.calendar_report), applied only to the version of the meeting it was made from. So a run that is
// cut short, or one item that cannot be stored, loses nothing else, and no event is sent again for it.
// Pushes go first, and nothing new starts once the time budget is spent; the next run takes the rest.
//
// Pure module: no Deno globals and no network; index.ts wires Supabase and Google.

import { json, refuseUnlessCron } from "../_shared/auth.ts";
import type { CalendarClient, EventInput } from "../_shared/gcal.ts";

export const BUSY_DAYS = 14;

export interface PushItem extends EventInput {
  version: string;
  organizer_email: string;
  cancelled: boolean;
}
export interface PullItem {
  meeting_id: string;
  version: string;
  organizer_email: string;
  event_id: string;
  has_link: boolean;
}
export interface Work {
  push: PushItem[];
  pull: PullItem[];
  people: { person_id: string; email: string }[];
}
export type Result = Record<string, unknown> & { op: "push" | "pull" | "busy" };
export type RunStatus = "ok" | "partial" | "failed";

export interface Report {
  done: number;
  failed: number;
  error: string | null;
}
export interface Finish {
  status: RunStatus;
  error: string | null;
  /** The calendars were read too, not only the changed meetings sent. */
  full: boolean;
  items: number;
  done: number;
}

export interface Deps {
  cronSecret: string | undefined;
  /** null: no credentials, or LIVE_CALLS is not 1. Then nothing is sent and nothing is pretended. */
  calendar: CalendarClient | null;
  work(live: boolean): Promise<Work>;
  report(results: Result[]): Promise<Report>;
  finish(run: Finish): Promise<void>;
  /** One line of counts and codes: no titles, addresses or tokens. */
  log(line: string): void;
  now?: () => number;
  budgetMs?: number;
  concurrency?: number;
}

export interface Summary {
  ok: boolean;
  live: boolean;
  pushed: number;
  pulled: number;
  people: number;
  failed: number;
  skipped: number;
}

export async function runSync(deps: Deps): Promise<Summary> {
  const now = deps.now ?? (() => Date.now());
  const started = now();
  const budget = deps.budgetMs ?? 90_000;
  const work = await deps.work(deps.calendar !== null);
  const calendar = deps.calendar;
  const sum: Summary = { ok: true, live: calendar !== null, pushed: 0, pulled: 0, people: 0, failed: 0, skipped: 0 };
  if (calendar === null) {
    deps.log("[sync-calendar] Google Calendar is not connected: nothing sent or read");
    return sum;
  }

  const errors: string[] = [];
  let items = 0;
  let done = 0;
  const fail = (detail: string) => {
    sum.failed += 1;
    errors.push(detail);
  };
  /** Stores one result now. True when the database took it. */
  async function report(result: Result): Promise<boolean> {
    items += 1;
    try {
      const res = await deps.report([result]);
      done += res.done;
      if (res.failed === 0) return true;
      fail(res.error ?? "report_failed");
    } catch {
      fail("report_failed");
    }
    return false;
  }

  async function each<T>(items: T[], run: (item: T) => Promise<void>): Promise<void> {
    let next = 0;
    const lane = async () => {
      while (next < items.length) {
        const item = items[next];
        next += 1;
        if (now() - started >= budget) sum.skipped += 1;
        else await run(item);
      }
    };
    await Promise.all(Array.from({ length: Math.max(1, deps.concurrency ?? 5) }, lane));
  }

  await each(work.push, async (item) => {
    const base = { op: "push" as const, meeting_id: item.meeting_id, version: item.version };
    if (item.cancelled) {
      if (item.event_id === null) return;
      const res = await calendar.cancel(item.organizer_email, item.event_id);
      if (!res.ok) fail(res.detail);
      if (await report(res.ok ? { ...base, ok: true, event_id: item.event_id } : { ...base, ...res }) && res.ok) sum.pushed += 1;
      return;
    }
    const res = await calendar.save(item.organizer_email, item);
    if (!res.ok) {
      fail(res.detail);
      await report({ ...base, ...res });
      return;
    }
    // What the panel had when this was sent: an answer given here in the meantime is not replaced.
    const was = new Map(item.attendees.map((a) => [a.email.toLowerCase(), a.response ?? "needs_action"]));
    const stored = await report({
      ...base,
      ok: true,
      event_id: res.event_id,
      meet_url: res.meet_url,
      updated: res.updated,
      responses: res.responses.map((r) => ({ ...r, was: was.get(r.email.toLowerCase()) ?? null })),
    });
    if (stored) sum.pushed += 1;
  });

  await each(work.pull, async (item) => {
    const base = { op: "pull" as const, meeting_id: item.meeting_id, version: item.version };
    const res = await calendar.read(item.organizer_email, item.event_id);
    if (!res.ok) {
      fail(res.detail);
      // Not there any more: the meeting says so and is not read again every run.
      if (!res.retry) await report({ ...base, ...res });
      return;
    }
    let link = res.meet_url;
    if (link === null && !item.has_link && !res.cancelled) {
      const asked = await calendar.askLink(item.organizer_email, item.event_id);
      if (asked.ok) link = asked.meet_url;
      else fail(asked.detail);
    }
    const stored = await report({
      ...base,
      ok: true,
      updated: res.updated,
      cancelled: res.cancelled,
      starts_at: res.starts_at,
      ends_at: res.ends_at,
      meet_url: link,
      responses: res.responses,
    });
    if (stored) sum.pulled += 1;
  });

  const from = new Date(started).toISOString();
  const to = new Date(started + BUSY_DAYS * 86_400_000).toISOString();
  await each(work.people, async (person) => {
    const res = await calendar.busy(person.email, from, to);
    if (!res.ok) return fail(res.detail);
    if (await report({ op: "busy", person_id: person.person_id, from, to, complete: res.complete, blocks: res.blocks })) sum.people += 1;
  });

  const good = sum.pushed + sum.pulled + sum.people;
  if (good + sum.failed > 0) {
    // "failed" says the connection itself is down: nothing worked in a full run, or Google refused every
    // sign-in. One meeting Google will not take, in a run that only sent that meeting, is "partial".
    const full = work.people.length > 0;
    const down = good === 0 && (full || errors.every((e) => e.startsWith("token_")));
    const status: RunStatus = sum.failed === 0 ? "ok" : down ? "failed" : "partial";
    sum.ok = status !== "failed";
    await deps.finish({ status, error: errors[0] ?? null, full, items, done });
  }
  deps.log(
    `[sync-calendar] pushed=${sum.pushed} pulled=${sum.pulled} people=${sum.people} failed=${sum.failed} ` +
      `skipped=${sum.skipped}${errors.length ? ` first_error=${errors[0]}` : ""}`,
  );
  return sum;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const refused = await refuseUnlessCron(req, deps.cronSecret, "sync-calendar");
  if (refused) return refused;
  try {
    return json(200, { ...(await runSync(deps)) });
  } catch (error) {
    // Database errors carry a code only (index.ts); nothing else is passed on.
    deps.log(`[sync-calendar] error: ${error instanceof Error ? error.message : "unknown"}`);
    return json(500, { error: "sync_failed" });
  }
}
