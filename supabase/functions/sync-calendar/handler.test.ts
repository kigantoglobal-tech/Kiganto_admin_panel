// deno test (from supabase/functions/sync-calendar). No network and no database: Google Calendar is a fake
// client and the two RPCs are recorded calls (G-12). Fictional people and .test addresses only.
import { assert, assertEquals } from "@std/assert";
import { CRON_SIGNATURE_HEADER, cronSignature } from "../_shared/auth.ts";
import type { CalendarClient, EventState } from "../_shared/gcal.ts";
import { type Deps, type Finish, handle, type PushItem, type Result, runSync, type Work } from "./handler.ts";

const SECRET = "fixture-cron-secret-0123456789abcdef";
const ASHA = "asha.test@kigantoglobal.test";
const LINK = "https://meet.google.com/abc-defg-hij";
const T0 = Date.parse("2027-01-04T00:00:00Z");

const push = (id: string, over: Partial<PushItem> = {}): PushItem => ({
  meeting_id: id, version: "2027-01-01T00:00:00.123456+00:00", organizer_email: ASHA, event_id: null, title: "Secret title",
  location: null, agenda: null, starts_at: "2027-01-05T05:30:00Z", ends_at: "2027-01-05T06:00:00Z", has_link: false,
  cancelled: false, attendees: [], ...over,
});
const state = (over: Partial<EventState> = {}): EventState => ({
  ok: true, event_id: "e1", cancelled: false, updated: null, starts_at: null, ends_at: null, meet_url: LINK, responses: [], ...over,
});

function setup(work: Partial<Work>, calendar: Partial<CalendarClient> | null = {}) {
  const calls = { live: [] as boolean[], reports: [] as Result[], finished: [] as Finish[], google: [] as string[] };
  const logs: string[] = [];
  const clock = { t: T0 };
  const client: CalendarClient | null = calendar && {
    save: (_as, e) => (calls.google.push(`save ${e.meeting_id}`), Promise.resolve(state())),
    cancel: (_as, id) => (calls.google.push(`cancel ${id}`), Promise.resolve({ ok: true })),
    read: (_as, id) => (calls.google.push(`read ${id}`), Promise.resolve(state())),
    askLink: (_as, id) => (calls.google.push(`askLink ${id}`), Promise.resolve(state())),
    busy: (as) => (calls.google.push(`busy ${as}`), Promise.resolve({ ok: true, complete: true, blocks: [] })),
    ...calendar,
  };
  const deps: Deps = {
    cronSecret: SECRET,
    calendar: client,
    work: (live) => (calls.live.push(live), Promise.resolve({ push: [], pull: [], people: [], ...work })),
    report: (results) => (calls.reports.push(...results), Promise.resolve({ done: results.length, failed: 0, error: null })),
    finish: (run) => (calls.finished.push(run), Promise.resolve()),
    log: (line) => logs.push(line),
    now: () => clock.t,
    concurrency: 1,
  };
  return { deps, calls, logs, clock };
}
const signed = async (name = "sync-calendar") =>
  new Request("http://localhost/functions/v1/sync-calendar", {
    method: "POST",
    headers: { [CRON_SIGNATURE_HEADER]: await cronSignature(SECRET, Math.floor(Date.now() / 1000), name) },
  });

Deno.test("only a fresh signature for this function is accepted", async () => {
  const s = setup({});
  assertEquals((await handle(new Request("http://localhost/", { method: "POST" }), s.deps)).status, 401);
  assertEquals((await handle(await signed("dispatch"), s.deps)).status, 401);
  assertEquals((await handle(new Request("http://localhost/"), s.deps)).status, 405);
  assertEquals(s.calls.live, []);
  assertEquals((await handle(await signed(), s.deps)).status, 200);
});

Deno.test("no credentials: the database is told, nothing is sent and no run is reported", async () => {
  const s = setup({}, null);
  const res = await (await handle(await signed(), s.deps)).json();
  assertEquals([res.live, res.pushed, s.calls.live, s.calls.reports.length, s.calls.finished.length], [false, 0, [false], 0, 0]);
  assert(s.logs[0].includes("not connected"));
});

Deno.test("a full run: sends, cancels, reads, and reports each with its version", async () => {
  const s = setup({
    push: [push("m1"), push("m2", { cancelled: true, event_id: "e2" }), push("m3", { cancelled: true })],
    pull: [{ meeting_id: "m4", version: "v4", organizer_email: ASHA, event_id: "e4", has_link: true }],
    people: [{ person_id: "p1", email: ASHA }],
  });
  await runSync(s.deps);
  assertEquals(s.calls.google, ["save m1", "cancel e2", "read e4", `busy ${ASHA}`]);
  const results = s.calls.reports;
  assertEquals(s.calls.finished, [{ status: "ok", error: null, full: true, items: 4, done: 4 }]);
  assertEquals(results[0], {
    op: "push", meeting_id: "m1", version: push("m1").version, ok: true, event_id: "e1", meet_url: LINK, updated: null, responses: [],
  });
  assertEquals(results.map((r) => r.op), ["push", "push", "pull", "busy"]);
  assertEquals([results[3].from, results[3].to], ["2027-01-04T00:00:00.000Z", "2027-01-18T00:00:00.000Z"]);
});

