// import (P1-T18, docs/07 §3 "Import"): CSV imports from the templates in templates/import.
//
//   POST …/import/validate  {sheet, file_name, csv}   records the upload and checks every row
//   POST …/import/apply     {import_id, csv}          checks every row again and writes them all, in
//                                                     one transaction, or nothing
//   GET  …/import/templates                           the templates and which ones the caller can load
//
// Rights. Every call that reads or writes business data goes to the database with the caller's own JWT
// (deps marked "as the caller"), so RLS and the P1-T03/P1-T04 guards judge every row:
//   * public.import_start records the upload (the only way to create one): the sheet rule (Portal
//     Admin any, Finance invoices, payments and people_costs, HR people, people_private,
//     people_costs and holidays; P1-T24: the Digital Marketing Head, Operations Head, Head of Sales, Account
//     Manager and Team Lead brands and brand_members; P5: the Head of Sales contracts and contract_services;
//     P2-T11: the Founder and the Business Head any but people_private, so only they sows and sow_items) and the per-person rate limit
//     (12 uploads per 10 minutes, docs/07 §7);
//   * public.import_rows converts each row (references among the rows the caller can see, rupees to
//     paise exactly) and inserts it as the caller, each row in a savepoint; unless this is an apply and
//     every row passed, it undoes everything. It records its own outcome in the same transaction: a
//     check (once per upload) ready or failed, an apply (only of a ready upload, only with the file that
//     was checked) applied or failed.
// The service role is used for the imports bookkeeping only, which a signed-in caller cannot write
// (P1-T04 security R2-L3, trigger imports_bookkeeping), and only where import_rows never recorded
// anything: a damaged file or a refused run at validate (record), and reading back the real outcome
// after a lost answer (settle).
//
// Pure module: no Deno globals and no network, so the tests drive it with fakes (mock mode). index.ts
// wires the real Supabase clients.

import { type CsvRecord, isBlank, parseCsv, separatorOf } from "./csv.ts";
import { TEMPLATES } from "./templates.ts";

export const MAX_ROWS = 2000;
/**
 * Lower per-sheet limits (P1-T23, P1-T20 security L-4). A people row can set up a joiner (about 15
 * checklist rows, each audited as the caller), and the hosted statement timeout (8 s) covers the
 * whole check or apply: about 300 joiners took 10 to 11 s on a quiet developer machine. 150 rows keeps
 * one file well inside it. A file over the timeout already fails whole with "split the file", so this
 * only turns a slow failure into an immediate, clear one. Chunked apply would break P1-T18's
 * one-transaction apply and is not done (decision recorded in the P1-T23 build report).
 */
export const SHEET_MAX_ROWS: Readonly<Record<string, number>> = { people: 150 };

/** The row limit for one file of `sheet`. */
export function maxRowsFor(sheet: string): number {
  return Math.min(MAX_ROWS, SHEET_MAX_ROWS[sheet] ?? MAX_ROWS);
}
export const MAX_CSV_CHARS = 2_000_000;
export const MAX_BODY_BYTES = 4 * 1024 * 1024;
export const MAX_FILE_NAME = 200;

/**
 * P1-T24 (user decision 2026-12-24): brand uploads at go-live. Upload only: every row is still written as
 * the uploader, so each of these roles loads only the brand and member rows it may already write.
 */
const BRAND_SHEETS = ["brands", "brand_members"] as const;
/** P5: the contracts of clients from before the panel, for the Head of Sales, who writes contracts there. */
const CONTRACT_SHEETS = ["contracts", "contract_services"] as const;

/**
 * P2-T11 (user decision 2026-12-25): the Founder and the Business Head; the private record stays with HR. What clients
 * from before the panel have signed (sows, sow_items) is theirs alone: they approve a SOW (private.loads_sows).
 */
const ALL_BUT_PRIVATE = Object.keys(TEMPLATES).filter((sheet) => sheet !== "people_private");

/** Who may load which sheet: the same rule as private.import_may_load (docs/04 §3). Shown, not enforced here. */
export const SHEETS_BY_ROLE: Readonly<Record<string, readonly string[] | "all">> = {
  portal_admin: "all",
  finance: ["invoices", "payments", "people_costs"],
  hr: ["people", "people_private", "people_costs", "holidays"],
  founder: ALL_BUT_PRIVATE,
  business_head: ALL_BUT_PRIVATE,
  digital_marketing_head: BRAND_SHEETS,
  operations_head: BRAND_SHEETS,
  sales_head: [...BRAND_SHEETS, ...CONTRACT_SHEETS],
  account_manager: BRAND_SHEETS,
  team_lead: BRAND_SHEETS,
};

