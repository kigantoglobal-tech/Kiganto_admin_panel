import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { readsAudit } from "./access";

const imageSchema = z.record(z.string(), z.unknown());
const rowSchema = z.object({
  key: z.string(),
  id: z.number(),
  at: z.string(),
  changed_by: z.string().nullable(),
  before: imageSchema,
  after: imageSchema,
});

export interface Change {
  id: number;
  at: string;
  /** null: no person was signed in (a job or a release). */
  by: string | null;
  before: Record<string, unknown>;
  after: Record<string, unknown>;
}

/**
 * The newest five changes of each setting or alert rule, by its key: each has
 * its own five, however often the others change (public.config_changes). null:
 * this person does not read the log, or it could not be read.
 */
export async function loadHistory(
  table: "settings" | "alert_rules",
): Promise<ReadonlyMap<string, Change[]> | null> {
  const me = await requireMe();
  if (!readsAudit(me.role)) return null;
  const supabase = await createClient();
  // Not in the generated types until the coordinator regenerates them (P4-T11 round 2).
  const { data, error } = await supabase.rpc(
    "config_changes" as never,
    { p_table: table } as never,
  );
  const rows = z.array(rowSchema).safeParse(data);
  if (error || !rows.success) {
    console.warn(`[audit] history ${table}: ${error?.code || "shape"}`);
    return null;
  }
  const byKey = new Map<string, Change[]>();
  for (const { key, changed_by: by, ...change } of rows.data)
    byKey.set(key, [...(byKey.get(key) ?? []), { ...change, by }]);
  return byKey;
}
