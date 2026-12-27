import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { LifeContract, LifeEvent } from "./life";

/** The brand's contracts that run, are paused or have ended, and what happened to them; null when a read failed. */
export async function loadContractLife(
  brandId: string,
): Promise<{ contracts: LifeContract[]; events: LifeEvent[] } | null> {
  await requireMe();
  const supabase = await createClient();
  const [contracts, events] = await Promise.all([
    supabase
      .from("contracts")
      .select(
        "id, number, status, end_on, paused_on, status_reason, end_decided_at, end_reason, ended_at, updated_at",
      )
      .eq("brand_id", brandId)
      .in("status", ["active", "paused", "ended"])
      .order("start_on", { ascending: false })
      .limit(100),
    supabase.rpc("contract_history", { p_brand_id: brandId }),
  ]);
  if (contracts.error || events.error || !contracts.data) return null;
  return {
    contracts: contracts.data as unknown as LifeContract[],
    events: (events.data ?? []) as unknown as LifeEvent[],
  };
}
