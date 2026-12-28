// handler.ts in mock mode: fake deps stand in for the database. No network, no files.
// The fakes keep a small imports table and record which client (caller or service role) did what, so
// the tests can show that target rows only ever go through the caller's JWT and the service role only
// writes bookkeeping. The fake import_rows does what the SQL does around the rows: one check per
// upload, an apply only of a ready upload with the checked file, and its outcome recorded in its own
// "transaction" (a run that throws or returns db_error records nothing).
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
  maxRowsFor,
  offers,
  readFile,
  SHEET_MAX_ROWS,
  SHEETS_BY_ROLE,
  refusal,
  type RowsCall,
  type RowsResult,
  withRetry,
} from "./handler.ts";
import { TEMPLATES } from "./templates.ts";

const HR = "Bearer hr-token";
const FIN = "Bearer fin-token";
const AM = "Bearer am-token";
const EMP = "Bearer emp-token";
const PEOPLE = {
  [HR]: { id: "a0000000-0000-4000-8000-000000000011", role: "hr" },
  [FIN]: { id: "a0000000-0000-4000-8000-000000000013", role: "finance" },
  [AM]: { id: "a0000000-0000-4000-8000-000000000008", role: "account_manager" },
  [EMP]: { id: "a0000000-0000-4000-8000-000000000010", role: "employee" },
};
const ALLOWED: Record<string, string[]> = {
  hr: ["people", "people_private", "people_costs", "holidays"],
  finance: ["invoices", "payments", "people_costs"],
  account_manager: ["brands", "brand_members"],
};
const APPLIED_AT = "2026-12-23T10:05:00.000Z";
const fine = (rows: number, applied = false): RowsCall => ({ kind: "result", result: { ok: true, applied, rows_total: rows, rows_ok: rows, rows_error: 0, errors: [] } });
const ID = "b0000000-0000-4000-8000-000000000001";
const HEADER = "work_email,full_name,role,unit_code";
const GOOD = `${HEADER}\nnew.one@kigantoglobal.test,New One,employee,agency\n`;
const BRAND_MEMBERS = "brand_slug,person_work_email\ndemo-foods,jai.test@kigantoglobal.test\n";

type Call = { fn: string; authorization?: string; apply?: boolean; rows?: CsvRow[]; headers?: string[]; createdBy?: string };

function fakes(opts: {
  rows?: (apply: boolean, rows: CsvRow[]) => RowsCall | Promise<RowsCall>;
  rateLimited?: boolean;
  personThrows?: boolean;
} = {}) {
  const imports = new Map<string, ImportRow>();
  const files = new Map<string, string>(); // file_sha256: the checked file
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
    runRows: async (a, id, headers, rows, apply) => {
      calls.push({ fn: "runRows", authorization: a, apply, rows, headers });
      const r = imports.get(id);
      const file = JSON.stringify([headers, rows]);
      if (r) {
        const open = apply ? r.status === "ready" : r.status === "validating" && r.rows_total === null;
        if (!open) return { kind: "result", result: { ok: false, reason: "import_not_open", status: r.status } };
        if (apply && files.get(id) !== file) return { kind: "result", result: { ok: false, reason: "file_changed" } };
      }
      const call: RowsCall = opts.rows
        ? await opts.rows(apply, rows)
        : { kind: "result", result: { ok: true, applied: apply, rows_total: rows.length, rows_ok: rows.length, rows_error: 0, errors: [] } };
      if (r && call.kind === "result" && call.result.reason === undefined) {
        const res = call.result;
        const status: ImportStatus = apply
          ? (res.applied ? "applied" : "failed")
          : (res.ok && (res.rows_error ?? 0) === 0 ? "ready" : "failed");
        Object.assign(r, {
          status, rows_total: res.rows_total, rows_ok: res.rows_ok, rows_error: res.rows_error, errors: res.errors ?? [],
          applied_at: status === "applied" ? APPLIED_AT : r.applied_at,
        });
        if (!apply) files.set(id, file);
      }
      return call;
    },
    record: (id: string, fields: Bookkeeping, from: ImportStatus[]) => {
      calls.push({ fn: "service.record" });
      const r = imports.get(id);
      if (!r) return Promise.resolve(null);
      if (from.includes(r.status) && !(r.status === "validating" && r.rows_total !== null)) Object.assign(r, fields);
      return Promise.resolve({ ...r });
    },
    settle: (id: string, createdBy: string) => {
      calls.push({ fn: "service.settle", createdBy });
      const r = imports.get(id);
      // as index.ts: filtered by id and created_by (security I-7)
      return Promise.resolve(r && r.created_by === createdBy ? { ...r } : null);
    },
    log: (line) => logs.push(line),
  };
  return { deps, imports, files, calls, logs };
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

