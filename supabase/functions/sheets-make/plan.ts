// The layout of a person's Google Sheet and what one run writes to it (P1-T22, docs/08). Pure: no
// network, no Deno globals, so the tests drive it with recorded fixtures.
//
// Layout of a sheet the system makes: the columns in order from A (work_sheet_columns.col_order, A = 1),
// then the hidden row id column "_row_id". A column HR adds later goes at the right end (after the row
// id column); nothing is moved or removed. A linked sheet keeps its own columns: ours that it already
// has (same header text, any case) stay where they are; the missing ones and the row id column are added
// at the right end (docs/02 F28). Row 1 is the header, protected so only the service account edits it.
//
// The database checks the cells (public.sheets_ingest): this file only maps sheet cells to column keys,
// as text, exactly as read.

export type ColType = "text" | "number" | "money" | "date" | "yes_no" | "list";

export interface Column {
  id: string;
  col_key: string;
  label: string;
  col_type: ColType;
  required: boolean;
  options: string[] | null;
  maps_to: string | null;
  sheet_col: number | null;
  archived: boolean;
}

/** One entry of public.sheets_make_queue(). */
export interface MakeJob {
  work_sheet_id: string;
  title: string;
  linked_file_id: string | null;
  /** A file an earlier run of this make created and kept (sheets_make_started): carry on with it. */
  file_id: string | null;
  folder_id: string | null;
  /** The person's address, or null when they may not write (no access, or not an allowed domain). */
  writer: string | null;
  readers: string[];
  columns: Column[];
  choices: string[];
}

/** Who should have the sheet in Google (round 2, security M-3): the database's expected set. */
export interface Access {
  /** When the change was recorded (handed back to sheets_access_done); null for an exit with no change. */
  changed_at: string | null;
  writer: string | null;
  readers: string[];
}

/** One entry of public.sheets_sync_queue(). */
export interface SyncJob {
  work_sheet_id: string;
  file_id: string;
  row_id_col: number;
  archive: boolean;
  /** Present when the permissions must move (manager, HR, address or exit changed). */
  access: Access | null;
  columns: Column[];
  choices: string[];
}

/** A Drive permission as permissions.list gives it. */
export interface Permission {
  id: string;
  email: string;
  role: string;
  type: string;
  /** Inherited from the shared drive (its members): never changed here. */
  inherited: boolean;
}

export interface AccessPlan {
  add: [string, "writer" | "reader"][];
  change: [string, "writer" | "reader"][];
  remove: string[];
}

const MANAGED_ROLES = new Set(["writer", "commenter", "reader"]);

/**
 * The permission changes that bring a sheet to the expected set: the person writes, their manager and
 * HR read, and nobody else keeps a direct user permission (a former manager, an HR person who left, an
 * old work address). Untouched: the service account, owners and organizers, and permissions inherited
 * from the shared drive. Removing a permission is not a data delete: no row, column or file is touched.
 */
export function planAccess(existing: Permission[], access: Access, serviceEmail: string): AccessPlan {
  const lc = (e: string) => e.trim().toLowerCase();
  const expected = new Map<string, "writer" | "reader">();
  for (const r of access.readers) expected.set(lc(r), "reader");
  if (access.writer) expected.set(lc(access.writer), "writer");
  const plan: AccessPlan = { add: [], change: [], remove: [] };
  const has = new Set<string>();
  for (const p of existing) {
    if (p.type !== "user" || !p.email) continue;
    const email = lc(p.email);
    has.add(email);
    if (p.inherited || email === lc(serviceEmail) || !MANAGED_ROLES.has(p.role)) continue;
    const want = expected.get(email);
    if (!want) plan.remove.push(p.id);
    else if (p.role !== want) plan.change.push([p.id, want]);
  }
  for (const [email, role] of expected) if (!has.has(email)) plan.add.push([email, role]);
  return plan;
}

export const ROW_ID_HEADER = "_row_id";
export const HEADER_PROTECTION = "Header row: changed only by Kiganto OS";
export const ROW_ID_PROTECTION = "Row ids: changed only by Kiganto OS";
export const SHEET_TITLE = "Daily work";
/** Rows that carry validation (data rows 2 to 2000). */
export const VALIDATED_ROWS = 2000;
/** Most data rows one read takes (public.sheets_ingest takes at most 5000). */
export const MAX_ROWS = 5000;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Column number to letters: 1 = A, 27 = AA. */
export function colLetter(n: number): string {
  let s = "";
  let x = n;
  while (x > 0) {
    const r = (x - 1) % 26;
    s = String.fromCharCode(65 + r) + s;
    x = Math.floor((x - 1) / 26);
  }
  return s;
}

/** A1 range on a sheet, with the title quoted ('It''s' style). */
export function a1(title: string, cell: string): string {
  return `'${title.replace(/'/g, "''")}'!${cell}`;
}

const norm = (v: unknown) => cellText(v).trim().toLowerCase();

/** A cell as text, as read (UNFORMATTED_VALUE gives numbers and booleans as JSON). */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number") return Number.isFinite(v) ? String(v) : "";
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  return "";
}

