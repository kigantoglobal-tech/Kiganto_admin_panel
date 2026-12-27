import type { AppRole } from "@/lib/enums";

/**
 * Who sees what on /updates (docs/04 §3 "Daily updates", docs/09 §4). UI
 * only: RLS and public.daily_update_board decide every row (G-04).
 *
 * - mine    everyone but the Portal Admin writes their own update (O W);
 * - team    the line: Founder and Business Head (R), DMH, Operations Head,
 *           Head of Sales and Team Leads (S), and anyone with direct reports;
 * - status  HR: submitted, late or missing for everyone, never the content
 *           (docs/04 §6).
 *
 * /updates/weekly: Team Lead and above (docs/09 §4, docs/04 §3 "Weekly
 * summaries": Founder, BH R; DMH, OH, Head of Sales S; Team Lead S W).
 */
export type UpdatesView = "mine" | "team" | "status";

const TEAM_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "team_lead",
];

/**
 * May this role write a daily update? Everyone but the Portal Admin, who
 * delivers no work (docs/04 §3). The database asks the same
 * (private.writes_daily_updates): such a role never owes one, is not reminded
 * and raises no alert.
 */
export function writesDailyUpdates(role: AppRole): boolean {
  return role !== "portal_admin";
}

export function updatesViews(
  role: AppRole,
  hasReports: boolean,
): UpdatesView[] {
  if (!writesDailyUpdates(role)) return [];
  const views: UpdatesView[] = ["mine"];
  if (TEAM_ROLES.includes(role) || hasReports) views.push("team");
  if (role === "hr") views.push("status");
  return views;
}

/** The view to open: the one asked for if allowed; else team for the exempt top roles, else mine. */
export function pickView(
  asked: string | undefined,
  views: readonly UpdatesView[],
  exempt: boolean,
): UpdatesView | null {
  if (views.length === 0) return null;
  if (asked && (views as readonly string[]).includes(asked)) {
    return asked as UpdatesView;
  }
  if (exempt && views.includes("team")) return "team";
  return views[0];
}

export const WEEKLY_ROLES: readonly AppRole[] = TEAM_ROLES;

export function weeklyAccess(role: AppRole): boolean {
  return WEEKLY_ROLES.includes(role);
}
