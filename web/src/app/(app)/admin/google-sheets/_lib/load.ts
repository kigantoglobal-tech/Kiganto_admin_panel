import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type Choice,
  connectsSheets,
  countSchema,
  fileSchema,
  type Kind,
  kindSchema,
  type OpenRow,
  type Question,
  questionSchema,
  type RowCount,
  rowSchema,
  type SheetFile,
  type SheetTab,
  tabSchema,
  untyped,
} from "./sheets";

export interface SheetsData {
  /** null: could not be read. */
  files: SheetFile[] | null;
  tabs: SheetTab[];
  /** Rows that are not saved, the first 500; those that left the sheet are only counted. */
  rows: OpenRow[];
  counts: RowCount[];
  /** Rows that wait for an answer of the person who is signed in. */
  questions: Question[];
  kinds: Kind[];
  people: Choice[];
  departments: Choice[];
  /** The address to share a sheet with; null: no key is stored. */
  address: string | null;
}

/** Everything as the signed-in person: RLS says which sheets are theirs to see. */
export async function loadSheets(): Promise<SheetsData> {
  const me = await requireMe();
  const db = untyped(await createClient());
  const [
    files,
    tabs,
    rows,
    counts,
    questions,
    kinds,
    people,
    departments,
    address,
  ] = await Promise.all([
    db
      .from("sheet_files")
      .select(
        "id, file_id, title, status, error, fails, last_ok_at, prepare, share_note, share_warning",
      )
      .neq("status", "off")
      .order("created_at"),
    db
      .from("sheet_tabs")
      .select(
        "id, file_id, title, kind, department_id, person_id, status, stopped_for, notes, preview, rows_total, saved_at",
      )
      .order("gid"),
    db
      .from("sheet_rows")
      .select("id, tab_id, row_no, status, message")
      .in("status", ["incomplete", "waiting", "refused"])
      .order("row_no")
      .limit(500),
    db.rpc("sheet_counts"),
    db.rpc("sheet_questions"),
    db.rpc("sheet_kinds"),
    db
      .from("people")
      .select("id, full_name, display_name")
      .neq("employment_status", "exited")
      .order("full_name"),
    db.from("departments").select("id, name").order("name"),
    connectsSheets(me.role)
      ? db.rpc("sheets_address")
      : Promise.resolve({ data: null, error: null }),
  ]);
  for (const [what, r] of Object.entries({
    files,
    tabs,
    rows,
    counts,
    questions,
    kinds,
    people,
  }))
    if (r.error)
      console.warn(`[google-sheets] ${what}: ${r.error.code || "no code"}`);
  const list = <T>(schema: z.ZodType<T>, data: unknown): T[] | null => {
    const parsed = z.array(schema).safeParse(data);
    return parsed.success ? parsed.data : null;
  };
  const readTabs = list(tabSchema, tabs.data);
  return {
    files:
      files.error || tabs.error || readTabs === null
        ? null
        : list(fileSchema, files.data),
    tabs: readTabs ?? [],
    rows: list(rowSchema, rows.data) ?? [],
    counts: list(countSchema, counts.data) ?? [],
    questions: list(questionSchema, questions.data) ?? [],
    kinds: list(kindSchema, kinds.data) ?? [],
    people: (
      list(
        z.object({
          id: z.string(),
          full_name: z.string(),
          display_name: z.string().nullable(),
        }),
        people.data,
      ) ?? []
    ).map((p) => ({ id: p.id, name: p.full_name })),
    departments:
      list(z.object({ id: z.string(), name: z.string() }), departments.data) ??
      [],
    address: typeof address.data === "string" ? address.data : null,
  };
}
