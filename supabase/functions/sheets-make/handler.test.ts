// deno test --allow-read=../_shared/fixtures/sheets handler.test.ts
// sheets-make against recorded Google answers (G-12: no network). The service account key is made at run
// time by the test; nothing secret is stored.
import { assert, assertEquals, assertRejects } from "@std/assert";
import { cronSignature } from "../_shared/auth.ts";
import { decode as b64decode } from "../_shared/base64url.ts";
import { fakeFetch, fixture, standardRoutes, throwawayCredentials } from "../_shared/fixtures/sheets/fake_google.ts";
import { assertNoDelete, createGoogleApi, GoogleError, SCOPES } from "./google.ts";
import { FUNCTION_NAME, handle, type MakeDb, type MakeDone, makeOne } from "./handler.ts";
import { colLetter, HEADER_PROTECTION, linkLayout, type MakeJob, makeLayout, ROW_ID_PROTECTION } from "./plan.ts";

const SECRET = "fixture-cron-secret-".padEnd(48, "x");
const NOW = 1798070400;

async function signedPost(name = FUNCTION_NAME): Promise<Request> {
  return new Request(`http://localhost/functions/v1/${name}`, {
    method: "POST",
    headers: { "x-cron-signature": await cronSignature(SECRET, NOW, name) },
    body: "{}",
  });
}

/** A database stand-in: the queue hands back a file the make kept (sheets_make_started), as the SQL does. */
function fakeDb(jobs: MakeJob[], creds: { client_email: string; private_key: string } | null) {
  const done: MakeDone[] = [];
  const kept = new Map<string, string>();
  const calls = { queue: 0, credentials: 0 };
  const db: MakeDb = {
    credentials: () => {
      calls.credentials += 1;
      return Promise.resolve(creds);
    },
    makeQueue: () => {
      calls.queue += 1;
      return Promise.resolve(jobs.map((j) => ({ ...j, file_id: kept.get(j.work_sheet_id) ?? j.file_id })));
    },
    makeStarted: (id, fileId) => {
      if (kept.has(id) && kept.get(id) !== fileId) return Promise.resolve("refused");
      kept.set(id, fileId);
      return Promise.resolve("kept");
    },
    makeDone: (d) => {
      done.push(d);
      return Promise.resolve(d.error ? "failed" : "made");
    },
  };
  return { db, done, kept, calls };
}

const noDelete = (seen: { method: string; body: unknown }[]) => {
  for (const s of seen) {
    assert(s.method !== "DELETE", "no DELETE request");
    const reqs = (s.body as { requests?: Record<string, unknown>[] })?.requests ?? [];
    for (const r of reqs) for (const k of Object.keys(r)) assert(!/^delete|cutPaste/i.test(k), `no ${k}`);
  }
};

Deno.test("refuses a call without a fresh cron signature, and any method but POST", async () => {
  const { db, done } = fakeDb([], null);
  const deps = { cronSecret: SECRET, live: true, db, google: () => null, log: () => {}, nowS: () => NOW };
  assertEquals((await handle(new Request("http://localhost/x", { method: "POST" }), deps)).status, 401);
  assertEquals((await handle(new Request("http://localhost/x", { method: "GET" }), deps)).status, 405);
  assertEquals((await handle(await signedPost("sync-sheets"), deps)).status, 401, "a signature for another function");
  assertEquals(done.length, 0);
});

Deno.test("LIVE_CALLS off: the queue is not read (nothing claimed) and the key never leaves Vault (L-3)", async () => {
  const job = await fixture<MakeJob>("make_job.json");
  const { db, done, calls } = fakeDb([job], null);
  let made = 0;
  const res = await handle(await signedPost(), {
    cronSecret: SECRET, live: false, db, log: () => {}, nowS: () => NOW,
    google: () => { made += 1; return null; },
  });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).off, true);
  assertEquals([calls.queue, calls.credentials, made, done.length], [0, 0, 0, 0]);
});

Deno.test("no service account in Vault: nothing is called, the requests stay queued", async () => {
  const job = await fixture<MakeJob>("make_job.json");
  const { db, done } = fakeDb([job], null);
  let made = 0;
  const res = await handle(await signedPost(), {
    cronSecret: SECRET, live: true, db, log: () => {}, nowS: () => NOW,
    google: () => { made += 1; return null; },
  });
  assertEquals(res.status, 200);
  assertEquals((await res.json()).off, true);
  assertEquals(made, 0);
  assertEquals(done.length, 0, "not marked failed: it waits for the key");
});

