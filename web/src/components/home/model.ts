import type { AppRole } from "@/lib/enums";
import { istDateKey } from "@/lib/format";

/**
 * The role home pages (P1-T19, docs/04 §2), pure parts: which layout a
 * role_profiles.home_page value opens, and how the home counts work data.
 * Every count here is over rows the database returned to the signed-in
 * person (RLS decides, G-04); nothing is estimated and nothing is an alert
 * (G-16: alerts come only from the alert engine's rows).
 */

/** The home layouts: one component each in components/home. */
export type HomeLayout = "leadership" | "manager" | "personal" | "admin";

/**
 * role_profiles.home_page is "home/<layout>" (checked by the database since
 * migration 20261224100000_19_home_page_check, P1-T04b security R2-L3). The
 * seeded value is home/<app_role>. This is the only place that turns it into
 * a layout; it is never used as a URL.
 */
export const HOME_PAGE_PATTERN = /^home\/[a-z_]+$/;

const LAYOUT_OF: Readonly<Record<string, HomeLayout>> = {
  founder: "leadership",
  business_head: "leadership",
  digital_marketing_head: "manager",
  operations_head: "manager",
  sales_head: "manager",
  team_lead: "manager",
  sales_exec: "personal",
  sales_ops: "personal",
  account_manager: "personal",
  employee: "personal",
  hr: "personal",
  talent: "personal",
  finance: "personal",
  portal_admin: "admin",
  // Layout names are accepted too, so an admin can point a role at a layout.
  leadership: "leadership",
  manager: "manager",
  personal: "personal",
  admin: "admin",
};

export interface HomeChoice {
  layout: HomeLayout;
  /** The home_page value was missing, malformed or unknown: the personal home (own work only) is shown. */
  fallback: boolean;
}

/**
 * The layout for a home_page value. Anything missing, malformed or unknown
 * opens the personal home, which shows only the person's own work: the safe
 * default, since it widens nothing.
 */
export function homeLayoutFor(homePage: string | null | undefined): HomeChoice {
  if (!homePage || !HOME_PAGE_PATTERN.test(homePage)) {
    return { layout: "personal", fallback: true };
  }
  const layout = LAYOUT_OF[homePage.slice("home/".length)];
  return layout
    ? { layout, fallback: false }
    : { layout: "personal", fallback: true };
}

/** HR's home also shows "submitted or missing" for everyone (docs/04 §3 Daily updates). */
export function showsUpdateStatusBoard(role: AppRole): boolean {
  return role === "hr";
}

// ---------------------------------------------------------------- tasks

/** As the alert engine's task_overdue rule (09_alert_rules_work.sql): finished means approved, closed or cancelled. */
export const FINISHED_TASK_STATUSES = [
  "approved",
  "closed",
  "cancelled",
] as const;
export const WAITING_APPROVAL_STATUSES = ["submitted", "under_review"] as const;

export interface TaskLike {
  status: string;
  due_at: string;
}

export function isFinishedTask(status: string): boolean {
  return (FINISHED_TASK_STATUSES as readonly string[]).includes(status);
}

/** The end of the IST calendar day `day` (YYYY-MM-DD), as an instant. */
export function istDayEnd(day: string): Date {
  const start = new Date(`${day}T00:00:00+05:30`);
  return new Date(start.getTime() + 86_400_000);
}

/** The end of the week (Sunday, IST) that holds `day`, as an instant. */
export function istWeekEnd(day: string): Date {
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return new Date(istDayEnd(day).getTime() + (6 - weekday) * 86_400_000);
}

/** Whole days in India since a moment, in words: "12 days". */
export function daysWaiting(since: string, now: Date): string {
  const day = (at: Date | string) =>
    Date.parse(`${istDateKey(at)}T00:00:00Z`) / 86_400_000;
  const days = Math.max(0, day(now) - day(since));
  return days === 0 ? "since today" : plural(days, "day");
}

export interface TaskCounts {
  /** Not finished. */
  open: number;
  /** Not finished and due before now. */
  overdue: number;
  /** Not finished, due from now to the end of today (IST); overdue ones are not counted twice. */
  dueToday: number;
  /** Not finished, due from tomorrow to Sunday (IST). */
  dueWeek: number;
  /** Submitted or under review: waiting for the reviewer's approval. */
  waitingApproval: number;
}

