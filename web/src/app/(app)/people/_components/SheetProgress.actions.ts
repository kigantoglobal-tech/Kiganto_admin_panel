"use server";

import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  COLUMN_TYPES,
  type CellError,
  type ColumnType,
  customColumnSchema,
  parseErrors,
} from "./SheetStep.schema";

/**
 * The Google Sheet in the progress panel (P1-T22, docs/02 F28): its status,
 * columns and the rows read, red cells included; HR adds a column, turns an
 * optional one off, or asks for the sheet to be made now. Everything is read
 * and written as the signed-in person: RLS (the person, their managers and HR
 * see the rows; the Portal Admin does not), the work_sheet_columns guard and
 * public.make_work_sheet decide (G-04). Only plain sentences go back.
 */

export interface SheetColumnView {
  id: string;
  col_key: string;
  label: string;
  col_type: ColumnType;
  required: boolean;
  source: string;
  sheet_col: number | null;
  archived: boolean;
}

export interface SheetRowView {
  id: string;
  sheet_row: number | null;
  row_date: string | null;
  status: string;
  cells: Record<string, unknown>;
  errors: CellError[];
  read_at: string;
}

export interface SheetView {
  id: string;
  status: string | null;
  setup_by: string | null;
  url: string | null;
  linked: boolean;
  rows_synced: number;
  rows_invalid: number;
  last_synced_at: string | null;
  last_sync_error: string | null;
  make_requested_at: string | null;
  columns: SheetColumnView[];
  rows: SheetRowView[];
}

export type SheetLoad =
  { ok: true; sheet: SheetView | null } | { ok: false; message: string };
export type SheetWrite = { ok: true } | { ok: false; message: string };

/** Rows shown: the red ones first, then the latest. */
const ROWS_SHOWN = 30;

async function signedIn(): Promise<{ ok: false; message: string } | null> {
  try {
    await requireMe();
    return null;
  } catch (error) {
    if (error instanceof MeUnavailableError) {
      return {
        ok: false,
        message: "Kiganto OS could not check your access. Try again.",
      };
    }
    throw error;
  }
}

const TECHNICAL =
  /row-level security|permission denied|violates|constraint|relation|column "|function|syntax|null value|duplicate key/i;

/** The database's plain sentence (22023, 42501), or a fixed one. */
function said(
  error: { code?: string | null; message?: string | null },
  fallback: string,
  refused: string,
): string {
  const text = (error.message ?? "").trim();
  console.warn(`[sheets] ${error.code || "no code"}`);
  if (error.code === "22023" && text && !TECHNICAL.test(text)) return text;
  if (error.code === "42501")
    return text && !TECHNICAL.test(text) ? text : refused;
  return fallback;
}

const asType = (t: string): ColumnType =>
  (COLUMN_TYPES as readonly string[]).includes(t) ? (t as ColumnType) : "text";

