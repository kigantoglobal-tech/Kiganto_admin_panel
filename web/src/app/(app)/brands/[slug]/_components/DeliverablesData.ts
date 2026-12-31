import { cache } from "react";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type AlertBadgeCount,
  loadAlertBadges,
} from "../../../tasks/_shared/alert-badges";
import { istToday } from "../../../updates/_lib/dates";
import {
  type DeliverableRow,
  type LoadedScope,
  loadedScopes,
  SCOPE_COLUMNS,
  type ScopeRow,
  type SowPeriod,
} from "./DeliverablesModel";

/**
 * Reads for the "This month" strip (P2-T04), as the signed-in person (G-04):
 * brand_deliverables answers whoever can open the brand, but Sales Ops.
 */

/** This month and the five before it. */
export const MONTHS = 6;

export type DeliverablesLoad =
  | {
      state: "ok";
      today: string;
      month: string;
      current: DeliverableRow[];
      /** Newest first; only months that have lines. */
      earlier: { month: string; rows: DeliverableRow[] }[];
      sows: SowPeriod[];
      /** Signed scopes from a file that are not over. */
      loaded: LoadedScope[];
      alerts: Map<string, AlertBadgeCount>;
    }
  | { state: "no_access" }
  | { state: "error" };

/** Read once for one page: the table of the scope and the lines below it both need it. */
export const loadDeliverables = cache(async function loadDeliverables(
  brandId: string,
): Promise<DeliverablesLoad> {
  await requireMe();
  const supabase = await createClient();
  const [lines, sows] = await Promise.all([
    supabase.rpc("brand_deliverables", {
      p_brand_id: brandId,
      p_months: MONTHS,
    }),
    supabase
      .from("sows")
      .select(`${SCOPE_COLUMNS}, opportunity_id`)
      .eq("brand_id", brandId)
      .order("version", { ascending: false })
      .limit(50),
  ]);
  if (lines.error)
    return { state: lines.error.code === "42501" ? "no_access" : "error" };
  if (sows.error) return { state: "error" };
  const rows = (lines.data ?? []) as DeliverableRow[];
  const today = istToday();
  const month = `${today.slice(0, 7)}-01`;
  const current = rows.filter((row) => row.month === month);
  const months = [...new Set(rows.map((row) => row.month))].filter(
    (m) => m < month,
  );
  return {
    state: "ok",
    today,
    month,
    current,
    earlier: months
      .sort()
      .reverse()
      .map((m) => ({ month: m, rows: rows.filter((r) => r.month === m) })),
    sows: (sows.data ?? []) as SowPeriod[],
    loaded: loadedScopes((sows.data ?? []) as unknown as ScopeRow[], today),
    alerts: await loadAlertBadges(
      "monthly_deliverable",
      current.map((row) => row.id),
    ),
  };
});