/**
 * P5: what the page offers a role whose rows of the other sheets are always refused (docs/04 §3 notes ² and ³): the
 * Portal Admin holds no business records, and only the Founder, the Business Head and the Head of Sales add brands.
 * templates/import/README.md, "Loaded by", says the same (templates.test.ts compares them).
 */
export const OFFERED_BY_ROLE: Readonly<Record<string, readonly string[]>> = {
  portal_admin: ["business_units", "departments", "allowed_email_domains", "sectors", "services"],
  digital_marketing_head: ["brand_members"],
  operations_head: ["brand_members"],
  account_manager: ["brand_members"],
  team_lead: ["brand_members"],
};

/** The sheets this role can load: it may send the file, and may write rows of it. */
export function offers(role: string | null, sheet: string): boolean {
  const allowed = (role && SHEETS_BY_ROLE[role]) || [];
  const offered = role ? OFFERED_BY_ROLE[role] : undefined;
  return (allowed === "all" || allowed.includes(sheet)) && (offered === undefined || offered.includes(sheet));
}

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
   * As the caller: public.import_rows. One attempt. It records its own outcome in its transaction.
   * Throws when no answer came back (network, timeout): then settle() reads what happened.
   */
  runRows(authorization: string, id: string, headers: string[], rows: CsvRow[], apply: boolean): Promise<RowsCall>;
  /**
   * Service role, bookkeeping only: writes the fields when the status is one of `from` (and, from
   * validating, only an import never checked); returns the row as stored. It waits for a run still
   * holding the row, so after a lost answer it never overwrites a recorded outcome.
   */
  record(id: string, fields: Bookkeeping, from: ImportStatus[]): Promise<ImportRow | null>;
  /**
   * Service role: waits for any run still holding the import's row, then returns the row as stored. Only
   * the caller's own import (created_by = createdBy; P1-T18 security I-7): anything else answers null.
   */
  settle(id: string, createdBy: string): Promise<ImportRow | null>;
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
  const sheets = Object.entries(TEMPLATES)
    .sort((a, b) => a[1].order - b[1].order)
    .map(([sheet, t]) => ({
      sheet,
      order: t.order,
      columns: t.columns,
      may_upload: offers(role, sheet),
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

  const label = `validate ${sheet}`;
  let call: RowsCall;
  try {
    call = await deps.runRows(authorization, id, file.headers, file.rows, false);
  } catch {
    // No answer. If the check committed, it recorded itself and this conditional write changes nothing.
    const problem = whole("The check did not finish. Nothing was written. Upload the file again.");
    return recorded(deps, id, failed(file.rows.length, 0, 0, [problem]), ["validating"], label);
  }
  if (call.kind === "db_error" || call.result.reason !== undefined) {
    // Rolled back, or refused before running: nothing was recorded.
    return recorded(deps, id, refusal(call, file.rows.length), ["validating"], label);
  }
  return stored(deps, authorization, id, label);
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
      message: NOT_READY,
    });
  }
  const label = `apply ${row.sheet}`;

  // A file that does not even parse cannot be the one that was checked.
  const file = readFile(row.sheet, csv);
  if (!file.ok) return fileChanged();

  let call: RowsCall;
  try {
    call = await deps.runRows(authorization, id, file.headers, file.rows, true);
  } catch {
    // No answer. An apply records applied or failed in its own transaction, and settle waits for it.
    const now = await deps.settle(id, me).catch(() => null);
    if (now === null) {
      deps.log(`[import] ${label}: outcome unknown`);
      return json(502, {
        error: "outcome_unknown",
        message: "The apply did not report back, and its result could not be read. Reload the import to see whether it was applied.",
        import: null,
      });
    }
    if (now.status === "ready") return notFinished(deps, label, now, "The apply did not finish. Nothing was written. Apply again.");
    deps.log(`[import] ${label}: ${now.status} (read back)`);
    return json(200, { import: publicRow(now) });
  }
  if (call.kind === "db_error") {
    const now = await deps.readImport(authorization, id);
    return notFinished(deps, label, now, `The database stopped the apply (code ${call.code}). Nothing was written. Try again, or split the file.`);
  }
  const r = call.result;
  switch (r.reason) {
    case undefined:
      return stored(deps, authorization, id, label);
    case "file_changed":
      return fileChanged();
    case "file_too_large":
      return fileTooLarge();
    case "busy":
      return json(409, { error: "import_busy", message: "Another import of yours is running. Try again when it has finished." });
    case "import_not_open":
      return json(409, { error: "import_not_ready", status: r.status ?? null, message: NOT_READY });
    case "sheet_not_allowed":
      return json(403, { error: "sheet_not_allowed", message: "Your role may not load this sheet." });
    case "import_not_found":
      return json(404, { error: "import_not_found", message: "No such import." });
    default:
      throw new Error(`import_rows: ${r.reason}`);
  }
}

