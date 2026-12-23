// import (P1-T18, docs/07 §3 "Import"): CSV imports from the templates in templates/import.
//
//   POST …/import/validate  {sheet, file_name, csv}   records the upload and checks every row
//   POST …/import/apply     {import_id, csv}          checks every row again and writes them all, in
//                                                     one transaction, or nothing
//   GET  …/import/templates                           the templates and which ones the caller may load
//
// Rights. Every call that reads or writes business data goes to the database with the caller's own JWT
// (deps marked "as the caller"), so RLS and the P1-T03/P1-T04 guards judge every row:
//   * public.import_start records the upload; imports_insert decides who may load which sheet (Portal
//     Admin any, Finance invoices and payments, HR people and people_private) and it applies the
//     per-person rate limit (12 uploads per 10 minutes, docs/07 §7);
//   * public.import_rows converts each row (references among the rows the caller can see, rupees to
//     paise exactly) and inserts it as the caller, each row in a savepoint; unless this is an apply and
//     every row passed, it undoes everything.
// The service role is used for the imports bookkeeping only (status, rows_*, errors, applied_at), which
// a signed-in caller cannot write (P1-T04 security R2-L3, trigger imports_bookkeeping): claimForApply and
// record. Apply never trusts the stored status or counts: it needs status ready (which only this function
// writes), then claims the import and re-checks every row of the file it is sent.
//
// Pure module: no Deno globals and no network, so the tests drive it with fakes (mock mode). index.ts
// wires the real Supabase clients.

import { type CsvRecord, isBlank, parseCsv } from "./csv.ts";
import { TEMPLATES } from "./templates.ts";

export const MAX_ROWS = 2000;
export const MAX_CSV_CHARS = 2_000_000;
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_NAME = 200;

/** Who may load which sheet: the same rule as RLS imports_insert (docs/04 §3). Shown, not enforced here. */
export const SHEETS_BY_ROLE: Readonly<Record<string, readonly string[] | "all">> = {
  portal_admin: "all",
  finance: ["invoices", "payments"],
  hr: ["people", "people_private"],
};

export type ImportStatus = "validating" | "ready" | "applied" | "failed" | "cancelled";
export type Problem = { row: number | null; column: string | null; message: string };

export type ImportRow = {
  id: string;
  sheet: string;
  file_name: string;
  status: ImportStatus;
  rows_total: number | null;
  rows_ok: number | null;
  rows_error: number | null;
  errors: Problem[] | null;
  applied_at: string | null;
  created_at: string;
  created_by: string | null;
};

export type StartResult =
  | { ok: true; import_id: string }
  | { ok: false; reason: string; retry_after_seconds?: number };

/** What public.import_rows returns. */
export type RowsResult = {
  ok: boolean;
  applied?: boolean;
  reason?: string;
  status?: string;
  rows_total?: number;
  rows_ok?: number;
  rows_error?: number;
  errors?: Problem[];
};

/** A database answer: the function's result, or an error PostgREST reported (the transaction rolled back). */
export type RowsCall = { kind: "result"; result: RowsResult } | { kind: "db_error"; code: string };

export type Bookkeeping = {
  status: ImportStatus;
  rows_total: number | null;
  rows_ok: number | null;
  rows_error: number | null;
  errors: Problem[] | null;
  applied_at?: string | null;
};

export type CsvRow = { row: number; values: string[] };