Deno.test("HR, now: a new sheet with 11 columns, the header protected, the row id hidden in L, shared", async () => {
  const job = await fixture<MakeJob>("make_job.json");
  const { creds, publicKey } = await throwawayCredentials();
  const { fetchFn, seen } = fakeFetch(await standardRoutes());
  const { db, done, kept } = fakeDb([job], creds);
  const res = await handle(await signedPost(), {
    cronSecret: SECRET, live: true, db, log: () => {}, nowS: () => NOW,
    google: (c) => createGoogleApi(c, fetchFn, () => NOW),
  });
  assertEquals(res.status, 200);
  assertEquals(done.length, 1);
  const d = done[0];
  assertEquals(d.error, null);
  assertEquals(d.file_id, "fixtureFileAdsJoiner0000000001");
  assertEquals(d.url, "https://docs.google.com/spreadsheets/d/fixtureFileAdsJoiner0000000001/edit");
  assertEquals(d.row_id_col, 12);
  assertEquals(d.columns.map((c) => c.sheet_col), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assertEquals(kept.get(job.work_sheet_id), "fixtureFileAdsJoiner0000000001", "the new file was kept before the rest (M-2)");

  // The token: an RS256 assertion signed with the service account key, for the two scopes only.
  const tokenCall = seen.find((s) => s.url.startsWith("https://oauth2.googleapis.com/token"))!;
  const assertion = new URLSearchParams(String(tokenCall.body)).get("assertion")!;
  const [h, c, sig] = assertion.split(".");
  const claims = JSON.parse(new TextDecoder().decode(b64decode(c)));
  assertEquals(claims.scope, SCOPES);
  assertEquals(claims.iss, creds.client_email);
  assertEquals(claims.exp - claims.iat, 3600);
  assert(await crypto.subtle.verify("RSASSA-PKCS1-v1_5", publicKey, new Uint8Array(b64decode(sig)), new TextEncoder().encode(`${h}.${c}`)));
  assertEquals(seen.filter((s) => s.url.startsWith("https://oauth2")).length, 1, "the token is kept for the run");

  // Drive: a spreadsheet in the shared drive folder.
  const create = seen.find((s) => /\/drive\/v3\/files\?/.test(s.url))!;
  assert(create.url.includes("supportsAllDrives=true"));
  assertEquals(create.body, { name: "Ads Joiner · Daily work", mimeType: "application/vnd.google-apps.spreadsheet", parents: ["fixtureFolderPeopleSheets01"] });

  // One batchUpdate: tab title, frozen + protected header (service account only), hidden L, validation.
  const batch = seen.find((s) => s.url.endsWith(":batchUpdate") && !s.url.includes("/values"))!;
  const reqs = (batch.body as { requests: Record<string, any>[] }).requests;
  const prots = reqs.filter((r) => r.addProtectedRange).map((r) => r.addProtectedRange.protectedRange);
  const prot = prots.find((p) => p.description === HEADER_PROTECTION)!;
  assertEquals(prot.range, { sheetId: 0, startRowIndex: 0, endRowIndex: 1 });
  assertEquals(prot.editors.users, [creds.client_email]);
  assertEquals(prot.warningOnly, false);
  // M-1: the hidden row id column (L) warns before anyone edits it by hand.
  const ids = prots.find((p) => p.description === ROW_ID_PROTECTION)!;
  assertEquals(ids.range, { sheetId: 0, startRowIndex: 1, startColumnIndex: 11, endColumnIndex: 12 });
  assertEquals(ids.warningOnly, true);
  const hidden = reqs.find((r) => r.updateDimensionProperties)!.updateDimensionProperties;
  assertEquals([hidden.range.startIndex, hidden.range.endIndex, hidden.properties.hiddenByUser], [11, 12, true]);
  const rules = reqs.filter((r) => r.setDataValidation).map((r) => r.setDataValidation);
  const brand = rules.find((r) => r.range.startColumnIndex === 1)!;
  assertEquals(brand.rule.condition.values.map((v: { userEnteredValue: string }) => v.userEnteredValue), job.choices, "brand: the person's brands and projects");
  const platform = rules.find((r) => r.range.startColumnIndex === 5)!;
  assertEquals(platform.rule.condition.values.length, 5);
  assert(rules.every((r) => r.rule.strict === false), "warnings only: the database decides what is red");
  assert(reqs.some((r) => r.updateSheetProperties?.properties?.gridProperties?.frozenRowCount === 1));

  // The header A1..L1.
  const values = seen.find((s) => s.url.endsWith("/values:batchUpdate"))!;
  const data = (values.body as { data: { range: string; values: string[][] }[]; valueInputOption: string });
  assertEquals(data.valueInputOption, "RAW");
  assertEquals(data.data.map((x) => x.values[0][0]), [...job.columns.map((c) => c.label), "_row_id"]);
  assertEquals(data.data[11].range, "'Daily work'!L1");

  // Shared: the person writes; the manager and HR read; Drive's own email off.
  const shares = seen.filter((s) => s.method === "POST" && /\/permissions\?/.test(s.url));
  assertEquals(shares.map((s) => [(s.body as any).emailAddress, (s.body as any).role]), [
    ["ads.joiner@kigantoglobal.test", "writer"], ["dm.head@kigantoglobal.test", "reader"], ["hr@kigantoglobal.test", "reader"],
  ]);
  assert(shares.every((s) => s.url.includes("sendNotificationEmail=false")));
  noDelete(seen);
});

Deno.test("a linked sheet: its own columns stay; ours that it lacks and the row id go at the right end", async () => {
  const job = { ...(await fixture<MakeJob>("make_job.json")), linked_file_id: "fixtureLinkedFile000000000001", folder_id: null };
  const header = (await fixture<{ values: unknown[][] }>("google_values_linked_header.json")).values;
  const { creds } = await throwawayCredentials();
  const { fetchFn, seen } = fakeFetch(await standardRoutes(header));
  const out = await makeOne(createGoogleApi(creds, fetchFn, () => NOW), job);
  const at = Object.fromEntries(out.columns.map((p) => [job.columns.find((c) => c.id === p.id)!.col_key, p.sheet_col]));
  assertEquals([at.date, at.work, at.spend, at.brand], [1, 3, 4, 5], "found by header text, any case");
  assertEquals([at.hours, at.blockers, at.platform, at.campaign, at.results, at.cpr, at.changes], [6, 7, 8, 9, 10, 11, 12]);
  assertEquals(out.row_id_col, 13);
  assert(!seen.some((s) => /\/drive\/v3\/files\?/.test(s.url)), "no new file for a linked sheet");
  const written = (seen.find((s) => s.url.endsWith("/values:batchUpdate"))!.body as { data: { range: string }[] }).data.map((d) => d.range);
  assert(!written.some((r) => /!(A|B|C|D|E)1$/.test(r)), "the linked sheet's own header cells are not touched");
  assertEquals(written.length, 8);
  noDelete(seen);
});

Deno.test("a Google error: a short code is recorded (no body, no cell, no token), and the run goes on", async () => {
  const job = await fixture<MakeJob>("make_job.json");
  const err = await fixture("google_error_404.json");
  const { creds } = await throwawayCredentials();
  const routes = await standardRoutes();
  const { fetchFn } = fakeFetch([(m, u) => (/\/drive\/v3\/files\?/.test(u) ? { status: 404, body: err } : null), ...routes]);
  const { db, done } = fakeDb([job, { ...job, work_sheet_id: "f9220000-0000-4000-8000-00000000bbbb" }], creds);
  const logs: string[] = [];
  await handle(await signedPost(), { cronSecret: SECRET, live: true, db, log: (l) => logs.push(l), nowS: () => NOW, google: (c) => createGoogleApi(c, fetchFn, () => NOW) });
  assertEquals(done.map((d) => d.error), ["not_found notFound (404)", "not_found notFound (404)"]);
  assert(!JSON.stringify([done, logs]).includes("fixture-detail"), "Google's message is never stored or logged");
  assert(!JSON.stringify([done, logs]).includes("fixture-access-token"), "nor the token");
});

Deno.test("M-2: a share Google refuses, three runs: one spreadsheet only, each retry carries on with it", async () => {
  const job = await fixture<MakeJob>("make_job.json");
  const { creds } = await throwawayCredentials();
  const refused = { error: { errors: [{ reason: "invalidSharingRequest" }], status: "INVALID_ARGUMENT" } };
  const props = { sheets: [{ properties: { sheetId: 0, title: "Daily work", gridProperties: { columnCount: 26 } }, protectedRanges: [{ description: HEADER_PROTECTION }, { description: ROW_ID_PROTECTION }] }] };
  let runs = 0;
  const { fetchFn, seen } = fakeFetch([
    (m, u) => (m === "POST" && /\/permissions\?/.test(u) ? { status: 400, body: refused } : null),
    // From the second run on, the file already carries its two protections.
    (m, u) => (runs > 1 && m === "GET" && /spreadsheets\/[^/?]+\?fields=/.test(u) ? { status: 200, body: props } : null),
    ...(await standardRoutes()),
  ]);
  const { db, done } = fakeDb([job], creds);
  for (runs = 1; runs <= 3; runs += 1) {
    await handle(await signedPost(), { cronSecret: SECRET, live: true, db, log: () => {}, nowS: () => NOW, google: (c) => createGoogleApi(c, fetchFn, () => NOW) });
  }
  assertEquals(seen.filter((s) => s.method === "POST" && /\/drive\/v3\/files\?/.test(s.url)).length, 1, "drive files.create: once");
  assertEquals(done.map((d) => d.error), Array(3).fill("bad_request invalidSharingRequest (400)"));
  const batches = seen.filter((s) => s.url.endsWith(":batchUpdate") && !s.url.includes("/values"));
  const protections = batches.map((b) => (b.body as { requests: Record<string, unknown>[] }).requests.filter((r) => r.addProtectedRange).length);
  assertEquals(protections, [2, 0, 0], "a retry does not protect the same ranges again");
});

Deno.test("L-1: no allowed company address to share with: nothing is made", async () => {
  const job = { ...(await fixture<MakeJob>("make_job.json")), writer: null };
  const { creds } = await throwawayCredentials();
  const { fetchFn, seen } = fakeFetch(await standardRoutes());
  await assertRejects(() => makeOne(createGoogleApi(creds, fetchFn, () => NOW), job), GoogleError, "writer_email_not_allowed");
  assertEquals(seen.length, 0);
});

Deno.test("no folder set yet (Q-42): not made, a plain code", async () => {
  const job = { ...(await fixture<MakeJob>("make_job.json")), folder_id: null };
  const { creds } = await throwawayCredentials();
  const { fetchFn, seen } = fakeFetch(await standardRoutes());
  await assertRejects(() => makeOne(createGoogleApi(creds, fetchFn, () => NOW), job), GoogleError, "folder_not_set");
  assertEquals(seen.length, 0);
});

Deno.test("never: DELETE goes only to a Drive permission, never to a file, sheet or range", async () => {
  const { creds } = await throwawayCredentials();
  const { fetchFn, seen } = fakeFetch(await standardRoutes());
  const api = createGoogleApi(creds, fetchFn, () => NOW);
  await api.removePermission("fixtureFileAdsJoiner0000000001", "perm-reader-03");
  const del = seen.filter((s) => s.method === "DELETE");
  assertEquals(del.map((s) => s.url), ["https://www.googleapis.com/drive/v3/files/fixtureFileAdsJoiner0000000001/permissions/perm-reader-03?supportsAllDrives=true"]);
  await assertRejects(() => api.removePermission("a/../../files/x", "y"), GoogleError, "refused_delete");
});

Deno.test("never: the client refuses any request that deletes", () => {
  for (const kind of ["deleteDimension", "deleteRange", "deleteSheet", "deleteProtectedRange", "deleteDataValidation", "cutPaste"]) {
    let refused = false;
    try {
      assertNoDelete([{ appendDimension: {} }, { [kind]: {} }]);
    } catch (e) {
      refused = e instanceof GoogleError && e.code === `refused_${kind}`;
    }
    assert(refused, kind);
  }
  assertNoDelete([{ appendDimension: {} }, { setDataValidation: {} }, { addProtectedRange: {} }]);
});

Deno.test("layout: A to K and the row id in L; letters past Z", () => {
  const cols = [1, 2, 3].map((i) => ({ id: `c${i}`, col_key: `k${i}`, label: `L${i}`, col_type: "text" as const, required: false, options: null, maps_to: null, sheet_col: null, archived: i === 2 }));
  assertEquals(makeLayout(cols).places, [{ id: "c1", sheet_col: 1 }, { id: "c3", sheet_col: 2 }], "a column turned off is not made");
  assertEquals(makeLayout(cols).rowIdCol, 3);
  assertEquals(linkLayout(["_ROW_ID ", "l3"], cols).rowIdCol, 1);
  assertEquals([colLetter(1), colLetter(12), colLetter(26), colLetter(27), colLetter(703)], ["A", "L", "Z", "AA", "AAA"]);
});
