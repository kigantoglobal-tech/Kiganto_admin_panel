import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

export interface RunsSummary {
  /** Has any sync run been recorded? */
  any: boolean;
  /** Failed runs that started in the last 24 hours. */
  failed: number;
}

/** What the Portal Admin's home says about the runs on /admin/sync-runs. null: could not be read. */
export async function loadRunsSummary(now: Date): Promise<RunsSummary | null> {
  await requireMe();
  const supabase = await createClient();
  const since = new Date(now.getTime() - 86_400_000).toISOString();
  const [last, failed] = await Promise.all([
    supabase.from("sync_runs").select("id").limit(1),
    supabase
      .from("sync_runs")
      .select("id", { count: "exact", head: true })
      .eq("status", "failed")
      .gte("started_at", since),
  ]);
  const error = last.error ?? failed.error;
  if (error || failed.count === null) {
    console.warn(`[sync-runs] summary: ${error?.code || "no code"}`);
    return null;
  }
  return {
    any: last.data !== null && last.data.length > 0,
    failed: failed.count,
  };
}
