import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import type { AlertBadgeCount } from "../../../tasks/_shared/alert-badges";
import type { IssueRow, IssueRound, Option, OwnerOption } from "./IssuesModel";

/**
 * Reads for the client issues section (P2-T07), as the signed-in person
 * (G-04, G-05): client_issues_select is "same as the brand".
 */

export type IssuesLoad =
  | {
      state: "ok";
      active: IssueRow[];
      closed: IssueRow[];
      /** More exist than are listed. */
      activeCut: boolean;
      closedCut: boolean;
      canWrite: boolean;
      /** The signed-in person. */
      meId: string;
      owners: OwnerOption[];
      departments: Option[];
      accountManager: { id: string; name: string } | null;
      alerts: Map<string, AlertBadgeCount>;
    }
  | { state: "no_access" }
  | { state: "error" };

export const ACTIVE_LIMIT = 100;
export const CLOSED_LIMIT = 20;

const COLUMNS =
  "id, summary, channel, severity, status, raised_on, due_at, responded_at, resolved_at, reopened_at, earlier_rounds, updated_at, " +
  "owner:people!client_issues_owner_id_fkey(id, full_name, display_name), " +
  "department:departments(id, name)";

interface RawPerson {
  id: string;
  full_name: string;
  display_name: string | null;
}

function toPerson(raw: RawPerson | null): { id: string; name: string } | null {
  return raw ? { id: raw.id, name: raw.display_name || raw.full_name } : null;
}

interface RawIssue {
  id: string;
  summary: string;
  channel: EnumValue<"contact_channel"> | null;
  severity: EnumValue<"severity"> | null;
  status: EnumValue<"issue_status"> | null;
  raised_on: string;
  due_at: string | null;
  responded_at: string | null;
  resolved_at: string | null;
  reopened_at: string | null;
  earlier_rounds: IssueRound[] | null;
  owner: RawPerson | null;
  department: { id: string; name: string } | null;
  updated_at: string;
}

function toIssue(raw: RawIssue): IssueRow {
  return {
    ...raw,
    severity: raw.severity ?? "medium",
    status: raw.status ?? "open",
    earlier_rounds: raw.earlier_rounds ?? [],
    owner: toPerson(raw.owner),
  };
}

function rows(data: unknown): IssueRow[] {
  return ((data ?? []) as RawIssue[]).map(toIssue);
}

export async function loadIssues(
  brandId: string,
  canWrite: boolean,
  focusId?: string,
): Promise<IssuesLoad> {
  const me = await requireMe();
  const supabase = await createClient();
  const [brand, active, closed] = await Promise.all([
    supabase
      .from("brands")
      .select(
        "id, manager:people!brands_account_manager_id_fkey(id, full_name, display_name)",
      )
      .eq("id", brandId)
      .maybeSingle(),
    supabase
      .from("client_issues")
      .select(COLUMNS)
      .eq("brand_id", brandId)
      .in("status", ["open", "responded"])
      .order("status", { ascending: true })
      .order("due_at", { ascending: true, nullsFirst: true })
      .limit(ACTIVE_LIMIT + 1),
    supabase
      .from("client_issues")
      .select(COLUMNS)
      .eq("brand_id", brandId)
      .in("status", ["resolved", "cancelled"])
      .order("updated_at", { ascending: false })
      .limit(CLOSED_LIMIT + 1),
  ]);
  if (brand.error || active.error || closed.error) return { state: "error" };
  if (!brand.data) return { state: "no_access" };

  const activeRows = rows(active.data);
  const closedRows = rows(closed.data);
  const load = {
    state: "ok" as const,
    active: activeRows.slice(0, ACTIVE_LIMIT),
    closed: closedRows.slice(0, CLOSED_LIMIT),
    activeCut: activeRows.length > ACTIVE_LIMIT,
    closedCut: closedRows.length > CLOSED_LIMIT,
  };

  // The issue a link names is listed even when it is past the limits.
  if (
    isUuid(focusId) &&
    ![...load.active, ...load.closed].some((i) => i.id === focusId)
  ) {
    const one = await supabase
      .from("client_issues")
      .select(COLUMNS)
      .eq("brand_id", brandId)
      .eq("id", focusId)
      .maybeSingle();
    if (one.data) {
      const issue = toIssue(one.data as unknown as RawIssue);
      const open = issue.status === "open" || issue.status === "responded";
      (open ? load.active : load.closed).unshift(issue);
    }
  }

  const ids = [...load.active, ...load.closed].map((i) => i.id);
  const [owners, departments, alerts] = await Promise.all([
    canWrite
      ? supabase.rpc("client_issue_owners", { p_brand_id: brandId })
      : { data: [], error: null },
    canWrite
      ? supabase.from("departments").select("id, code, name")
      : { data: [], error: null },
    ids.length
      ? supabase.rpc("alert_badges_for", {
          p_keys: ids.map((id) => ({
            record_type: "client_issue",
            record_id: id,
          })),
        })
      : { data: [], error: null },
  ]);
  if (owners.error || departments.error) return { state: "error" };

  // A badge is a hint: without it the issue still shows (as tasks/_shared).
  const alertMap = new Map<string, AlertBadgeCount>();
  if (!alerts.error && Array.isArray(alerts.data)) {
    for (const row of alerts.data) {
      alertMap.set(row.record_id, {
        recordId: row.record_id,
        open: row.open_count,
        severity: row.top_severity,
        alertId: row.newest_alert_id,
      });
    }
  }
  return {
    ...load,
    canWrite,
    meId: me.person.id,
    accountManager: toPerson(
      (brand.data as unknown as { manager: RawPerson | null }).manager,
    ),
    owners: (
      (owners.data ?? []) as {
        person_id: string;
        person_name: string;
        has_login: boolean;
      }[]
    ).map((o) => ({
      id: o.person_id,
      label: o.person_name,
      hasLogin: o.has_login,
    })),
    departments: inMenuOrder(
      (departments.data ?? []) as { id: string; code: string; name: string }[],
    ).map((d) => ({ id: d.id, label: d.name })),
    alerts: alertMap,
  };
}
