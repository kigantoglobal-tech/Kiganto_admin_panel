import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { type HistoryRow, historyRowSchema } from "./contract";

/** How many imports the history shows, newest first. */
export const HISTORY_LIMIT = 50;

/**
 * The import history, read as the signed-in person (P1-T18 contract,
 * "Listing"): RLS shows the person's own imports, and every import to the
 * Founder, the Business Head and the Portal Admin. The uploader's name comes
 * through `people`, which RLS also decides (null when not visible).
 *
 * The problems of each import are not read here (up to 500 per import):
 * the page asks for one import's problems when they are opened.
 *
 * Null when the database could not answer, or answered another shape.
 */
export async function loadHistory(): Promise<HistoryRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("imports")
    .select(
      "id, sheet, file_name, status, rows_total, rows_ok, rows_error, applied_at, created_at, updated_at, created_by, creator:people!imports_created_by_fkey(full_name, display_name)",
    )
    .order("created_at", { ascending: false })
    .limit(HISTORY_LIMIT);
  if (error) {
    console.warn(`[imports] history: ${error.code || "no code"}`);
    return null;
  }
  const rows = z.array(historyRowSchema).safeParse(data);
  if (!rows.success) {
    console.warn("[imports] history: unexpected shape");
    return null;
  }
  return rows.data;
}