const NOT_READY = "Only an import whose check passed, and that is not applied or cancelled, can be applied.";

function fileChanged(): Response {
  return json(409, {
    error: "file_changed",
    message: "This is not the file that was checked. Apply the same file, or upload the new one to check it.",
  });
}

function notFinished(deps: Deps, label: string, row: ImportRow | null, message: string): Response {
  deps.log(`[import] ${label}: not finished`);
  return json(502, { error: "apply_not_finished", message, import: row ? publicRow(row) : null });
}

// ---- the file --------------------------------------------------------------------------------------------

type FileRead =
  | { ok: true; headers: string[]; rows: CsvRow[] }
  | { ok: false; rows_total: number; problems: Problem[] };

/** Parses the CSV and checks its header against the sheet's template; the database checks the rest. */
export function readFile(sheet: string, csv: string): FileRead {
  const damaged = notReadable(csv);
  if (damaged) return { ok: false, rows_total: 0, problems: [damaged] };
  const template = TEMPLATES[sheet];
  const parsed = parseCsv(csv, separatorOf(csv, (name) => template.columns.includes(columnName(name))));
  if (!parsed.ok) {
    return { ok: false, rows_total: 0, problems: [{ row: parsed.row, column: null, message: parsed.message }] };
  }
  const [head, ...rest] = parsed.records;
  if (!head || isBlank(head)) {
    return { ok: false, rows_total: 0, problems: [{ row: 1, column: null, message: "The file has no header row." }] };
  }
  const rows: CsvRow[] = rest.filter((r: CsvRecord) => !isBlank(r)).map((r) => ({ row: r.row, values: r.values.map(cleanCell) }));
  const headers = head.values.map((h, index) => {
    const name = columnName(h);
    return template.columns.includes(name) ? name : cleanCell(h);
  });
  dropPanelColumns(headers, rows);
  dropEmptyColumns(headers, rows);
  const problems: Problem[] = [];
  const seen = new Set<string>();
  headers.forEach((h, index) => {
    if (h === "") {
      const row = rows.find((r) => (r.values[index] ?? "") !== "")!.row;
      problems.push({ row: 1, column: null, message: `Column ${index + 1} of the header has no name, and row ${row} has a value in it.` });
    } else if (seen.has(h)) {
      problems.push({ row: 1, column: h, message: "Appears twice in the header." });
    } else if (!template.columns.includes(h)) {
      problems.push({
        row: 1,
        column: h,
        // Rupees and paise are 100 apart, so a money column says which it holds.
        message: template.columns.includes(`${h}_inr`)
          ? `Holds money: name the column ${h}_inr and give rupees, e.g. 35000.50.`
          : `Is not a column of the ${sheet} template. Take the first row of the template as it is.`,
      });
    }
    seen.add(h);
  });
  if (problems.length === 0 && rows.length === 0) {
    problems.push({ row: null, column: null, message: "The file has no rows." });
  }
  const limit = maxRowsFor(sheet);
  if (rows.length > limit) {
    problems.push({
      row: null,
      column: null,
      message: `The file has ${rows.length} rows; the limit is ${limit}${limit < MAX_ROWS ? ` for the ${sheet} sheet` : ""}. Split it into smaller files.`,
    });
  }
  return problems.length > 0 ? { ok: false, rows_total: rows.length, problems } : { ok: true, headers, rows };
}

