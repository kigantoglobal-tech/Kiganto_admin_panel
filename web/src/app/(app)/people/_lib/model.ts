import type { AppRole, EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { isTop } from "@/lib/top";

/**
 * People (docs/02 F21, docs/04 §3): the shapes the pages share, and what is
 * worked out from them. Nothing here decides access: the database does (G-04).
 */

export interface Place {
  id: string;
  name: string;
}

export interface DirectoryRow {
  id: string;
  name: string;
  fullName: string;
  email: string;
  role: AppRole;
  designation: string | null;
  unit: Place | null;
  department: Place | null;
  manager: Place | null;
  status: EnumValue<"employment_status">;
  phone: string | null;
  location: string | null;
}

export interface DirectoryFilters {
  q: string;
  department: string;
  role: string;
  /** "" is everyone who works here now; "exited" is offered to HR and the top. */
  status: string;
  /** Only from a link: everyone of one unit. */
  unit?: string;
}

export function filterDirectory(
  rows: readonly DirectoryRow[],
  filters: DirectoryFilters,
): DirectoryRow[] {
  const words = filters.q.toLowerCase().split(/\s+/).filter(Boolean);
  return rows.filter((row) => {
    if (
      filters.status ? row.status !== filters.status : row.status === "exited"
    )
      return false;
    if (filters.department && row.department?.id !== filters.department)
      return false;
    if (filters.unit && row.unit?.id !== filters.unit) return false;
    if (filters.role && row.role !== filters.role) return false;
    const text = [row.name, row.fullName, row.email, row.designation]
      .join(" ")
      .toLowerCase();
    return words.every((word) => text.includes(word));
  });
}

/** How many people work in each unit now; a unit nobody is in counts 0. */
export function headcount(
  rows: readonly Pick<DirectoryRow, "status" | "unit">[],
  units: readonly Place[],
): { id: string; name: string; people: number }[] {
  const here = rows.filter((r) => r.status !== "exited");
  const lost = here.filter((r) => !units.some((u) => u.id === r.unit?.id));
  return [
    ...units.map((u) => ({
      ...u,
      people: here.filter((r) => r.unit?.id === u.id).length,
    })),
    ...(lost.length > 0
      ? [{ id: "none", name: "Unit not recorded", people: lost.length }]
      : []),
  ];
}

/** Roles that may list people who have left (UI only). */
export function seesLeavers(role: AppRole): boolean {
  return keepsRecords(role);
}

/**
 * "On notice" and "on leave" are for HR, the Founder and the Business Head;
 * for everyone else such a person is active (docs/04 §6, decided 2026-12-26).
 * The loaders apply it, so the real status never reaches the page.
 */
export function shownStatus(
  status: EnumValue<"employment_status">,
  viewer: AppRole,
): EnumValue<"employment_status"> {
  return (status === "notice" || status === "on_leave") && !seesLeavers(viewer)
    ? "active"
    : status;
}

export interface PersonDetail {
  id: string;
  name: string;
  full_name: string;
  display_name: string | null;
  work_email: string;
  role: AppRole;
  unit: Place | null;
  department: Place | null;
  manager: Place | null;
  designation: string | null;
  employee_code: string | null;
  probation_ends_on: string | null;
  employment_status: EnumValue<"employment_status">;
  employment_type: EnumValue<"employment_type"> | null;
  joined_on: string | null;
  /** Null for whoever does not see "on notice" (shownStatus). */
  exit_on: string | null;
  work_phone: string | null;
  location: string | null;
  daily_update_required: boolean | null;
  capacity_points_per_week: number | null;
  working_days: number[] | null;
}

export const LEAVE_KINDS = ["casual", "sick", "earned", "unpaid"] as const;
export const LEAVE_LABEL: Readonly<Record<string, string>> = {
  casual: "Casual leave",
  sick: "Sick leave",
  earned: "Earned leave",
  unpaid: "Unpaid leave",
};

export interface LeaveRow {
  id: string;
  person: Place;
  from_date: string;
  to_date: string;
  kind: string;
  reason: string | null;
  status: EnumValue<"leave_status">;
  decider: Place | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  /** The person's own working days in it; null when it could not be worked out. */
  working_days: number | null;
  can_decide: boolean;
  /** While it waits: who is asked to decide, in words ("The Business Head or HR"). */
  decides: string | null;
}

/** The checklist item that follows "documents complete" (setup.role_profiles, 28_people). */
export function isDocumentsItem(item: string): boolean {
  return item.startsWith("Joining documents");
}

/**
 * The button that takes a request back, if there is one: the person's own
 * while it waits or is still ahead; once leave has started, HR's only, and
 * never their own (guard_leave_requests decides).
 */
export function cancelLabel(
  row: Pick<LeaveRow, "status" | "from_date">,
  viewer: { own: boolean; hr: boolean; today: string },
): "Withdraw" | "Cancel leave" | null {
  if (viewer.own && row.status === "pending") return "Withdraw";
  if (row.status !== "approved") return null;
  if (viewer.own) return row.from_date > viewer.today ? "Cancel leave" : null;
  return viewer.hr ? "Cancel leave" : null;
}

/** "Mon 4 Jan to Wed 6 Jan", or one day. */
export function daysText(from: string, to: string): string {
  return from === to
    ? formatDate(from)
    : `${formatDate(from)} to ${formatDate(to)}`;
}

export function workingDaysText(days: number | null): string {
  if (days === null) return "working days not known";
  return days === 1 ? "1 working day" : `${days} working days`;
}

export interface HrRequestRow {
  id: string;
  person: Place;
  /** Null when the reader may not see it (docs/04 §6: the person and HR). */
  summary: string | null;
  status: EnumValue<"request_status">;
  due_at: string | null;
  resolved_at: string | null;
  created_at: string;
  updated_at: string;
  /** About the Business Head: only the Founder and who wrote it read it. */
  founder_only: boolean;
}

/** How an HR request stands against its response time. */
export function responseText(
  row: Pick<HrRequestRow, "status" | "due_at" | "resolved_at">,
  now: Date,
): { word: string; late: boolean } {
  if (row.status === "cancelled") return { word: "Withdrawn", late: false };
  if (!row.due_at) return { word: "No response time recorded", late: false };
  if (row.status === "resolved") {
    if (!row.resolved_at)
      return { word: "Answered, time not recorded", late: false };
    const late = Date.parse(row.resolved_at) > Date.parse(row.due_at);
    return { word: late ? "Answered late" : "Answered in time", late };
  }
  const late = now.getTime() > Date.parse(row.due_at);
  return { word: late ? "Overdue" : "Answer due", late };
}

export interface PolicyRow {
  id: string;
  person: Place;
  policy: string;
  assigned_on: string;
  acknowledged_at: string | null;
}

export interface PolicySummary {
  policy: string;
  assigned: number;
  acknowledged: number;
  waiting: PolicyRow[];
}

/** One line per policy, with who has not acknowledged it yet, the longest wait first. */
export function policySummaries(rows: readonly PolicyRow[]): PolicySummary[] {
  const byName = new Map<string, PolicySummary>();
  for (const row of rows) {
    const key = row.policy.toLowerCase();
    const line = byName.get(key) ?? {
      policy: row.policy,
      assigned: 0,
      acknowledged: 0,
      waiting: [],
    };
    line.assigned += 1;
    if (row.acknowledged_at) line.acknowledged += 1;
    else line.waiting.push(row);
    byName.set(key, line);
  }
  for (const line of byName.values())
    line.waiting.sort(
      (a, b) =>
        a.assigned_on.localeCompare(b.assigned_on) ||
        a.person.name.localeCompare(b.person.name),
    );
  return [...byName.values()].sort((a, b) => a.policy.localeCompare(b.policy));
}

export const WEEKDAYS = [
  "Mon",
  "Tue",
  "Wed",
  "Thu",
  "Fri",
  "Sat",
  "Sun",
] as const;

/** ISO weekdays (Mon = 1) as words. */
export function weekdaysText(days: readonly number[] | null): string {
  const names = [...(days ?? [])]
    .sort((a, b) => a - b)
    .map((d) => WEEKDAYS[d - 1])
    .filter(Boolean);
  return names.length === 0 ? "Not recorded" : names.join(", ");
}

/** Who keeps other people's records as HR does; people_private stays with HR alone. */
export function keepsRecords(role: AppRole): boolean {
  return role === "hr" || isTop(role);
}

/** The roles whose manager HR changes; for the others the Business Head or the Founder does (people guard, docs/04 §7). */
export function hrSetsManager(role: AppRole): boolean {
  return ["employee", "sales_exec", "talent"].includes(role);
}
export const MANAGING_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "team_lead",
];
