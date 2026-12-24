// deno test --allow-read=../_shared/fixtures/sheets handler.test.ts
// sync-sheets against recorded Google answers (G-12: no network). The database side (checks, red cells,
// the daily update, submitted_at) is tested in supabase/tests/sheets/01_sheets.test.sql.
import { assert, assertEquals } from "@std/assert";
import { cronSignature } from "../_shared/auth.ts";
import { fakeFetch, fixture, standardRoutes, throwawayCredentials } from "../_shared/fixtures/sheets/fake_google.ts";
import { createGoogleApi, PERMISSION_URL } from "../sheets-make/google.ts";
import type { MakeDone } from "../sheets-make/handler.ts";
import { type IngestRow, type Permission, type Place, planAccess, type SyncJob } from "../sheets-make/plan.ts";
import { FUNCTION_NAME, handle, type SyncDb } from "./handler.ts";

const SECRET = "fixture-cron-secret-".padEnd(48, "x");
const NOW = 1798070400;

async function signedPost(): Promise<Request> {
  return new Request(`http://localhost/functions/v1/${FUNCTION_NAME}`, {
    method: "POST",
    headers: { "x-cron-signature": await cronSignature(SECRET, NOW, FUNCTION_NAME) },
    body: "{}",
  });
}

function fakeDb(jobs: SyncJob[], creds: { client_email: string; private_key: string } | null, order: string[]) {
  const ingested: { id: string; rows: IngestRow[]; columns: Place[]; headerFixed: number }[] = [];
  const failed: [string, string][] = [];
  const archived: string[] = [];
  const accessDone: [string, string][] = [];
  const done: MakeDone[] = [];
  const calls = { syncQueue: 0, credentials: 0 };
  const db: SyncDb = {
    credentials: () => { calls.credentials += 1; return Promise.resolve(creds); },
    makeQueue: () => Promise.resolve([]),
    makeStarted: () => Promise.resolve("kept"),
    makeDone: (d) => { done.push(d); return Promise.resolve("made"); },
    syncQueue: () => { calls.syncQueue += 1; return Promise.resolve(jobs); },
    ingest: (id, rows, columns, headerFixed) => {
      order.push("ingest");
      ingested.push({ id, rows, columns, headerFixed });
      return Promise.resolve({ rows: rows.length, invalid: 1, changed: rows.length });
    },
    syncFailed: (id, error) => { failed.push([id, error]); return Promise.resolve(failed.length); },
    accessDone: (id, at) => { accessDone.push([id, at]); return Promise.resolve(true); },
    archived: (id) => { archived.push(id); return Promise.resolve(true); },
  };
  return { db, ingested, failed, archived, accessDone, done, calls };
}

let n = 0;
const newId = () => `aaaaaaaa-0000-4000-8000-${String(++n).padStart(12, "0")}`;

async function run(job: SyncJob, extraRoutes: Parameters<typeof fakeFetch>[0] = []) {
  const grid = (await fixture<{ values: unknown[][] }>("google_values_read.json")).values;
  const { creds } = await throwawayCredentials();
  const order: string[] = [];
  const { fetchFn, seen } = fakeFetch([...extraRoutes, ...(await standardRoutes(grid))]);
  const wrapped = (u: string, i: RequestInit) => {
    if (String(i.method) === "POST" && /batchUpdate$/.test(u)) order.push("google");
    return fetchFn(u, i);
  };
  const f = fakeDb([job], creds, order);
  const logs: string[] = [];
  const res = await handle(await signedPost(), {
    cronSecret: SECRET, live: true, db: f.db, log: (l) => logs.push(l), nowS: () => NOW, newId,
    google: (c) => createGoogleApi(c, wrapped, () => NOW),
  });
  return { res, seen, order, logs, ...f };
}

const noDelete = (seen: { method: string; url: string; body: unknown }[]) => {
  for (const s of seen) {
    assert(s.method !== "DELETE" || PERMISSION_URL.test(s.url), "DELETE only for a Drive permission");
    const reqs = (s.body as { requests?: Record<string, unknown>[] })?.requests ?? [];
    for (const r of reqs) for (const k of Object.keys(r)) assert(!/^delete|cutPaste/i.test(k), `no ${k}`);
  }
};