/** What a spreadsheet saves as something else than a CSV file in UTF-8: said once, not once for every cell. */
function notReadable(csv: string): Problem | null {
  if (/^PK\u0003\u0004/.test(csv)) {
    return whole("This is an Excel workbook, not a CSV file. In the spreadsheet choose File, Save as (in Google Sheets: Download), CSV UTF-8, and upload that file.");
  }
  // The browser puts U+FFFD for bytes that are no UTF-8: Excel's plain "CSV (Comma delimited)" with an accent in it.
  if (/[\uFFFD\u0000]/.test(csv)) {
    return whole('The file is not saved in UTF-8, so letters such as "é" or Hindi are lost. In Excel choose File, Save as, "CSV UTF-8 (Comma delimited)", and upload that file.');
  }
  return null;
}

/** A column name as a person types it: "Work Email" is work_email. */
function columnName(name: string): string {
  return cleanCell(name).toLowerCase().replace(/[\s_-]+/g, "_");
}

/** A value without what nobody sees: spaces around it, no-break and zero-width spaces; and accents written one way. */
function cleanCell(value: string): string {
  return value.normalize("NFC").replace(/[\u200B\u2060\uFEFF]/g, "").replace(/[\u00A0\u2007\u202F]/g, " ").trim();
}

/** A connected Google Sheet saved as a file has two columns of ours at its end (P5 sheets): they say nothing here. */
function dropPanelColumns(headers: string[], rows: CsvRow[]): void {
  for (let i = headers.length - 1; i >= 0; i--) {
    if (!["panel_state", "panel_id"].includes(columnName(headers[i]))) continue;
    headers.splice(i, 1);
    for (const r of rows) r.values.splice(i, 1);
  }
}

/** Takes out the columns without a name and without a value, and the empty ends of the rows (spreadsheets add both). */
function dropEmptyColumns(headers: string[], rows: CsvRow[]): void {
  for (let i = headers.length - 1; i >= 0; i--) {
    if (headers[i] !== "" || rows.some((r) => (r.values[i] ?? "") !== "")) continue;
    headers.splice(i, 1);
    for (const r of rows) r.values.splice(i, 1);
  }
  for (const r of rows) {
    while (r.values.length > headers.length && r.values.at(-1) === "") r.values.pop();
  }
}

// ---- outcomes ------------------------------------------------------------------------------------------

const REASON_MESSAGES: Readonly<Record<string, string>> = {
  sheet_not_allowed: "Your role may not load this sheet.",
  too_many_rows: `The file has more than ${MAX_ROWS} rows. Split it into smaller files.`,
  // import_rows refuses rows over 4 MiB as sent (P1-T07, P1-T18 security L-3).
  file_too_large: "The file is too large for one import. Split it into smaller files.",
  import_not_found: "The import could not be found.",
  unknown_sheet: "This is not one of the import templates.",
  bad_rows: "The file could not be read.",
  busy: "Another import of yours was running. Upload the file again when it has finished.",
};

/**
 * The bookkeeping for a check that recorded nothing: the database rolled it back (db_error) or refused to
 * run it (a reason). Only what the database reported, never what the caller sent.
 */
export function refusal(call: RowsCall, rowsInFile: number): Bookkeeping {
  if (call.kind === "db_error") {
    return failed(rowsInFile, 0, 0, [
      whole(`The database stopped the check (code ${call.code}). Nothing was written. Try again, or split the file.`),
    ]);
  }
  const reason = call.result.reason;
  if (reason === "import_not_open") return failed(rowsInFile, 0, 0, [whole("The import was cancelled.")]);
  return failed(rowsInFile, 0, 0, [whole((reason && REASON_MESSAGES[reason]) ?? "The import could not be run.")]);
}

/** The outcome import_rows recorded, read back as the caller. */
async function stored(deps: Deps, authorization: string, id: string, label: string): Promise<Response> {
  const row = await deps.readImport(authorization, id);
  if (row === null) throw new Error("import row missing");
  deps.log(`[import] ${label}: ${row.status} (${row.rows_total ?? 0} rows, ${row.rows_error ?? 0} with problems)`);
  return json(200, { import: publicRow(row) });
}

async function recorded(
  deps: Deps,
  id: string,
  fields: Bookkeeping,
  from: ImportStatus[],
  label: string,
): Promise<Response> {
  const row = await deps.record(id, fields, from);
  if (row === null) throw new Error("import row missing");
  deps.log(`[import] ${label}: ${row.status} (${row.rows_total ?? 0} rows, ${row.rows_error ?? 0} with problems)`);
  return json(200, { import: publicRow(row) });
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
