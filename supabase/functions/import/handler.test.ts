// handler.ts in mock mode: fake deps stand in for the database. No network, no files.
// The fakes keep a small imports table and record which client (caller or service role) did what, so
// the tests can show that target rows only ever go through the caller's JWT and the service role only
// writes bookkeeping.
import { assert, assertEquals } from "@std/assert";
import {
  type Bookkeeping,
  cleanFileName,
  type CsvRow,
  type Deps,
  handle,
  type ImportRow,
  type ImportStatus,
  MAX_BODY_BYTES,
  MAX_ROWS,
  outcome,
  type RowsCall,
  type RowsResult,
  withRetry,
} from "./handler.ts";

const HR = "Bearer hr-token";
const FIN = "Bearer fin-token";
const PEOPLE = {
  [HR]: { id: "a0000000-0000-4000-8000-000000000011", role: "hr" },
  [FIN]: { id: "a0000000-0000-4000-8000-000000000013", role: "finance" },
};
const ALLOWED: Record<string, string[]> = { hr: ["people", "people_private"], finance: ["invoices", "payments"] };
const ID = "b0000000-0000-4000-8000-000000000001";
const HEADER = "work_email,full_name,role,unit_code";
const GOOD = `${HEADER}\nnew.one@kigantoglobal.test,New One,employee,agency\n`;

type Call = { fn: string; authorization?: string; apply?: boolean; rows?: CsvRow[]; headers?: string[] };

function fakes(opts: {
  rows?: (apply: boolean, rows: CsvRow[]) => RowsCall | Promise<RowsCall>;
  rateLimited?: boolean;
  personThrows?: boolean;
} = {}) {
  const imports = new Map<string, ImportRow>();
  const calls: Call[] = [];
  const logs: string[] = [];
  let next = 1;
  const deps: Deps = {
    personOf: (a) => {
      calls.push({ fn: "personOf", authorization: a });
      if (opts.personThrows) return Promise.reject(new Error("down"));
      return Promise.resolve(PEOPLE[a as keyof typeof PEOPLE]?.id ?? null);
    },
    roleOf: (a) => Promise.resolve(PEOPLE[a as keyof typeof PEOPLE]?.role ?? null),
    startImport: (a, sheet, fileName) => {
      calls.push({ fn: "startImport", authorization: a });
      if (opts.rateLimited) return Promise.resolve({ ok: false, reason: "rate_limited", retry_after_seconds: 42.2 });
      const p = PEOPLE[a as keyof typeof PEOPLE];
      if (!ALLOWED[p.role]?.includes(sheet)) return Promise.resolve({ ok: false, reason: "sheet_not_allowed" });
      const id = `b0000000-0000-4000-8000-00000000000${next++}`;
      imports.set(id, {
        id, sheet, file_name: fileName, status: "validating", rows_total: null, rows_ok: null, rows_error: null,
        errors: null, applied_at: null, created_at: "2026-12-23T10:00:00Z", created_by: p.id,
      });
      return Promise.resolve({ ok: true, import_id: id });
    },
    readImport: (a, id) => {
      calls.push({ fn: "readImport", authorization: a });
      return Promise.resolve(imports.get(id) ?? null);
    },
    runRows: async (a, _id, headers, rows, apply) => {
      calls.push({ fn: "runRows", authorization: a, apply, rows, headers });
      if (opts.rows) return await opts.rows(apply, rows);
      return { kind: "result", result: { ok: true, applied: apply, rows_total: rows.length, rows_ok: rows.length, rows_error: 0, errors: [] } };
    },
    claimForApply: (id, personId) => {
      calls.push({ fn: "service.claim" });
      const r = imports.get(id);
      if (!r || r.created_by !== personId || r.status !== "ready") return Promise.resolve(false);
      r.status = "validating";
      return Promise.resolve(true);
    },
    record: (id: string, fields: Bookkeeping, from: ImportStatus[]) => {
      calls.push({ fn: "service.record" });
      const r = imports.get(id);
      if (!r) return Promise.resolve(null);
      if (from.includes(r.status)) Object.assign(r, fields);
      return Promise.resolve({ ...r });
    },
    now: () => new Date("2026-12-23T10:05:00Z"),
    log: (line) => logs.push(line),
  };
  return { deps, imports, calls, logs };
}