Deno.test("refuses a call without a fresh cron signature", async () => {
  const f = fakeDb([], null, []);
  const res = await handle(new Request("http://localhost/x", { method: "POST" }), {
    cronSecret: SECRET, live: true, db: f.db, log: () => {}, nowS: () => NOW, newId, google: () => null,
  });
  assertEquals(res.status, 401);
});

Deno.test("LIVE_CALLS off: no sheet is read and the key is not fetched (L-3)", async () => {
  const job = await fixture<SyncJob>("sync_job.json");
  const f = fakeDb([job], null, []);
  const res = await handle(await signedPost(), {
    cronSecret: SECRET, live: false, db: f.db, log: () => {}, nowS: () => NOW, newId, google: () => null,
  });
  assertEquals((await res.json()).off, true);
  assertEquals([f.calls.syncQueue, f.calls.credentials, f.ingested.length], [0, 0, 0]);
});

Deno.test("the read: \"4,2k\" in Spend goes to the database as text; the empty row is skipped; a row gets its id", async () => {
  const job = await fixture<SyncJob>("sync_job.json");
  const { res, ingested, seen, order } = await run(job);
  assertEquals(res.status, 200);
  assertEquals(ingested.length, 1);
  const rows = ingested[0].rows;
  assertEquals(rows.map((r) => r.row), [2, 3, 5], "row 4 is empty: not read, no id");
  assertEquals(rows[0].id, "11111111-1111-4111-8111-111111111111");
  assertEquals(rows[0].cells.spend, "4200");
  assertEquals(rows[0].cells.hours, "6");
  assertEquals(rows[1].cells.spend, "4,2k", "the cell exactly as typed: the database marks it red");
  assertEquals(rows[2].id, "aaaaaaaa-0000-4000-8000-000000000001", "row 5 had no id: a new one");
  assertEquals(Object.keys(rows[0].cells).sort(), job.columns.map((c) => c.col_key).sort(), "only the sheet's columns, no submitted_at");
  const writes = (seen.find((s) => s.url.endsWith("/values:batchUpdate"))!.body as { data: { range: string; values: string[][] }[] }).data;
  assertEquals(writes.map((w) => [w.range, w.values[0][0]]), [["'Daily work'!H1", "Spend"], ["'Daily work'!L5", "aaaaaaaa-0000-4000-8000-000000000001"]],
    "the header changed by hand is put back; the new id is written in the hidden column");
  assertEquals(ingested[0].headerFixed, 1);
  assertEquals(order.indexOf("google") < order.indexOf("ingest"), true, "Google is written before the database");
  noDelete(seen);
});

Deno.test("HR added a column: the next run writes it at the right end (M) with its header and reads it", async () => {
  const base = await fixture<SyncJob>("sync_job.json");
  const leads = { id: "c0000000-0000-4000-8000-000000000012", col_key: "c_12", label: "Leads", col_type: "number" as const, required: false, options: null, maps_to: null, sheet_col: null, archived: false };
  const job = { ...base, columns: [...base.columns, leads] };
  const { ingested, seen } = await run(job);
  assertEquals(ingested[0].columns, [{ id: leads.id, sheet_col: 13 }]);
  const writes = (seen.find((s) => s.url.endsWith("/values:batchUpdate"))!.body as { data: { range: string; values: string[][] }[] }).data;
  assert(writes.some((w) => w.range === "'Daily work'!M1" && w.values[0][0] === "Leads"));
  const reqs = (seen.find((s) => s.url.endsWith(":batchUpdate") && !s.url.includes("/values"))!.body as { requests: Record<string, any>[] }).requests;
  assert(reqs.some((r) => r.setDataValidation?.range.startColumnIndex === 12), "validation for the new column");
  assertEquals(ingested[0].rows[0].cells.c_12, "");
  noDelete(seen);
});

Deno.test("a repeated or malformed row id gets a new one (never two rows on one id)", async () => {
  const job = await fixture<SyncJob>("sync_job.json");
  const grid = (await fixture<{ values: unknown[][] }>("google_values_read.json")).values.map((r) => [...r]);
  grid[2][11] = "11111111-1111-4111-8111-111111111111"; // row 3 copied row 2's id (a pasted row)
  const { creds } = await throwawayCredentials();
  const { fetchFn } = fakeFetch(await standardRoutes(grid));
  const f = fakeDb([job], creds, []);
  await handle(await signedPost(), { cronSecret: SECRET, live: true, db: f.db, log: () => {}, nowS: () => NOW, newId, google: (c) => createGoogleApi(c, fetchFn, () => NOW) });
  const ids = f.ingested[0].rows.map((r) => r.id);
  assertEquals(new Set(ids).size, ids.length);
  assertEquals(ids[0], "11111111-1111-4111-8111-111111111111");
});