export interface Deps {
  /** As the caller: public.current_person_id(), or null for a bad, expired or ended session. Throws when the check cannot run. */
  personOf(authorization: string): Promise<string | null>;
  /** As the caller: public.my_role(). */
  roleOf(authorization: string): Promise<string | null>;
  /** As the caller: public.import_start(sheet, file_name). */
  startImport(authorization: string, sheet: string, fileName: string): Promise<StartResult>;
  /** As the caller: the imports row, through RLS (the uploader, Founder, Business Head, Portal Admin). */
  readImport(authorization: string, id: string): Promise<ImportRow | null>;
  /**
   * As the caller: public.import_rows. One attempt (an apply is not idempotent). Throws when no answer
   * came back (network, timeout): then the outcome of an apply is unknown.
   */
  runRows(authorization: string, id: string, headers: string[], rows: CsvRow[], apply: boolean): Promise<RowsCall>;
  /** Service role, bookkeeping only: ready -> validating for this uploader; false when not ready. */
  claimForApply(id: string, personId: string): Promise<boolean>;
  /** Service role, bookkeeping only: writes the fields when the status is one of `from`; returns the row as stored. */
  record(id: string, fields: Bookkeeping, from: ImportStatus[]): Promise<ImportRow | null>;
  now(): Date;
  /** One line, no tokens, emails, file contents or request bodies. */
  log(line: string): void;
}

export async function handle(req: Request, deps: Deps): Promise<Response> {
  const route = routeOf(new URL(req.url).pathname);
  if (route === null) return json(404, { error: "not_found", message: "Unknown import route." });
  const method = route === "templates" ? "GET" : "POST";
  if (req.method !== method) {
    return json(405, { error: "method_not_allowed", message: `Use ${method}.` }, { Allow: method });
  }

  const authorization = bearer(req);
  if (authorization === null) return unauthorized();
  let me: string | null;
  try {
    me = await deps.personOf(authorization);
  } catch {
    deps.log(`[import] ${route}: caller check failed`);
    return json(503, { error: "try_again", message: "The check of your session did not finish. Try again." });
  }
  if (me === null) return unauthorized();

  try {
    if (route === "templates") return await templates(authorization, deps);
    const body = await readJson(req);
    if (!body.ok) return body.response;
    return route === "validate"
      ? await validate(authorization, body.value, deps)
      : await apply(authorization, me, body.value, deps);
  } catch {
    deps.log(`[import] ${route}: failed`);
    return json(500, { error: "internal", message: "The import failed. Nothing was written. Try again." });
  }
}

// ---- routes --------------------------------------------------------------------------------------------

async function templates(authorization: string, deps: Deps): Promise<Response> {
  const role = await deps.roleOf(authorization);
  const allowed = (role && SHEETS_BY_ROLE[role]) || [];
  const sheets = Object.entries(TEMPLATES)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([sheet, t]) => ({
      sheet,
      order: t.order,
      columns: t.columns,
      may_upload: allowed === "all" || allowed.includes(sheet),
    }));
  return json(200, { sheets, max_rows: MAX_ROWS, max_csv_chars: MAX_CSV_CHARS });
}

async function validate(authorization: string, body: Record<string, unknown>, deps: Deps): Promise<Response> {
  const sheet = body.sheet;
  const csv = body.csv;
  const fileName = cleanFileName(body.file_name);
  if (typeof sheet !== "string" || typeof csv !== "string" || fileName === null) {
    return badRequest("Send sheet, file_name and csv as text.");
  }
  if (!Object.hasOwn(TEMPLATES, sheet)) {
    return json(400, { error: "unknown_sheet", message: "This is not one of the import templates." });
  }
  if (csv.length > MAX_CSV_CHARS) return fileTooLarge();

  const started = await deps.startImport(authorization, sheet, fileName);
  if (!started.ok) return refusedStart(started);
  const id = started.import_id;

  const file = readFile(sheet, csv);
  if (!file.ok) {
    return recorded(deps, id, failed(file.rows_total, 0, 0, file.problems), ["validating"], `validate ${sheet}`);
  }

  let call: RowsCall;
  try {
    call = await deps.runRows(authorization, id, file.headers, file.rows, false);
  } catch {
    const problem = whole("The check did not finish. Nothing was written. Upload the file again.");
    return recorded(deps, id, failed(file.rows.length, 0, 0, [problem]), ["validating"], `validate ${sheet}`);
  }
  return recorded(deps, id, outcome(call, file.rows.length, false), ["validating"], `validate ${sheet}`);
}

