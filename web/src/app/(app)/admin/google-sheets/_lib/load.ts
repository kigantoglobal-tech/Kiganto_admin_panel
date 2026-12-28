import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type Choice,
  connectsSheets,
  fileSchema,
  type Kind,
  kindSchema,
  type OpenRow,
  rowSchema,
  type SheetFile,
  type SheetTab,
  tabSchema,
} from "./sheets";

export interface SheetsData {
  /** null: could not be read. */
  files: SheetFile[] | null;
  tabs: SheetTab[];
  /** Rows that are not saved, the first 500. */
  rows: OpenRow[];
  kinds: Kind[];
  people: Choice[];
  departments: Choice[];
  /** The address to share a sheet with; null: no key is stored. */
  address: string | null;
}

/** The tables of this page are not in types/database.ts before it is made again. */
export async function sheetsClient(): Promise<SupabaseClient> {
  return (await createClient()) as unknown as SupabaseClient;
}

/** Everything as the signed-in person: RLS says which sheets are theirs to see. */
export async function loadSheets(): Promise<SheetsData> {
  const me = await requireMe();
  const db = await sheetsClient();
  const [files, tabs, rows, kinds, people, departments, address] =
    await Promise.all([
      db
        .from("sheet_files")
        .select("id, file_id, title, status, error, fails, last_ok_at, prepare")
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
        .select("tab_id, row_no, status, message")
        .neq("status", "saved")
        .order("row_no")
        .limit(500),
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
  for (const [what, r] of Object.entries({ files, tabs, rows, kinds, people }))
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