const post = (path: string, body: unknown, authorization: string | null = HR) =>
  new Request(`http://localhost/import/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(authorization ? { Authorization: authorization } : {}) },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });

const validateReq = (csv: string, sheet = "people", authorization: string | null = HR) =>
  post("validate", { sheet, file_name: "C:\\Users\\x\\people.csv", csv }, authorization);

async function body(res: Response) {
  return await res.json();
}

// ---- access --------------------------------------------------------------------------------------------

Deno.test("access: no or malformed bearer is 401 and nothing is called", async () => {
  const f = fakes();
  for (const auth of [null, "Basic abc", "Bearer", "Bearer a b"]) {
    const req = new Request("http://localhost/import/validate", {
      method: "POST",
      headers: auth ? { Authorization: auth } : {},
      body: "{}",
    });
    assertEquals((await handle(req, f.deps)).status, 401);
  }
  assertEquals(f.calls.length, 0);
});

Deno.test("access: a token that is not a person's session is 401; a failed check is 503", async () => {
  const f = fakes();
  const res = await handle(validateReq(GOOD, "people", "Bearer stranger"), f.deps);
  assertEquals(res.status, 401);
  assertEquals(f.calls.map((c) => c.fn), ["personOf"]);
  const g = fakes({ personThrows: true });
  assertEquals((await handle(validateReq(GOOD), g.deps)).status, 503);
});

Deno.test("routes and methods: unknown route 404, wrong method 405", async () => {
  const f = fakes();
  assertEquals((await handle(new Request("http://localhost/import/nope", { method: "POST" }), f.deps)).status, 404);
  const res = await handle(new Request("http://localhost/import/validate", { method: "GET" }), f.deps);
  assertEquals([res.status, res.headers.get("Allow")], [405, "POST"]);
  assertEquals((await handle(post("templates", {}), f.deps)).status, 405);
});

Deno.test("body: not JSON, not an object, missing fields, unknown sheet: 400 before any upload", async () => {
  const f = fakes();
  assertEquals((await handle(post("validate", "not json"), f.deps)).status, 400);
  assertEquals((await handle(post("validate", "[1]"), f.deps)).status, 400);
  assertEquals((await handle(post("validate", { sheet: "people", csv: GOOD }), f.deps)).status, 400);
  const res = await handle(post("validate", { sheet: "audit_log", file_name: "a.csv", csv: GOOD }), f.deps);
  assertEquals([res.status, (await body(res)).error], [400, "unknown_sheet"]);
  assertEquals(f.calls.filter((c) => c.fn === "startImport").length, 0);
});

Deno.test("body: too large is 413", async () => {
  const f = fakes();
  const big = "x".repeat(2_000_001);
  assertEquals((await handle(validateReq(big), f.deps)).status, 413);
  const huge = new Request("http://localhost/import/validate", {
    method: "POST",
    headers: { Authorization: HR },
    body: "x".repeat(MAX_BODY_BYTES + 1), // stopped while reading, before JSON parsing
  });
  assertEquals((await handle(huge, f.deps)).status, 413);
  assertEquals(f.calls.filter((c) => c.fn === "startImport").length, 0);
});

// ---- validate --------------------------------------------------------------------------------------------

Deno.test("validate: a good file is checked as the caller (not applied) and recorded ready by the service role", async () => {
  const f = fakes();
  const res = await handle(validateReq(GOOD), f.deps);
  assertEquals(res.status, 200);
  const imp = (await body(res)).import;
  assertEquals([imp.status, imp.rows_total, imp.rows_ok, imp.rows_error, imp.errors], ["ready", 1, 1, 0, []]);
  assertEquals(imp.file_name, "people.csv");
  assertEquals("created_by" in imp, false);
  const run = f.calls.find((c) => c.fn === "runRows")!;
  assertEquals([run.authorization, run.apply], [HR, false]);
  assertEquals(run.headers, ["work_email", "full_name", "role", "unit_code"]);
  assertEquals(run.rows, [{ row: 2, values: ["new.one@kigantoglobal.test", "New One", "employee", "agency"] }]);
  assertEquals(f.calls.map((c) => c.fn), ["personOf", "startImport", "runRows", "service.record"]);
});

Deno.test("validate: one bad row: its row and column come back, status failed", async () => {
  const f = fakes({
    rows: () => ({
      kind: "result",
      result: {
        ok: false, applied: false, rows_total: 2, rows_ok: 1, rows_error: 1,
        errors: [{ row: 3, column: "joined_on", message: "must be a date as YYYY-MM-DD" }],
      },
    }),
  });
  const res = await handle(validateReq(`${GOOD}b@kigantoglobal.test,B,employee,agency\n`), f.deps);
  const imp = (await body(res)).import;
  assertEquals(imp.status, "failed");
  assertEquals(imp.errors, [{ row: 3, column: "joined_on", message: "must be a date as YYYY-MM-DD" }]);
  assertEquals([imp.rows_total, imp.rows_ok, imp.rows_error], [2, 1, 1]);
});

Deno.test("validate: header problems are row 1 and the database is not asked", async () => {
  const f = fakes();
  const res = await handle(validateReq("work_email,work_email,password,\nx,y,z,\n"), f.deps);
  const imp = (await body(res)).import;
  assertEquals(imp.status, "failed");
  assertEquals(imp.errors, [
    { row: 1, column: "work_email", message: "Appears twice in the header." },
    { row: 1, column: "password", message: "Is not a column of the people template." },
    { row: 1, column: null, message: "Column 4 of the header has no name." },
  ]);
  assertEquals(f.calls.some((c) => c.fn === "runRows"), false);
});

Deno.test("validate: damaged CSV, empty file, no rows, too many rows", async () => {
  const cases: [string, unknown][] = [
    [`${HEADER}\n"open`, [{ row: 2, column: null, message: "a quoted value is not closed" }]],
    ["", [{ row: 1, column: null, message: "The file has no header row." }]],
    [`${HEADER}\n,,,\n\n`, [{ row: null, column: null, message: "The file has no rows." }]],
  ];
  for (const [csv, errors] of cases) {
    const f = fakes();
    const imp = (await body(await handle(validateReq(csv), f.deps))).import;
    assertEquals([imp.status, imp.errors], ["failed", errors]);
  }
  const f = fakes();
  const many = HEADER + "\n" + "a@kigantoglobal.test,A,employee,agency\n".repeat(MAX_ROWS + 1);
  const imp = (await body(await handle(validateReq(many), f.deps))).import;
  assertEquals(imp.status, "failed");
  assertEquals(imp.rows_total, MAX_ROWS + 1);
  assert(String(imp.errors[0].message).includes("the limit is 2000"));
});