export async function loadSheetView(personId: unknown): Promise<SheetLoad> {
  const denied = await signedIn();
  if (denied) return denied;
  const id = z.guid().safeParse(personId);
  if (!id.success) return { ok: false, message: "That person was not found." };
  const supabase = await createClient();
  const ws = await supabase
    .from("work_sheets_public")
    .select(
      "id, status, setup_by, url, linked_existing, rows_synced, rows_invalid, last_synced_at, last_sync_error, make_requested_at",
    )
    .eq("person_id", id.data)
    .neq("status", "archived")
    .limit(1);
  if (ws.error)
    return { ok: false, message: "The sheet could not be loaded. Try again." };
  const s = ws.data?.[0];
  if (!s || !s.id) return { ok: true, sheet: null };
  const [cols, bad, latest] = await Promise.all([
    supabase
      .from("work_sheet_columns")
      .select(
        "id, col_key, label, col_type, required, source, sheet_col, archived_at",
      )
      .eq("work_sheet_id", s.id)
      .order("col_order"),
    supabase
      .from("work_sheet_rows")
      .select("id, sheet_row, row_date, status, cells, errors, read_at")
      .eq("work_sheet_id", s.id)
      .eq("status", "invalid")
      .order("sheet_row")
      .limit(ROWS_SHOWN),
    supabase
      .from("work_sheet_rows")
      .select("id, sheet_row, row_date, status, cells, errors, read_at")
      .eq("work_sheet_id", s.id)
      // Good rows only: a row removed from the sheet is kept but no longer shown or counted.
      .eq("status", "ok")
      .order("row_date", { ascending: false, nullsFirst: false })
      .limit(ROWS_SHOWN),
  ]);
  if (cols.error || bad.error || latest.error)
    return { ok: false, message: "The sheet could not be loaded. Try again." };
  const row = (r: NonNullable<typeof bad.data>[number]): SheetRowView => ({
    id: r.id,
    sheet_row: r.sheet_row,
    row_date: r.row_date,
    status: r.status ?? "ok",
    cells:
      r.cells && typeof r.cells === "object" && !Array.isArray(r.cells)
        ? (r.cells as Record<string, unknown>)
        : {},
    errors: parseErrors(r.errors),
    read_at: r.read_at,
  });
  return {
    ok: true,
    sheet: {
      id: s.id,
      status: s.status,
      setup_by: s.setup_by,
      url: s.url,
      linked: s.linked_existing ?? false,
      rows_synced: s.rows_synced ?? 0,
      rows_invalid: s.rows_invalid ?? 0,
      last_synced_at: s.last_synced_at,
      last_sync_error: s.last_sync_error,
      make_requested_at: s.make_requested_at,
      columns: (cols.data ?? []).map((c) => ({
        id: c.id,
        col_key: c.col_key,
        label: c.label,
        col_type: asType(c.col_type),
        required: c.required ?? false,
        source: c.source ?? "template",
        sheet_col: c.sheet_col,
        archived: c.archived_at !== null,
      })),
      rows: [...(bad.data ?? []), ...(latest.data ?? [])]
        .slice(0, ROWS_SHOWN)
        .map(row),
    },
  };
}

const addSchema = z.strictObject({
  workSheetId: z.guid(),
  column: customColumnSchema,
});

/** HR adds a column: at the right end of the sheet, written by the next run. */
export async function addSheetColumn(input: unknown): Promise<SheetWrite> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = addSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the column",
    };
  const { workSheetId, column } = parsed.data;
  const supabase = await createClient();
  // col_key, col_order, source and added_by are the database's (the guard).
  const { data, error } = await supabase
    .from("work_sheet_columns")
    .insert({
      work_sheet_id: workSheetId,
      col_key: "",
      label: column.label,
      col_type: column.col_type,
      required: column.required,
      options: column.col_type === "list" ? column.options : null,
      col_order: 1,
    })
    .select("id");
  if (error)
    return {
      ok: false,
      message: said(
        error,
        "The column could not be added. Try again.",
        "Only HR adds columns.",
      ),
    };
  if (!data || data.length !== 1)
    return { ok: false, message: "Only HR adds columns." };
  return { ok: true };
}

/** HR turns an optional column off (archived; its cells stay in the sheet and the rows). */
export async function setSheetColumnOff(input: unknown): Promise<SheetWrite> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z
    .strictObject({ columnId: z.guid(), off: z.boolean() })
    .safeParse(input);
  if (!parsed.success)
    return { ok: false, message: "That column was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_sheet_columns")
    .update({ archived_at: parsed.data.off ? new Date().toISOString() : null })
    .eq("id", parsed.data.columnId)
    .select("id");
  if (error)
    return {
      ok: false,
      message: said(
        error,
        "The column could not be changed. Try again.",
        "Only HR changes columns.",
      ),
    };
  if (!data || data.length !== 1)
    return { ok: false, message: "Only HR changes columns." };
  return { ok: true };
}

/** Make the sheet now (HR for anyone; the person for their own, when it is theirs to make). */
export async function makeSheetNow(personId: unknown): Promise<SheetWrite> {
  const denied = await signedIn();
  if (denied) return denied;
  const id = z.guid().nullable().safeParse(personId);
  if (!id.success) return { ok: false, message: "That person was not found." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_work_sheet", {
    p_person_id: id.data ?? undefined,
  });
  if (error)
    return {
      ok: false,
      message: said(
        error,
        "The sheet could not be asked for. Try again.",
        "You cannot make this sheet.",
      ),
    };
  return { ok: true };
}