async function apply(
  authorization: string,
  me: string,
  body: Record<string, unknown>,
  deps: Deps,
): Promise<Response> {
  const id = body.import_id;
  const csv = body.csv;
  if (typeof id !== "string" || !UUID.test(id) || typeof csv !== "string") {
    return badRequest("Send import_id and csv as text.");
  }
  if (csv.length > MAX_CSV_CHARS) return fileTooLarge();

  const row = await deps.readImport(authorization, id);
  if (row === null) return json(404, { error: "import_not_found", message: "No such import." });
  if (row.created_by !== me) {
    return json(403, { error: "not_uploader", message: "Only the person who uploaded the file applies it." });
  }
  if (row.status !== "ready") {
    return json(409, {
      error: "import_not_ready",
      status: row.status,
      message: "Only an import whose check passed, and that is not applied or cancelled, can be applied.",
    });
  }
  // From here the import is ours: ready -> validating, so a second apply of it is refused.
  if (!(await deps.claimForApply(id, me))) {
    return json(409, { error: "import_not_ready", message: "The import changed meanwhile. Reload it." });
  }
  const label = `apply ${row.sheet}`;

  const file = readFile(row.sheet, csv);
  if (!file.ok) {
    return recorded(deps, id, failed(file.rows_total, 0, 0, file.problems), ["validating"], label);
  }

  let call: RowsCall;
  try {
    call = await deps.runRows(authorization, id, file.headers, file.rows, true);
  } catch {
    // No answer: the transaction may or may not have committed. Say so; never guess.
    const problem = whole(
      "The apply did not report back, so it is not known whether the rows were written. Check the sheet's records before you upload this file again.",
    );
    const stored = await deps.record(
      id,
      { status: "validating", rows_total: file.rows.length, rows_ok: null, rows_error: null, errors: [problem] },
      ["validating"],
    );
    deps.log(`[import] ${label}: outcome unknown`);
    return json(502, {
      error: "outcome_unknown",
      message: problem.message,
      import: stored ? publicRow(stored) : null,
    });
  }
  const fields = outcome(call, file.rows.length, true);
  if (fields.status === "applied") fields.applied_at = deps.now().toISOString();
  // An apply that wrote its rows is recorded as applied even if the uploader cancelled meanwhile: the
  // rows are there, and the record says so.
  const from: ImportStatus[] = fields.status === "applied" ? ["validating", "cancelled"] : ["validating"];
  return recorded(deps, id, fields, from, label);
}

// ---- the file --------------------------------------------------------------------------------------------

type FileRead =
  | { ok: true; headers: string[]; rows: CsvRow[] }
  | { ok: false; rows_total: number; problems: Problem[] };

/** Parses the CSV and checks its header against the sheet's template; the database checks the rest. */
export function readFile(sheet: string, csv: string): FileRead {
  const parsed = parseCsv(csv);
  if (!parsed.ok) {
    return { ok: false, rows_total: 0, problems: [{ row: parsed.row, column: null, message: parsed.message }] };
  }
  const [head, ...rest] = parsed.records;
  if (!head || isBlank(head)) {
    return { ok: false, rows_total: 0, problems: [{ row: 1, column: null, message: "The file has no header row." }] };
  }
  const template = TEMPLATES[sheet];
  const headers = head.values.map((h) => h.trim());
  const problems: Problem[] = [];
  const seen = new Set<string>();
  headers.forEach((h, index) => {
    if (h === "") {
      problems.push({ row: 1, column: null, message: `Column ${index + 1} of the header has no name.` });
    } else if (seen.has(h)) {
      problems.push({ row: 1, column: h, message: "Appears twice in the header." });
    } else if (!template.columns.includes(h)) {
      problems.push({ row: 1, column: h, message: `Is not a column of the ${sheet} template.` });
    }
    seen.add(h);
  });
  const rows: CsvRow[] = rest.filter((r: CsvRecord) => !isBlank(r)).map((r) => ({ row: r.row, values: r.values }));
  if (problems.length === 0 && rows.length === 0) {
    problems.push({ row: null, column: null, message: "The file has no rows." });
  }
  if (rows.length > MAX_ROWS) {
    problems.push({
      row: null,
      column: null,
      message: `The file has ${rows.length} rows; the limit is ${MAX_ROWS}. Split it into smaller files.`,
    });
  }
  return problems.length > 0 ? { ok: false, rows_total: rows.length, problems } : { ok: true, headers, rows };
}

