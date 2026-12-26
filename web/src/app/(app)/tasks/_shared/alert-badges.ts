import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

export interface AlertBadgeCount {
  recordId: string;
  open: number;
  severity: string;
  /** The newest of them, which the badge opens. */
  alertId?: string;
}

/**
 * Open alerts per record, read as the signed-in person through
 * public.alert_badges_for (P1-T13: RLS decides which alerts count). An empty
 * map when there is nothing to ask or the call fails: an alert badge is a
 * hint, and the record itself is still shown.
 */
export async function loadAlertBadges(
  recordType:
    | "task"
    | "project"
    | "brand"
    | "meeting"
    | "content_item"
    | "monthly_deliverable"
    | "opportunity"
    | "ad_account"
    | "ad_creative"
    | "client_report"
    | "monthly_deliverable"
    | "person"
    | "social_account"
    | "studio_item",
  ids: readonly string[],
): Promise<Map<string, AlertBadgeCount>> {
  await requireMe();
  const map = new Map<string, AlertBadgeCount>();
  const keys = [...new Set(ids)].slice(0, 500);
  if (keys.length === 0) return map;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("alert_badges_for", {
    p_keys: keys.map((id) => ({ record_type: recordType, record_id: id })),
  });
  if (error || !Array.isArray(data)) return map;
  for (const row of data) {
    map.set(row.record_id, {
      recordId: row.record_id,
      open: row.open_count,
      severity: row.top_severity,
      alertId: row.newest_alert_id,
    });
  }
  return map;
}
