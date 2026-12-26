import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { Holiday } from "./model";

const rowSchema = z.object({
  id: z.string(),
  day: z.string(),
  name: z.string(),
  added_at: z.string(),
  updated_at: z.string(),
});

/** Every holiday on the list, in order of the days; null when it could not be read. RLS leaves removed ones out. */
export async function loadHolidays(): Promise<Holiday[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("holidays")
    .select("id, day, name, added_at, updated_at")
    .order("day")
    .limit(1000);
  const rows = z.array(rowSchema).safeParse(data);
  if (error || !rows.success) {
    console.warn(`[holidays] read: ${error?.code || "shape"}`);
    return null;
  }
  return rows.data;
}