// ---- outcomes ------------------------------------------------------------------------------------------

const REASON_MESSAGES: Readonly<Record<string, string>> = {
  sheet_not_allowed: "Your role may not load this sheet.",
  too_many_rows: `The file has more than ${MAX_ROWS} rows. Split it into smaller files.`,
  import_not_found: "The import could not be found.",
  unknown_sheet: "This is not one of the import templates.",
  bad_rows: "The file could not be read.",
};

/** The bookkeeping for a database answer. Only what the database reported, never what the caller sent. */
export function outcome(call: RowsCall, rowsInFile: number, applying: boolean): Bookkeeping {
  if (call.kind === "db_error") {
    const message = applying
      ? `The database stopped the apply (code ${call.code}). Nothing was written. Try again, or split the file.`
      : `The database stopped the check (code ${call.code}). Nothing was written. Try again, or split the file.`;
    return failed(rowsInFile, 0, 0, [whole(message)]);
  }
  const r = call.result;
  if (r.reason !== undefined) {
    if (r.reason === "import_not_open") {
      return failed(rowsInFile, 0, 0, [whole("The import was cancelled.")]);
    }
    return failed(rowsInFile, 0, 0, [whole(REASON_MESSAGES[r.reason] ?? "The import could not be run.")]);
  }
  const total = count(r.rows_total, rowsInFile);
  const ok = count(r.rows_ok, 0);
  const bad = count(r.rows_error, 0);
  const errors = Array.isArray(r.errors) ? r.errors.map(cleanProblem) : [];
  if (applying && r.applied === true && r.ok === true) {
    return { status: "applied", rows_total: total, rows_ok: ok, rows_error: 0, errors: null };
  }
  if (!applying && r.ok === true && errors.length === 0) {
    return { status: "ready", rows_total: total, rows_ok: ok, rows_error: 0, errors: null };
  }
  return failed(total, ok, bad, errors.length > 0 ? errors : [whole("The import did not pass its checks.")]);
}

async function recorded(
  deps: Deps,
  id: string,
  fields: Bookkeeping,
  from: ImportStatus[],
  label: string,
): Promise<Response> {
  const stored = await deps.record(id, fields, from);
  if (stored === null) throw new Error("import row missing");
  deps.log(`[import] ${label}: ${stored.status} (${stored.rows_total ?? 0} rows, ${stored.rows_error ?? 0} with problems)`);
  return json(200, { import: publicRow(stored) });
}

function refusedStart(started: { ok: false; reason: string; retry_after_seconds?: number }): Response {
  switch (started.reason) {
    case "rate_limited": {
      const retry = Math.max(1, Math.ceil(Number(started.retry_after_seconds) || 60));
      return json(
        429,
        {
          error: "rate_limited",
          retry_after_seconds: retry,
          message: `Too many uploads. Try again in ${retry} seconds.`,
        },
        { "Retry-After": String(retry) },
      );
    }
    case "sheet_not_allowed":
      return json(403, { error: "sheet_not_allowed", message: "Your role may not load this sheet." });
    case "unknown_sheet":
      return json(400, { error: "unknown_sheet", message: "This is not one of the import templates." });
    case "bad_file_name":
      return badRequest("The file name is missing or too long.");
    default:
      throw new Error(`import_start: ${started.reason}`);
  }
}