Deno.test("validate: a good file is checked as the caller (not applied); import_rows records it ready, read back as the caller", async () => {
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
  assertEquals(f.calls.map((c) => c.fn), ["personOf", "startImport", "runRows", "readImport"]);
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
  const res = await handle(validateReq("work_email,work_email,password,\nx,y,z,\n\nx,y,z,w\n"), f.deps);
  const imp = (await body(res)).import;
  assertEquals(imp.status, "failed");
  assertEquals(imp.errors, [
    { row: 1, column: "work_email", message: "Appears twice in the header." },
    { row: 1, column: "password", message: "Is not a column of the people template. Take the first row of the template as it is." },
    { row: 1, column: null, message: "Column 4 of the header has no name, and row 4 has a value in it." },
  ]);
  assertEquals(f.calls.some((c) => c.fn === "runRows"), false);
});

Deno.test("validate: a file as a spreadsheet really saves it (P5 go-live)", async () => {
  // A byte-order mark, names in capitals and with spaces, empty columns at the end and inside, empty lines, no-break spaces
  // and accents written in two parts: the database gets the plain table, with the rows of the spreadsheet.
  const table = [["Work Email", "FULL NAME", "", "Role", "unit-code", ""], ["\u00a0a@kigantoglobal.test ", "Rene\u0301e\u00a0Roy", "", " employee", "agency", ""], ["", "", "", "", "", ""], [
    "b@kigantoglobal.test", "आशा रावत", "", "employee", "agency\u200b", "",
  ]];
  const want = [
    { row: 2, values: ["a@kigantoglobal.test", "Renée Roy", "employee", "agency"] },
    { row: 4, values: ["b@kigantoglobal.test", "आशा रावत", "employee", "agency"] },
  ];
  for (const by of [",", ";", "\t"]) {
    const f = fakes();
    await handle(validateReq("\uFEFF" + table.map((r) => r.join(by)).join("\r\n") + "\r\n\r\n"), f.deps);
    const run = f.calls.find((c) => c.fn === "runRows")!;
    assertEquals([run.headers, run.rows], [["work_email", "full_name", "role", "unit_code"], want]);
  }
  // Semicolons separate, so a list and a comma inside a value stay whole.
  const f = fakes();
  await handle(validateReq('work_email;full_name;role;working_days\na@kigantoglobal.test;"Roy, Asha";employee;"1;2;3"\n'), f.deps);
  assertEquals(f.calls.find((c) => c.fn === "runRows")!.rows, [{ row: 2, values: ["a@kigantoglobal.test", "Roy, Asha", "employee", "1;2;3"] }]);
});

Deno.test("validate: a workbook, or letters that were lost, is said once and in words (P5 go-live)", async () => {
  for (const [csv, says] of [
    ["PK\u0003\u0004\u0014\u0000", "Excel workbook"],
    [`${HEADER}\na@kigantoglobal.test,Ren\uFFFDe,employee,agency\n`, "UTF-8"],
    ["\uFFFD\uFFFDw\u0000o\u0000r\u0000k\u0000", "UTF-8"], // "Unicode text" of Excel: UTF-16
  ]) {
    const f = fakes();
    const imp = (await body(await handle(validateReq(csv), f.deps))).import;
    assertEquals([imp.status, imp.errors.length, imp.errors[0].message.includes(says)], ["failed", 1, true]);
    assertEquals(f.calls.some((c) => c.fn === "runRows"), false);
  }
});