export interface Place {
  id: string;
  sheet_col: number;
}

export interface Layout {
  places: Place[];
  rowIdCol: number;
  /** Header cells to write: [column number, text]. */
  header: [number, string][];
}

/** A new sheet: the active columns from A in order, then the row id column. */
export function makeLayout(columns: Column[]): Layout {
  const active = columns.filter((c) => !c.archived);
  const places = active.map((c, i) => ({ id: c.id, sheet_col: i + 1 }));
  const rowIdCol = active.length + 1;
  const header: [number, string][] = active.map((c, i) => [i + 1, c.label]);
  header.push([rowIdCol, ROW_ID_HEADER]);
  return { places, rowIdCol, header };
}

/** A linked sheet: our columns found by header text stay; the rest and the row id go at the right end. */
export function linkLayout(existingHeader: unknown[], columns: Column[]): Layout {
  const taken = new Map<string, number>();
  existingHeader.forEach((v, i) => {
    const k = norm(v);
    if (k && !taken.has(k)) taken.set(k, i + 1);
  });
  let next = existingHeader.length + 1;
  const places: Place[] = [];
  const header: [number, string][] = [];
  for (const c of columns.filter((x) => !x.archived)) {
    const found = taken.get(c.label.trim().toLowerCase());
    if (found) {
      places.push({ id: c.id, sheet_col: found });
    } else {
      places.push({ id: c.id, sheet_col: next });
      header.push([next, c.label]);
      next += 1;
    }
  }
  let rowIdCol = taken.get(ROW_ID_HEADER) ?? 0;
  if (!rowIdCol) {
    rowIdCol = next;
    header.push([rowIdCol, ROW_ID_HEADER]);
  }
  return { places, rowIdCol, header };
}

/** The data validation rule of a column (warnings only: the database decides what is red). */
export function validationRule(col: Column, choices: string[]): Record<string, unknown> | null {
  const list = (values: string[]) => ({
    condition: { type: "ONE_OF_LIST", values: values.slice(0, 500).map((v) => ({ userEnteredValue: v })) },
    showCustomUi: true,
    strict: false,
  });
  switch (col.col_type) {
    case "date":
      return { condition: { type: "DATE_IS_VALID" }, strict: false, inputMessage: "A date, YYYY-MM-DD" };
    case "number":
      return {
        condition: { type: "NUMBER_GREATER_THAN_EQ", values: [{ userEnteredValue: "0" }] },
        strict: false,
        inputMessage: "A number, for example 12 or 7.5",
      };
    case "money":
      return {
        condition: { type: "NUMBER_GREATER_THAN_EQ", values: [{ userEnteredValue: "0" }] },
        strict: false,
        inputMessage: "Rupees, digits only, for example 4200",
      };
    case "yes_no":
      return list(["Yes", "No"]);
    case "list": {
      const values = col.maps_to === "daily_update_items.brand_id" ? choices : (col.options ?? []);
      return values.length ? list(values) : null;
    }
    default:
      return null;
  }
}

/** The batchUpdate requests that set a column up: validation and, for dates, the YYYY-MM-DD format. */
export function columnRequests(sheetId: number, col: Column, at: number, choices: string[]): Record<string, unknown>[] {
  const range = { sheetId, startRowIndex: 1, endRowIndex: VALIDATED_ROWS, startColumnIndex: at - 1, endColumnIndex: at };
  const out: Record<string, unknown>[] = [];
  const rule = validationRule(col, choices);
  if (rule) out.push({ setDataValidation: { range, rule } });
  if (col.col_type === "date") {
    out.push({
      repeatCell: {
        range,
        cell: { userEnteredFormat: { numberFormat: { type: "DATE", pattern: "yyyy-mm-dd" } } },
        fields: "userEnteredFormat.numberFormat",
      },
    });
  }
  return out;
}

/** Enough columns in the grid for column `maxCol` (appendDimension; never a delete). */
export function growRequest(sheetId: number, columnCount: number, maxCol: number): Record<string, unknown>[] {
  return maxCol > columnCount ? [{ appendDimension: { sheetId, dimension: "COLUMNS", length: maxCol - columnCount } }] : [];
}