Deno.test("a failed read: sheets_sync_failed with a short code, nothing ingested, the others still read", async () => {
  const job = await fixture<SyncJob>("sync_job.json");
  const err = await fixture("google_error_404.json");
  const { failed, ingested, logs } = await run(job, [(m, u) => (m === "GET" && /\/values\//.test(u) ? { status: 404, body: err } : null)]);
  assertEquals(failed, [[job.work_sheet_id, "not_found notFound (404)"]]);
  assertEquals(ingested.length, 0);
  assert(!logs.join(" ").includes("fixture-detail"));
});

Deno.test("M-3: the manager changed: the old manager and an old address lose access, the new manager reads", async () => {
  const access = { changed_at: "2026-12-24T05:00:00.123456+00:00", writer: "ads.joiner@kigantoglobal.test", readers: ["hr@kigantoglobal.test", "isha.lead@kigantoglobal.test"] };
  const job = { ...(await fixture<SyncJob>("sync_job.json")), access };
  const { seen, ingested, accessDone } = await run(job);
  assertEquals(ingested.length, 1, "the read happens as usual");
  const del = seen.filter((s) => s.method === "DELETE").map((s) => s.url.split("/permissions/")[1].split("?")[0]);
  assertEquals(del.sort(), ["perm-reader-03", "perm-writer-04"], "the former manager and the old work address");
  const added = seen.filter((s) => s.method === "POST" && /\/permissions\?/.test(s.url)).map((s) => [(s.body as any).emailAddress, (s.body as any).role]);
  assertEquals(added, [["isha.lead@kigantoglobal.test", "reader"]]);
  assertEquals(seen.filter((s) => s.method === "PATCH").length, 0);
  assertEquals(accessDone, [[job.work_sheet_id, access.changed_at]], "the database is told, with the change it was given");
  noDelete(seen);
});

Deno.test("planAccess: the service account, drive members and other kinds of permission are never touched", () => {
  const perms: Permission[] = [
    { id: "w", email: "Person@Kigantoglobal.test", role: "reader", type: "user", inherited: false },
    { id: "sa", email: "svc@fixture.test", role: "writer", type: "user", inherited: false },
    { id: "own", email: "owner@kigantoglobal.test", role: "owner", type: "user", inherited: false },
    { id: "drv", email: "member@kigantoglobal.test", role: "reader", type: "user", inherited: true },
    { id: "dom", email: "", role: "reader", type: "domain", inherited: false },
    { id: "old", email: "old.lead@kigantoglobal.test", role: "commenter", type: "user", inherited: false },
  ];
  assertEquals(planAccess(perms, { changed_at: null, writer: "person@kigantoglobal.test", readers: ["member@kigantoglobal.test", "hr@kigantoglobal.test"] }, "SVC@fixture.test"),
    { add: [["hr@kigantoglobal.test", "reader"]], change: [["w", "writer"]], remove: ["old"] });
});

Deno.test("someone who left: they keep reading their sheet (writer to reader), then the sheet is archived", async () => {
  const access = { changed_at: null, writer: null, readers: ["ads.joiner@kigantoglobal.test", "dm.head@kigantoglobal.test", "hr@kigantoglobal.test"] };
  const job = { ...(await fixture<SyncJob>("sync_job.json")), archive: true, access };
  const { archived, ingested, seen, accessDone } = await run(job);
  assertEquals(archived, [job.work_sheet_id]);
  assertEquals(ingested.length, 0);
  const patch = seen.filter((s) => s.method === "PATCH");
  assertEquals(patch.length, 1);
  assert(patch[0].url.includes("/permissions/perm-writer-01"));
  assertEquals(patch[0].body, { role: "reader" });
  assertEquals(seen.filter((s) => s.method === "DELETE").length, 1, "only the old address loses access");
  assertEquals(accessDone, [], "nothing to hand back for an exit");
  noDelete(seen);
});