Deno.test("a connected Google Sheet saved as a file: the panel's own two columns are left out (P5 sheets)", () => {
  const read = readFile("holidays", "day,panel_state,name,panel_id\n2031-03-04,Saved,All day,d0000000-0000-4000-8000-000000000001\n");
  assertEquals(read, { ok: true, headers: ["day", "name"], rows: [{ row: 2, values: ["2031-03-04", "All day"] }] });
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
  // The people sheet has its own lower limit (P1-T23, P1-T20 L-4): 150 rows pass the file check, 151 do not.
  const people = (n: number) => HEADER + "\n" + "a@kigantoglobal.test,A,employee,agency\n".repeat(n);
  const f = fakes();
  const imp = (await body(await handle(validateReq(people(151)), f.deps))).import;
  assertEquals(imp.status, "failed");
  assertEquals(imp.rows_total, 151);
  assertEquals(imp.errors[0].message, "The file has 151 rows; the limit is 150 for the people sheet. Split it into smaller files.");
  assertEquals(f.calls.some((c) => c.fn === "runRows"), false);
  const atLimit = fakes();
  await handle(validateReq(people(150)), atLimit.deps);
  assertEquals(atLimit.calls.find((c) => c.fn === "runRows")!.rows!.length, 150);
  assertEquals(maxRowsFor("people"), 150);
  assertEquals(maxRowsFor("invoices"), MAX_ROWS);
  assert(SHEET_MAX_ROWS.people <= MAX_ROWS);
  // Other sheets keep the general limit.
  const invoices = "brand_slug,number\n" + "demo-foods,INV-1\n".repeat(MAX_ROWS + 1);
  const read = readFile("invoices", invoices);
  assert(!read.ok && read.problems.some((p) => p.message === `The file has ${MAX_ROWS + 1} rows; the limit is ${MAX_ROWS}. Split it into smaller files.`));
});

Deno.test("validate: blank rows are skipped but row numbers stay the spreadsheet's", async () => {
  const f = fakes();
  await handle(validateReq(`${HEADER}\n\n,,,\nnew.one@kigantoglobal.test,New One,employee,agency\n`), f.deps);
  assertEquals(f.calls.find((c) => c.fn === "runRows")!.rows!.map((r) => r.row), [4]);
});

