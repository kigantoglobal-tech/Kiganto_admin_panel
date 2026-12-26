import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { rowToSetting, type Setting, settingSchema } from "./settings";

/** Every settings key, as the person: null when it could not be read. */
export async function loadSettings(): Promise<Setting[] | null> {
  await requireMe();
  const supabase = await createClient();
  // Not in the generated types until the coordinator regenerates them (P4-T11).
  const { data, error } = await supabase.rpc("settings_overview" as never);
  const rows = z.array(settingSchema).safeParse(data);
  if (error || !rows.success || rows.data.length === 0) {
    console.warn(`[settings] read: ${error?.code || "shape"}`);
    return null;
  }
  return rows.data.map(rowToSetting);
}

const holidaySchema = z.object({ day: z.string(), name: z.string() });
export type Holiday = z.infer<typeof holidaySchema>;

/** The holidays from today (IST) on. */
export async function loadHolidays(now: Date): Promise<Holiday[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("holidays")
    .select("day, name")
    .gte("day", istDateKey(now))
    .order("day")
    .limit(30);
  const rows = z.array(holidaySchema).safeParse(data);
  if (error || !rows.success) {
    console.warn(`[settings] holidays: ${error?.code || "shape"}`);
    return null;
  }
  return rows.data;
}