// ---- small parts ---------------------------------------------------------------------------------------

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function routeOf(pathname: string): "validate" | "apply" | "templates" | null {
  const m = /(?:^|\/)(validate|apply|templates)\/?$/.exec(pathname);
  return m ? (m[1] as "validate" | "apply" | "templates") : null;
}

function bearer(req: Request): string | null {
  const m = /^Bearer\s+(\S+)$/i.exec((req.headers.get("authorization") ?? "").trim());
  return m ? `Bearer ${m[1]}` : null;
}

async function readJson(
  req: Request,
): Promise<{ ok: true; value: Record<string, unknown> } | { ok: false; response: Response }> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) return { ok: false, response: fileTooLarge() };
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (req.body) {
    const reader = req.body.getReader();
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        return { ok: false, response: fileTooLarge() };
      }
      chunks.push(value);
    }
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return { ok: false, response: badRequest("Send a JSON body in UTF-8.") };
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, response: badRequest("Send a JSON object.") };
  }
  return { ok: true, value: value as Record<string, unknown> };
}

/** The last path segment, without control characters, trimmed; null when nothing is left or it is too long. */
export function cleanFileName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  // deno-lint-ignore no-control-regex
  const base = value.split(/[\\/]/).pop()!.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return base === "" || base.length > MAX_FILE_NAME ? null : base;
}

function failed(total: number, ok: number, bad: number, errors: Problem[]): Bookkeeping {
  return { status: "failed", rows_total: total, rows_ok: ok, rows_error: bad, errors };
}

function whole(message: string): Problem {
  return { row: null, column: null, message };
}

function count(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : fallback;
}

function cleanProblem(p: Problem): Problem {
  return {
    row: typeof p?.row === "number" ? p.row : null,
    column: typeof p?.column === "string" ? p.column : null,
    message: typeof p?.message === "string" ? p.message : "Problem in this row.",
  };
}

/** What callers see of an import: no uploader id. */
export function publicRow(r: ImportRow) {
  return {
    id: r.id,
    sheet: r.sheet,
    file_name: r.file_name,
    status: r.status,
    rows_total: r.rows_total,
    rows_ok: r.rows_ok,
    rows_error: r.rows_error,
    errors: r.errors ?? [],
    applied_at: r.applied_at,
    created_at: r.created_at,
  };
}

function unauthorized(): Response {
  return json(401, { error: "unauthorized", message: "Sign in again." });
}

function badRequest(message: string): Response {
  return json(400, { error: "bad_request", message });
}

function fileTooLarge(): Response {
  return json(413, {
    error: "file_too_large",
    message: `The file is too large. The limit is ${MAX_CSV_CHARS} characters and ${MAX_ROWS} rows.`,
  });
}

function json(status: number, body: Record<string, unknown>, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers },
  });
}

/**
 * Runs `attempt` with a per-try timeout, up to `tries` times, waiting `baseMs`, then 2x, then 4x between
 * tries (backend-engineer rule: 15 s timeout, 3 retries with backoff). Only for calls that are safe to
 * repeat: the identity check, reads, and the bookkeeping writes (each writes the same values again).
 */
export async function withRetry<T>(
  attempt: (signal: AbortSignal) => Promise<T>,
  options: { tries?: number; timeoutMs?: number; baseMs?: number; sleep?: (ms: number) => Promise<void> } = {},
): Promise<T> {
  const tries = options.tries ?? 3;
  const timeoutMs = options.timeoutMs ?? 15_000;
  const baseMs = options.baseMs ?? 500;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let lastError: unknown;
  for (let i = 0; i < tries; i += 1) {
    try {
      return await attempt(AbortSignal.timeout(timeoutMs));
    } catch (error) {
      lastError = error;
      if (i < tries - 1) await sleep(baseMs * 2 ** i);
    }
  }
  throw lastError;
}
