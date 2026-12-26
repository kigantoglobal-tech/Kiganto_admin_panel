import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { readsAudit } from "./access";

/** How many changes are read for all rows of the table together. */
const LIMIT = 300;

const imageSchema = z.record(z.string(), z.unknown());
const rowSchema = z.object({
  id: z.number(),
  at: z.string(),
  before: imageSchema,
  after: imageSchema,
  actor: z
    .object({ display_name: z.string().nullable(), full_name: z.string() })
    .nullable(),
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
 * The changes of a configuration table whose rows have a text key (settings,
 * alert_rules), newest first, by key. null: this person does not read the
 * log, or it could not be read.
 */
export async function loadHistory(
  table: "settings" | "alert_rules",
  key: "key" | "code",
): Promise<ReadonlyMap<string, Change[]> | null> {
  const me = await requireMe();
  if (!readsAudit(me.role)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_log")
    .select(
      "id, at, before, after, actor:people!audit_log_actor_id_fkey(display_name, full_name)",
    )
    .eq("table_name", table)
    .eq("action", "update")
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(LIMIT);
  const rows = z.array(rowSchema).safeParse(data);
  if (error || !rows.success) {
    console.warn(`[audit] history ${table}: ${error?.code || "shape"}`);
    return null;
  }
  const byKey = new Map<string, Change[]>();
  for (const row of rows.data) {
    const name = String(row.after[key]);
    const list = byKey.get(name) ?? [];
    list.push({
      id: row.id,
      at: row.at,
      by: row.actor && (row.actor.display_name ?? row.actor.full_name),
      before: row.before,
      after: row.after,
    });
    byKey.set(name, list);
  }
  return byKey;
}
