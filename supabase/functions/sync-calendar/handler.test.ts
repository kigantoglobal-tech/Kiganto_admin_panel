// deno test (from supabase/functions/sync-calendar). No network and no database: Google Calendar is a fake
// client and the two RPCs are recorded calls (G-12). Fictional people and .test addresses only.
import { assert, assertEquals } from "@std/assert";
import { CRON_SIGNATURE_HEADER, cronSignature } from "../_shared/auth.ts";
import type { CalendarClient, EventState } from "../_shared/gcal.ts";
import { type Deps, handle, type PushItem, type Result, runSync, type Work } from "./handler.ts";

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
  const calls = { live: [] as boolean[], reports: [] as { results: Result[]; status: string; error: string | null }[], google: [] as string[] };
  const logs: string[] = [];
  const clock = { t: T0 };
  const client: CalendarClient | null = calendar && {
    save: (_as, e) => (calls.google.push(`save ${e.meeting_id}`), Promise.resolve(state())),
    cancel: (_as, id) => (calls.google.push(`cancel ${id}`), Promise.resolve({ ok: true })),
    read: (_as, id) => (calls.google.push(`read ${id}`), Promise.resolve(state())),
    busy: (as) => (calls.google.push(`busy ${as}`), Promise.resolve({ ok: true, complete: true, blocks: [] })),
    ...calendar,
  };
  const deps: Deps = {
    cronSecret: SECRET,
    calendar: client,
    work: (live) => (calls.live.push(live), Promise.resolve({ push: [], pull: [], people: [], ...work })),
    report: (results, status, error) => (calls.reports.push({ results, status, error }), Promise.resolve(results.length)),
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
  assertEquals([res.live, res.pushed, s.calls.live, s.calls.reports.length], [false, 0, [false], 0]);
  assert(s.logs[0].includes("not connected"));
});

Deno.test("a full run: sends, cancels, reads, and reports each with its version", async () => {
  const s = setup({
    push: [push("m1"), push("m2", { cancelled: true, event_id: "e2" }), push("m3", { cancelled: true })],
    pull: [{ meeting_id: "m4", version: "v4", organizer_email: ASHA, event_id: "e4" }],
    people: [{ person_id: "p1", email: ASHA }],
  });
  await runSync(s.deps);
  assertEquals(s.calls.google, ["save m1", "cancel e2", "read e4", `busy ${ASHA}`]);
  const [{ results, status, error }] = s.calls.reports;
  assertEquals([status, error], ["ok", null]);
  assertEquals(results[0], { op: "push", meeting_id: "m1", version: push("m1").version, ok: true, event_id: "e1", meet_url: LINK });
  assertEquals(results.map((r) => r.op), ["push", "push", "pull", "busy"]);
  assertEquals([results[3].from, results[3].to], ["2027-01-04T00:00:00.000Z", "2027-01-18T00:00:00.000Z"]);
});

Deno.test("one refused meeting is partial; a refused sign-in is failed", async () => {
  const refused = { save: () => Promise.resolve({ ok: false as const, retry: false, detail: "http_400" }) };
  const one = setup({ push: [push("m1")] }, refused);
  await runSync(one.deps);
  assertEquals([one.calls.reports[0].status, one.calls.reports[0].error], ["partial", "http_400"]);
  assertEquals(one.calls.reports[0].results[0], { op: "push", meeting_id: "m1", version: push("m1").version, ok: false, retry: false, detail: "http_400" });

  const down = { ok: false as const, retry: true, detail: "token_unauthorized_client" };
  const all = setup({ push: [push("m1")], people: [{ person_id: "p1", email: ASHA }] }, { save: () => Promise.resolve(down), busy: () => Promise.resolve(down) });
  assertEquals((await runSync(all.deps)).ok, false);
  assertEquals([all.calls.reports[0].status, all.calls.reports[0].error], ["failed", "token_unauthorized_client"]);
});

Deno.test("the time budget: what is left waits for the next run", async () => {
  const s = setup({ push: [push("m1"), push("m2")], people: [{ person_id: "p1", email: ASHA }] });
  const save = s.deps.calendar!.save;
  s.deps.calendar!.save = (as, e) => ((s.clock.t += 100_000), save(as, e));
  const sum = await runSync(s.deps);
  assertEquals([sum.pushed, sum.skipped], [1, 2]);
  assertEquals(s.calls.reports[0].results.length, 1);
});

Deno.test("nothing to do: no run is recorded", async () => {
  const s = setup({});
  await runSync(s.deps);
  assertEquals(s.calls.reports.length, 0);
});

Deno.test("logs and errors carry no title, address or link", async () => {
  const s = setup({ push: [push("m1")] });
  await runSync(s.deps);
  s.deps.report = () => Promise.reject(new Error("calendar_report failed (42501)"));
  const res = await handle(await signed(), s.deps);
  assertEquals([res.status, await res.json()], [500, { error: "sync_failed" }]);
  for (const line of s.logs) assert(!/Secret title|@|meet\.google/.test(line), line);
});