/** Everything a make sends in one batchUpdate: title, frozen and protected header, hidden row id, validation. */
export function makeRequests(
  sheet: { sheetId: number; columnCount: number; protections?: string[] },
  layout: Layout,
  columns: Column[],
  choices: string[],
  serviceEmail: string,
  rename: boolean,
): Record<string, unknown>[] {
  const maxCol = Math.max(layout.rowIdCol, ...layout.places.map((p) => p.sheet_col));
  const requests: Record<string, unknown>[] = [];
  if (rename) {
    requests.push({ updateSheetProperties: { properties: { sheetId: sheet.sheetId, title: SHEET_TITLE }, fields: "title" } });
  }
  requests.push(...growRequest(sheet.sheetId, sheet.columnCount, maxCol));
  requests.push({
    updateSheetProperties: { properties: { sheetId: sheet.sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" },
  });
  // A retry on a file it already set up (round 2, M-2) does not add the same protection twice.
  const have = new Set(sheet.protections ?? []);
  if (!have.has(HEADER_PROTECTION)) {
    requests.push({
      addProtectedRange: {
        protectedRange: {
          range: { sheetId: sheet.sheetId, startRowIndex: 0, endRowIndex: 1 },
          description: HEADER_PROTECTION,
          warningOnly: false,
          editors: { users: [serviceEmail] },
        },
      },
    });
  }
  // The hidden row id column (round 2, security M-1): a warning before anyone edits it by hand.
  if (!have.has(ROW_ID_PROTECTION)) {
    requests.push({
      addProtectedRange: {
        protectedRange: {
          range: { sheetId: sheet.sheetId, startRowIndex: 1, startColumnIndex: layout.rowIdCol - 1, endColumnIndex: layout.rowIdCol },
          description: ROW_ID_PROTECTION,
          warningOnly: true,
        },
      },
    });
  }
  requests.push({
    updateDimensionProperties: {
      range: { sheetId: sheet.sheetId, dimension: "COLUMNS", startIndex: layout.rowIdCol - 1, endIndex: layout.rowIdCol },
      properties: { hiddenByUser: true },
      fields: "hiddenByUser",
    },
  });
  for (const p of layout.places) {
    const col = columns.find((c) => c.id === p.id);
    if (col) requests.push(...columnRequests(sheet.sheetId, col, p.sheet_col, choices));
  }
  return requests;
}

export interface IngestRow {
  row: number;
  id: string;
  cells: Record<string, string>;
}

export interface SyncPlan {
  /** Header cells put back (changed by hand) and written for new columns. */
  headerWrites: { range: string; values: unknown[][] }[];
  headerFixed: number;
  /** Columns written this run, with their place. */
  added: Place[];
  addedColumns: Column[];
  /** Row ids written into the hidden column for rows that had none. */
  idWrites: { range: string; values: unknown[][] }[];
  rows: IngestRow[];
  maxCol: number;
}

/**
 * One read: the header checked against the columns, new columns placed at the right end, every
 * non-empty row given its row id (a missing, malformed or repeated id gets a new one), and the cells of
 * each row mapped to the column keys, as text.
 */
export function planSync(job: SyncJob, title: string, grid: unknown[][], newId: () => string): SyncPlan {
  const header = grid[0] ?? [];
  const headerWrites: { range: string; values: unknown[][] }[] = [];
  let headerFixed = 0;
  const placed = job.columns.filter((c) => c.sheet_col !== null);
  for (const c of placed.filter((x) => !x.archived)) {
    if (norm(header[(c.sheet_col as number) - 1]) !== c.label.trim().toLowerCase()) {
      headerWrites.push({ range: a1(title, `${colLetter(c.sheet_col as number)}1`), values: [[c.label]] });
      headerFixed += 1;
    }
  }
  if (norm(header[job.row_id_col - 1]) !== ROW_ID_HEADER) {
    headerWrites.push({ range: a1(title, `${colLetter(job.row_id_col)}1`), values: [[ROW_ID_HEADER]] });
    headerFixed += 1;
  }
  let next = Math.max(header.length, job.row_id_col, ...placed.map((c) => c.sheet_col as number)) + 1;
  const added: Place[] = [];
  const addedColumns: Column[] = [];
  for (const c of job.columns.filter((x) => x.sheet_col === null && !x.archived)) {
    added.push({ id: c.id, sheet_col: next });
    addedColumns.push(c);
    headerWrites.push({ range: a1(title, `${colLetter(next)}1`), values: [[c.label]] });
    next += 1;
  }
  const at = new Map<string, number>();
  for (const c of placed.filter((x) => !x.archived)) at.set(c.col_key, c.sheet_col as number);
  for (const c of addedColumns) at.set(c.col_key, added.find((p) => p.id === c.id)!.sheet_col);

  if (grid.length - 1 > MAX_ROWS) throw new Error("too_many_rows");
  const seen = new Set<string>();
  const idWrites: { range: string; values: unknown[][] }[] = [];
  const rows: IngestRow[] = [];
  for (let i = 1; i < grid.length; i += 1) {
    const line = grid[i] ?? [];
    const cells: Record<string, string> = {};
    let any = false;
    for (const [key, col] of at) {
      const v = cellText(line[col - 1]);
      cells[key] = v;
      if (v.trim() !== "") any = true;
    }
    if (!any) continue; // an empty row is not read and gets no id
    const rowNumber = i + 1;
    let id = cellText(line[job.row_id_col - 1]).trim().toLowerCase();
    if (!UUID.test(id) || seen.has(id)) {
      id = newId();
      idWrites.push({ range: a1(title, `${colLetter(job.row_id_col)}${rowNumber}`), values: [[id]] });
    }
    seen.add(id);
    rows.push({ row: rowNumber, id, cells });
  }
  return { headerWrites, headerFixed, added, addedColumns, idWrites, rows, maxCol: next - 1 };
}