Deno.test("validate: blank rows are skipped but row numbers stay the spreadsheet's", async () => {
  const f = fakes();
  await handle(validateReq(`${HEADER}\n\n,,,\nnew.one@kigantoglobal.test,New One,employee,agency\n`), f.deps);
  assertEquals(f.calls.find((c) => c.fn === "runRows")!.rows!.map((r) => r.row), [4]);
});

Deno.test("validate: refused uploads: sheet not allowed 403, rate limited 429 with Retry-After", async () => {
  const f = fakes();
  const res = await handle(validateReq(GOOD, "people_costs", FIN), f.deps);
  assertEquals([res.status, (await body(res)).error], [403, "sheet_not_allowed"]);
  assertEquals(f.imports.size, 0);
  const g = fakes({ rateLimited: true });
  const limited = await handle(validateReq(GOOD), g.deps);
  assertEquals([limited.status, limited.headers.get("Retry-After")], [429, "43"]);
  assertEquals((await body(limited)).retry_after_seconds, 43);
  assertEquals(g.calls.some((c) => c.fn === "runRows"), false);
});

Deno.test("validate: a lost answer from the check is recorded failed (nothing was written)", async () => {
  const f = fakes({ rows: () => Promise.reject(new Error("network")) });
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals(imp.status, "failed");
  assert(String(imp.errors[0].message).includes("Nothing was written"));
});

// ---- apply -------------------------------------------------------------------------------------------------

async function readyImport(f: ReturnType<typeof fakes>) {
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals(imp.status, "ready");
  return imp.id as string;
}