Deno.test("one refused meeting is partial; a refused sign-in is failed", async () => {
  const refused = { save: () => Promise.resolve({ ok: false as const, retry: false, detail: "http_400" }) };
  const one = setup({ push: [push("m1")] }, refused);
  await runSync(one.deps);
  assertEquals([one.calls.finished[0].status, one.calls.finished[0].error, one.calls.finished[0].full], ["partial", "http_400", false]);
  assertEquals(one.calls.reports[0], { op: "push", meeting_id: "m1", version: push("m1").version, ok: false, retry: false, detail: "http_400" });

  const down = { ok: false as const, retry: true, detail: "token_unauthorized_client" };
  const all = setup({ push: [push("m1")], people: [{ person_id: "p1", email: ASHA }] }, { save: () => Promise.resolve(down), busy: () => Promise.resolve(down) });
  assertEquals((await runSync(all.deps)).ok, false);
  assertEquals([all.calls.finished[0].status, all.calls.finished[0].error], ["failed", "token_unauthorized_client"]);
});

Deno.test("the time budget: what is left waits for the next run", async () => {
  const s = setup({ push: [push("m1"), push("m2")], people: [{ person_id: "p1", email: ASHA }] });
  const save = s.deps.calendar!.save;
  s.deps.calendar!.save = (as, e) => ((s.clock.t += 100_000), save(as, e));
  const sum = await runSync(s.deps);
  assertEquals([sum.pushed, sum.skipped], [1, 2]);
  assertEquals(s.calls.reports.length, 1);
});

Deno.test("each result is stored as soon as Google has answered; one that cannot be stored loses no other", async () => {
  const s = setup({ push: [push("m1"), push("m2")], people: [{ person_id: "p1", email: ASHA }, { person_id: "p2", email: "b@kigantoglobal.test" }] });
  const stored: string[] = [];
  s.deps.report = ([r]) => {
    const key = String(r.meeting_id ?? r.person_id);
    s.calls.google.push(`report ${key}`);
    if (key === "m1") return Promise.reject(new Error("calendar_report failed (57014)"));
    if (key === "p1") return Promise.resolve({ done: 0, failed: 1, error: "report_22007" });
    stored.push(key);
    return Promise.resolve({ done: 1, failed: 0, error: null });
  };
  const sum = await runSync(s.deps);
  assertEquals(s.calls.google.slice(0, 4), ["save m1", "report m1", "save m2", "report m2"]);
  assertEquals([stored, sum.pushed, sum.people, sum.failed], [["m2", "p2"], 1, 1, 2]);
  assertEquals(s.calls.finished, [{ status: "partial", error: "report_failed", full: true, items: 4, done: 2 }]);
});

Deno.test("answers go back with what the panel had when the event was sent", async () => {
  const s = setup(
    { push: [push("m1", { attendees: [{ email: ASHA, required: true, guest: false, response: null, known: null, answered_at: null }] })] },
    { save: () => Promise.resolve(state({ updated: "u1", responses: [{ email: "Asha.test@kigantoglobal.test", response: "declined" }] })) },
  );
  await runSync(s.deps);
  assertEquals([s.calls.reports[0].updated, s.calls.reports[0].responses], ["u1", [{ email: "Asha.test@kigantoglobal.test", response: "declined", was: "needs_action" }]]);
});

Deno.test("a read: a missing link is asked for again; an event that is gone is reported once, a busy Google is not", async () => {
  const item = { meeting_id: "m4", version: "v4", organizer_email: ASHA, event_id: "e4", has_link: false };
  const s = setup({ pull: [item] }, { read: () => Promise.resolve(state({ meet_url: null })) });
  await runSync(s.deps);
  assertEquals([s.calls.google, s.calls.reports[0].meet_url], [["askLink e4"], LINK]);

  const gone = setup({ pull: [item] }, { read: () => Promise.resolve({ ok: false, retry: false, detail: "http_404" }) });
  await runSync(gone.deps);
  assertEquals(gone.calls.reports, [{ op: "pull", meeting_id: "m4", version: "v4", ok: false, retry: false, detail: "http_404" }]);

  const busy = setup({ pull: [item] }, { read: () => Promise.resolve({ ok: false, retry: true, detail: "http_503" }) });
  await runSync(busy.deps);
  assertEquals(busy.calls.reports, []);
});

Deno.test("nothing to do: no run is recorded", async () => {
  const s = setup({});
  await runSync(s.deps);
  assertEquals([s.calls.reports.length, s.calls.finished.length], [0, 0]);
});

Deno.test("logs and errors carry no title, address or link", async () => {
  const s = setup({ push: [push("m1")] });
  await runSync(s.deps);
  s.deps.finish = () => Promise.reject(new Error("calendar_finish failed (42501)"));
  const res = await handle(await signed(), s.deps);
  assertEquals([res.status, await res.json()], [500, { error: "sync_failed" }]);
  for (const line of s.logs) assert(!/Secret title|@|meet\.google/.test(line), line);
});