Deno.test("validate: refused uploads: sheet not allowed 403, rate limited 429 with Retry-After", async () => {
  const f = fakes();
  const res = await handle(validateReq(GOOD, "people", FIN), f.deps);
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

Deno.test("validate: a check that committed but whose answer was lost keeps the outcome it recorded", async () => {
  const f = fakes();
  const run = f.deps.runRows;
  f.deps.runRows = async (...args) => {
    await run(...args); // committed and recorded ready
    throw new Error("network");
  };
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals([imp.status, imp.rows_ok, imp.errors], ["ready", 1, []]);
});

Deno.test("validate: a database error or a refused run records failed through the service role", async () => {
  const f = fakes({ rows: () => ({ kind: "db_error", code: "57014" }) });
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals(imp.status, "failed");
  assert(String(imp.errors[0].message).includes("57014"));
  assertEquals(f.calls.at(-1)!.fn, "service.record");
  const g = fakes({ rows: () => ({ kind: "result", result: { ok: false, reason: "busy" } }) });
  const busy = (await body(await handle(validateReq(GOOD), g.deps))).import;
  assertEquals([busy.status, busy.errors[0].message], ["failed", "Another import of yours was running. Upload the file again when it has finished."]);
});

Deno.test("file_too_large from import_rows (over 4 MiB as sent, P1-T07): a check records failed, an apply answers 413", async () => {
  const f = fakes({ rows: () => ({ kind: "result", result: { ok: false, reason: "file_too_large" } }) });
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals([imp.status, imp.errors[0].message], ["failed", "The file is too large for one import. Split it into smaller files."]);
  const g = fakes();
  const id = await readyImport(g);
  g.deps.runRows = () => Promise.resolve({ kind: "result", result: { ok: false, reason: "file_too_large" } });
  const res = await handle(post("apply", { import_id: id, csv: GOOD }), g.deps);
  assertEquals([res.status, (await body(res)).error], [413, "file_too_large"]);
});

// ---- apply -------------------------------------------------------------------------------------------------

async function readyImport(f: ReturnType<typeof fakes>) {
  const imp = (await body(await handle(validateReq(GOOD), f.deps))).import;
  assertEquals(imp.status, "ready");
  return imp.id as string;
}

Deno.test("apply: re-checks and writes as the caller in one call; import_rows records applied in the same transaction", async () => {
  const f = fakes();
  const id = await readyImport(f);
  f.calls.length = 0;
  const res = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  const imp = (await body(res)).import;
  assertEquals([res.status, imp.status, imp.applied_at, imp.rows_ok], [200, "applied", APPLIED_AT, 1]);
  assertEquals(f.calls.map((c) => c.fn), ["personOf", "readImport", "runRows", "readImport"]);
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

Deno.test("apply: someone else's import 403, unknown 404, bad id 400", async () => {
  const f = fakes();
  const id = await readyImport(f);
  assertEquals((await handle(post("apply", { import_id: id, csv: GOOD }, FIN), f.deps)).status, 403);
  assertEquals((await handle(post("apply", { import_id: ID.replace("1", "9"), csv: GOOD }), f.deps)).status, 404);
  assertEquals((await handle(post("apply", { import_id: "x", csv: GOOD }), f.deps)).status, 400);
});

Deno.test("apply: refusals from import_rows: busy 409 import_busy, raced 409 import_not_ready, nothing recorded", async () => {
  const f = fakes();
  const id = await readyImport(f);
  f.deps.runRows = () => Promise.resolve({ kind: "result", result: { ok: false, reason: "busy" } });
  const busy = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  assertEquals([busy.status, (await body(busy)).error, f.imports.get(id)!.status], [409, "import_busy", "ready"]);
  f.deps.runRows = () => Promise.resolve({ kind: "result", result: { ok: false, reason: "import_not_open", status: "applied" } });
  const raced = await body(await handle(post("apply", { import_id: id, csv: GOOD }), f.deps));
  assertEquals([raced.error, raced.status], ["import_not_ready", "applied"]);
  assertEquals(f.calls.some((c) => c.fn.startsWith("service.")), false);
});

Deno.test("apply: re-sending an applied import is 409 and nothing runs", async () => {
  const f = fakes();
  const id = await readyImport(f);
  assertEquals((await handle(post("apply", { import_id: id, csv: GOOD }), f.deps)).status, 200);
  const again = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  const b = await body(again);
  assertEquals([again.status, b.error, b.status], [409, "import_not_ready", "applied"]);
  assertEquals(f.calls.filter((c) => c.fn === "runRows").length, 2);
});

Deno.test("apply: a file other than the checked one is 409 file_changed; the import stays ready", async () => {
  const f = fakes();
  const id = await readyImport(f);
  // damaged: never reaches the database
  const damaged = await handle(post("apply", { import_id: id, csv: "role\n\"x" }), f.deps);
  assertEquals([damaged.status, (await body(damaged)).error], [409, "file_changed"]);
  assertEquals(f.calls.filter((c) => c.fn === "runRows").length, 1);
  // a valid file with another row: import_rows compares it with the checked file's hash
  const other = await handle(post("apply", { import_id: id, csv: `${HEADER}\nother@kigantoglobal.test,Other,employee,agency\n` }), f.deps);
  assertEquals([other.status, (await body(other)).error, f.imports.get(id)!.status], [409, "file_changed", "ready"]);
  // the checked file still applies
  assertEquals((await body(await handle(post("apply", { import_id: id, csv: GOOD }), f.deps))).import.status, "applied");
});

Deno.test("apply: a database error rolled everything back: 502 apply_not_finished, still ready, apply again works", async () => {
  let fail = true;
  const f = fakes({ rows: (apply, rows) => (apply && fail ? { kind: "db_error", code: "57014" } : fine(rows.length, apply)) });
  const id = await readyImport(f);
  const res = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  const b = await body(res);
  assertEquals([res.status, b.error, b.import.status], [502, "apply_not_finished", "ready"]);
  assert(String(b.message).includes("57014"));
  fail = false;
  const again = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  assertEquals([again.status, (await body(again)).import.status], [200, "applied"]);
});

Deno.test("apply: a lost answer is settled from the database: applied 200, rolled back 502 apply_not_finished, unreadable 502 outcome_unknown", async () => {
  // committed (recorded applied), then the answer was lost
  const f = fakes();
  const id = await readyImport(f);
  const run = f.deps.runRows;
  f.deps.runRows = async (...args) => {
    await run(...args);
    throw new Error("timeout");
  };
  const done = await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  assertEquals([done.status, (await body(done)).import.status], [200, "applied"]);
  assertEquals(f.calls.at(-1)!.fn, "service.settle");
  // the service-role read-back names the uploader too (P1-T18 security I-7)
  assertEquals(f.calls.at(-1)!.createdBy, f.imports.get(id)!.created_by);
  // rolled back (nothing recorded), then the answer was lost
  const g = fakes();
  const gid = await readyImport(g);
  g.deps.runRows = () => Promise.reject(new Error("timeout"));
  const lost = await handle(post("apply", { import_id: gid, csv: GOOD }), g.deps);
  const lb = await body(lost);
  assertEquals([lost.status, lb.error, lb.import.status], [502, "apply_not_finished", "ready"]);
  // and the read-back itself fails
  g.deps.settle = () => Promise.reject(new Error("down"));
  const unknown = await handle(post("apply", { import_id: gid, csv: GOOD }), g.deps);
  const ub = await body(unknown);
  assertEquals([unknown.status, ub.error, ub.import], [502, "outcome_unknown", null]);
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

Deno.test("refusal: built from the database's answer only; reasons become a whole-file problem", () => {
  const refused = refusal({ kind: "result", result: { ok: false, reason: "sheet_not_allowed" } }, 3);
  assertEquals([refused.status, refused.rows_total, refused.errors], ["failed", 3, [{ row: null, column: null, message: "Your role may not load this sheet." }]]);
  assertEquals(refusal({ kind: "result", result: { ok: false, reason: "import_not_open" } }, 1).errors![0].message, "The import was cancelled.");
  assertEquals(refusal({ kind: "result", result: { ok: false, reason: "who_knows" } }, 1).errors![0].message, "The import could not be run.");
  assert(String(refusal({ kind: "db_error", code: "57014" }, 2).errors![0].message).includes("57014"));
});

Deno.test("rights: a successful check and apply never use the service role", async () => {
  const f = fakes();
  const id = await readyImport(f);
  await handle(post("apply", { import_id: id, csv: GOOD }), f.deps);
  assertEquals(f.calls.filter((c) => c.fn.startsWith("service.")), []);
});

// ---- templates, logging, helpers -------------------------------------------------------------------------

Deno.test("templates: 41 sheets in load order; may_upload follows the caller's role", async () => {
  const f = fakes();
  const mayUpload = async (authorization: string) => {
    const b = await body(await handle(new Request("http://localhost/import/templates", { headers: { Authorization: authorization } }), f.deps));
    assertEquals(b.sheets.length, 41);
    assertEquals(b.sheets[0].sheet, "business_units");
    return b.sheets.filter((s: { may_upload: boolean }) => s.may_upload).map((s: { sheet: string }) => s.sheet);
  };
  assertEquals(await mayUpload(FIN), ["people_costs", "invoices", "payments"]);
  assertEquals(await mayUpload(HR), ["holidays", "people", "people_private", "people_costs"]);
  // The Account Manager adds no brand, so only the members are offered (docs/04 §3 note 3); an employee gets none.
  assertEquals(await mayUpload(AM), ["brand_members"]);
  assertEquals(await mayUpload(EMP), []);
});

Deno.test("a money column named without _inr is refused in every template, and the message has the right name", () => {
  let money = 0;
  for (const [sheet, t] of Object.entries(TEMPLATES)) {
    for (const column of t.columns.filter((c) => c.endsWith("_inr"))) {
      money += 1;
      const bare = column.replace(/_inr$/, "");
      const file = readFile(sheet, `${t.columns.map((c) => (c === column ? bare : c)).join(",")}\n1\n`);
      assertEquals(file, {
        ok: false,
        rows_total: 1,
        problems: [{ row: 1, column: bare, message: `Holds money: name the column ${column} and give rupees, e.g. 35000.50.` }],
      });
    }
  }
  assertEquals(money, 19);
});

Deno.test("SHEETS_BY_ROLE mirrors private.import_may_load: P1-T24 brand sheets for the leads and heads, all but people_private for the Founder and the Business Head (P2-T11)", () => {
  const brand = ["brands", "brand_members"];
  const { founder, business_head, ...rest } = SHEETS_BY_ROLE;
  assertEquals(founder.length, 40);
  assertEquals(founder.includes("people_private"), false);
  assertEquals(founder.includes("invoices"), true);
  assertEquals(business_head, founder);
  assertEquals(JSON.parse(JSON.stringify(rest)), {
    portal_admin: "all",
    finance: ["invoices", "payments", "people_costs"],
    hr: ["people", "people_private", "people_costs", "holidays"],
    digital_marketing_head: brand,
    operations_head: brand,
    sales_head: [...brand, "contracts", "contract_services"],
    account_manager: brand,
    team_lead: brand,
  });
  for (const role of ["sales_exec", "sales_ops", "employee", "talent"]) assertEquals(Object.hasOwn(SHEETS_BY_ROLE, role), false);
});

Deno.test("offers: nobody is offered a sheet whose rows are always refused for them (docs/04 §3 notes 2 and 3)", () => {
  const offered = (role: string) => Object.keys(TEMPLATES).filter((sheet) => offers(role, sheet)).sort();
  assertEquals(offered("portal_admin"), ["allowed_email_domains", "business_units", "departments", "sectors", "services"]);
  for (const role of ["account_manager", "digital_marketing_head", "operations_head", "team_lead"]) assertEquals(offered(role), ["brand_members"]);
  assertEquals(offered("founder"), Object.keys(TEMPLATES).filter((s) => s !== "people_private").sort());
  assertEquals(offered("sales_head"), ["brand_members", "brands", "contract_services", "contracts"]);
  assertEquals(offered("business_head"), offered("founder"));
  assertEquals(offered("finance"), ["invoices", "payments", "people_costs"]);
  assertEquals(offered("employee"), []);
  assertEquals(offers(null, "brands"), false);
});

Deno.test("validate: an Account Manager's brand_members.csv goes to import_start and import_rows with the AM's own token", async () => {
  const f = fakes();
  const res = await handle(post("validate", { sheet: "brand_members", file_name: "brand_members.csv", csv: BRAND_MEMBERS }, AM), f.deps);
  assertEquals(res.status, 200);
  assertEquals(f.calls.filter((c) => c.fn === "startImport" || c.fn === "runRows").map((c) => `${c.fn} ${c.authorization}`), [`startImport ${AM}`, `runRows ${AM}`]);
  const refused = await handle(post("validate", { sheet: "people", file_name: "people.csv", csv: GOOD }, AM), f.deps);
  assertEquals(refused.status, 403);
  assertEquals((await body(refused)).error, "sheet_not_allowed");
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