export function countTasks(
  rows: readonly TaskLike[],
  now: Date,
  today: string,
): TaskCounts {
  const end = istDayEnd(today).getTime();
  const week = istWeekEnd(today).getTime();
  const at = now.getTime();
  const counts: TaskCounts = {
    open: 0,
    overdue: 0,
    dueToday: 0,
    dueWeek: 0,
    waitingApproval: 0,
  };
  for (const row of rows) {
    if (isFinishedTask(row.status)) continue;
    counts.open += 1;
    const due = new Date(row.due_at).getTime();
    if (due < at) counts.overdue += 1;
    else if (due < end) counts.dueToday += 1;
    else if (due < week) counts.dueWeek += 1;
    if ((WAITING_APPROVAL_STATUSES as readonly string[]).includes(row.status)) {
      counts.waitingApproval += 1;
    }
  }
  return counts;
}

/** The rows to list: open ones, nearest due first (overdue on top). */
export function nextTasks<T extends TaskLike>(
  rows: readonly T[],
  limit: number,
): T[] {
  return rows
    .filter((row) => !isFinishedTask(row.status))
    .sort((a, b) => (a.due_at < b.due_at ? -1 : a.due_at > b.due_at ? 1 : 0))
    .slice(0, limit);
}

// ---------------------------------------------------------------- alerts

export const SEVERITIES = ["critical", "high", "medium", "low"] as const;
export type Severity = (typeof SEVERITIES)[number];
/** Alert states that still need someone (spec alert_state). */
export const OPEN_ALERT_STATES = ["open", "acknowledged", "snoozed"] as const;

export type SeverityCounts = Record<Severity, number>;

export function countBySeverity(
  rows: readonly { severity: string }[],
): SeverityCounts {
  const counts: SeverityCounts = { critical: 0, high: 0, medium: 0, low: 0 };
  for (const row of rows) {
    if ((SEVERITIES as readonly string[]).includes(row.severity)) {
      counts[row.severity as Severity] += 1;
    }
  }
  return counts;
}

/** Highest severity first, then the oldest. */
export function sortAlerts<
  T extends { severity: string; first_seen_at: string },
>(rows: readonly T[]): T[] {
  const rank = (s: string) => {
    const i = (SEVERITIES as readonly string[]).indexOf(s);
    return i < 0 ? SEVERITIES.length : i;
  };
  return [...rows].sort(
    (a, b) =>
      rank(a.severity) - rank(b.severity) ||
      (a.first_seen_at < b.first_seen_at ? -1 : 1),
  );
}

/**
 * Where an alert opens. link_path is set by the alert engine (spec @sys), but
 * only an app path is followed (one leading "/", no "//" or backslash);
 * anything else opens the alert's own home section instead.
 */
export function alertHref(linkPath: string, linkQuery: string | null): string {
  if (!/^\/(?![/\\])[^\\\s]*$/.test(linkPath) || linkPath.includes("//")) {
    return "/";
  }
  if (!linkQuery) return linkPath;
  const query = linkQuery.replace(/^\?/, "");
  if (!/^[A-Za-z0-9._~&=%+-]*$/.test(query) || query === "") return linkPath;
  return `${linkPath}${linkPath.includes("?") ? "&" : "?"}${query}`;
}

// ---------------------------------------------------------------- updates

/** public.daily_update_board statuses (P1-T15): decided in SQL (G-09), only counted here. */
export interface BoardStatusRow {
  person_id: string;
  day: string;
  status: string;
}

export interface BoardCounts {
  /** People with a cell today. */
  people: number;
  submitted: number;
  late: number;
  /** Past the cut-off with nothing submitted: "Update not submitted" (G-10). */
  missing: number;
  dueToday: number;
  /** "Update not submitted" cells in the whole range (the last 7 days). */
  missingInRange: number;
}

export function countBoard(
  rows: readonly BoardStatusRow[],
  today: string,
  excludePersonId: string | null,
): BoardCounts {
  const counts: BoardCounts = {
    people: 0,
    submitted: 0,
    late: 0,
    missing: 0,
    dueToday: 0,
    missingInRange: 0,
  };
  const people = new Set<string>();
  for (const row of rows) {
    if (row.person_id === excludePersonId) continue;
    if (row.status === "missing") counts.missingInRange += 1;
    if (row.day !== today) continue;
    people.add(row.person_id);
    if (row.status === "submitted") counts.submitted += 1;
    else if (row.status === "late") counts.late += 1;
    else if (row.status === "missing") counts.missing += 1;
    else if (row.status === "due") counts.dueToday += 1;
  }
  counts.people = people.size;
  return counts;
}

// ---------------------------------------------------------------- units

/** The four business units of the Founder and Business Head grid (docs/04 §2), in spec order. */
export const GRID_UNITS = ["agency", "studio", "ai_studio", "tech"] as const;
export type GridUnit = (typeof GRID_UNITS)[number];

export function isGridUnit(code: string): code is GridUnit {
  return (GRID_UNITS as readonly string[]).includes(code);
}

/** Plural words for a count: "1 task", "3 tasks". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