Deno.test("apply: re-checks and writes as the caller in one call, then records applied", async () => {
  const f = fakes();
  const id = await readyImport(f);
  f.calls.length = 0;
  const res = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  const imp = (await body(res)).import;
  assertEquals([res.status, imp.status, imp.applied_at, imp.rows_ok], [200, "applied", "2026-12-23T10:05:00.000Z", 1]);
  assertEquals(f.calls.map((c) => c.fn), ["personOf", "readImport", "service.claim", "runRows", "service.record"]);
  const run = f.calls.find((c) => c.fn === "runRows")!;
  assertEquals([run.authorization, run.apply], [HR, true]);
});

Deno.test("apply: the stored status is never taken as proof: a forged or stale state is refused, ready is re-checked", async () => {
  for (const status of ["validating", "failed", "applied", "cancelled"] as ImportStatus[]) {
    const f = fakes();
    const id = await readyImport(f);
    f.imports.get(id)!.status = status;
    f.imports.get(id)!.rows_ok = 999;
    const res = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
    assertEquals([res.status, (await body(res)).error], [409, "import_not_ready"]);
    assertEquals(f.calls.filter((c) => c.fn === "runRows").length, 1); // the validate only
  }
  // ready with forged counts: every row is checked again, and the counts come from the database
  const f = fakes({
    rows: (apply) => ({
      kind: "result",
      result: apply
        ? { ok: false, applied: false, rows_total: 1, rows_ok: 0, rows_error: 1, errors: [{ row: 2, column: "role", message: "people.role team_lead: needs the Founder or the Business Head (docs/04 §7)" }] }
        : { ok: true, applied: false, rows_total: 1, rows_ok: 1, rows_error: 0, errors: [] },
    }),
  });
  const id = await readyImport(f);
  Object.assign(f.imports.get(id)!, { rows_ok: 999, rows_error: 0 });
  const imp = (await body(await handle(post("apply", { import_id: id, csv: GOOD }), f.deps))).import;
  assertEquals([imp.status, imp.rows_ok, imp.rows_error, imp.errors[0].column], ["failed", 0, 1, "role"]);
});

Deno.test("apply: someone else's import 403, unknown 404, bad id 400; a lost claim race is 409", async () => {
  const f = fakes();
  const id = await readyImport(f);
  assertEquals((await handle(post("apply", { import_id: id, csv: GOOD }, FIN), f.deps)).status, 403);
  assertEquals((await handle(post("apply", { import_id: ID.replace("1", "9"), csv: GOOD }), f.deps)).status, 404);
  assertEquals((await handle(post("apply", { import_id: "x", csv: GOOD }), f.deps)).status, 400);
  const g = fakes();
  const gid = await readyImport(g);
  g.deps.claimForApply = () => Promise.resolve(false);
  assertEquals((await handle(post("apply", { import_id: gid, csv: GOOD }), g.deps)).status, 409);
  assertEquals(g.calls.filter((c) => c.fn === "runRows").length, 1);
});

Deno.test("apply: a damaged re-sent file fails the import and the database is not asked", async () => {
  const f = fakes();
  const id = await readyImport(f);
  const imp = (await body(await handle(post("apply", { import_id: id, csv: "role\n\"x" }), f.deps))).import;
  assertEquals(imp.status, "failed");
  assertEquals(f.calls.filter((c) => c.fn === "runRows").length, 1);
});

Deno.test("apply: a database error means rolled back: failed; no answer means unknown: 502, still validating", async () => {
  const f = fakes({ rows: (apply) => apply ? { kind: "db_error", code: "57014" } : { kind: "result", result: { ok: true, rows_total: 1, rows_ok: 1, rows_error: 0, errors: [] } } });
  const id = await readyImport(f);
  const imp = (await body(await handle(post("apply", { import_id: id, csv: GOOD }), f.deps))).import;
  assertEquals(imp.status, "failed");
  assert(String(imp.errors[0].message).includes("57014"));

  let first = true;
  const g = fakes({
    rows: () => {
      if (first) { first = false; return { kind: "result", result: { ok: true, rows_total: 1, rows_ok: 1, rows_error: 0, errors: [] } }; }
      return Promise.reject(new Error("timeout"));
    },
  });
  const gid = await readyImport(g);
  const res = await handle(post("apply", { import_id: gid, csv: GOOD }), g.deps);
  const b = await body(res);
  assertEquals([res.status, b.error, b.import.status], [502, "outcome_unknown", "validating"]);
  // and it cannot be applied again until someone looks
  assertEquals((await handle(post("apply", { import_id: gid, csv: GOOD }), g.deps)).status, 409);
});

Deno.test("apply: applied wins over a cancel made while the rows were being written", async () => {
  const f = fakes();
  const id = await readyImport(f);
  f.deps.runRows = (_a, rid, _h, rows, apply) => {
    f.imports.get(rid)!.status = "cancelled"; // the uploader cancelled meanwhile
    return Promise.resolve({ kind: "result", result: { ok: true, applied: apply, rows_total: rows.length, rows_ok: rows.length, rows_error: 0, errors: [] } });
  };
  const imp = (await body(await handle(post("apply", { import_id: id, csv: GOOD }), f.deps))).import;
  assertEquals(imp.status, "applied");
});

// ---- the service role writes bookkeeping only; target rows go with the caller's JWT ----------------------

Deno.test("rights: every runRows and startImport call carries the caller's own token", async () => {
  const f = fakes();
  const id = await readyImport(f);
  await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  for (const c of f.calls.filter((c) => ["runRows", "startImport", "readImport", "personOf"].includes(c.fn))) {
    assertEquals(c.authorization, HR);
  }
});

Deno.test("outcome: built from the database's answer only; reasons become a whole-file problem", () => {
  const ok: RowsResult = { ok: true, applied: true, rows_total: 3, rows_ok: 3, rows_error: 0, errors: [] };
  assertEquals(outcome({ kind: "result", result: ok }, 3, true).status, "applied");
  assertEquals(outcome({ kind: "result", result: ok }, 3, false).status, "ready");
  assertEquals(outcome({ kind: "result", result: { ...ok, applied: false } }, 3, true).status, "failed");
  const refused = outcome({ kind: "result", result: { ok: false, reason: "sheet_not_allowed" } }, 3, false);
  assertEquals([refused.status, refused.errors], ["failed", [{ row: null, column: null, message: "Your role may not load this sheet." }]]);
  const odd = outcome({ kind: "result", result: { ok: true, rows_total: -1, rows_ok: 1.5 } as RowsResult }, 4, false);
  assertEquals([odd.rows_total, odd.rows_ok], [4, 0]);
});

// ---- templates, logging, helpers -------------------------------------------------------------------------

Deno.test("templates: 41 sheets in load order; may_upload follows the caller's role", async () => {
  const f = fakes();
  const res = await handle(new Request("http://localhost/import/templates", { headers: { Authorization: FIN } }), f.deps);
  const b = await body(res);
  assertEquals(b.sheets.length, 41);
  assertEquals(b.sheets[0].sheet, "business_units");
  assertEquals(b.sheets.filter((s: { may_upload: boolean }) => s.may_upload).map((s: { sheet: string }) => s.sheet), ["invoices", "payments"]);
});

Deno.test("logs: one line per request, no token, email or file content", async () => {
  const f = fakes();
  const id = await readyImport(f);
  await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  const all = f.logs.join("\n");
  for (const secret of ["hr-token", "kigantoglobal", "New One"]) assertEquals(all.includes(secret), false);
  assertEquals(f.logs, ["[import] validate people: ready (1 rows, 0 with problems)", "[import] apply people: applied (1 rows, 0 with problems)"]);
});

Deno.test("cleanFileName: last segment, no control characters, length limit", () => {
  assertEquals(cleanFileName("C:\\a\\b/people.csv"), "people.csv");
  assertEquals(cleanFileName(" pe\u0000ople.csv "), "people.csv");
  assertEquals(cleanFileName("x".repeat(201)), null);
  assertEquals(cleanFileName(""), null);
  assertEquals(cleanFileName(7), null);
});

Deno.test("withRetry: three tries with backoff, then the last error", async () => {
  const waits: number[] = [];
  let n = 0;
  const sleep = (ms: number) => { waits.push(ms); return Promise.resolve(); };
  assertEquals(await withRetry(() => (++n < 3 ? Promise.reject(new Error("x")) : Promise.resolve("ok")), { sleep }), "ok");
  assertEquals(waits, [500, 1000]);
  let threw = false;
  try {
    await withRetry(() => Promise.reject(new Error("always")), { sleep, tries: 2 });
  } catch (e) {
    threw = (e as Error).message === "always";
  }
  assert(threw);
});
