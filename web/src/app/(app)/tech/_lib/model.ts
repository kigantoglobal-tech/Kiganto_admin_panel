import { type AppRole, enumLabel, type EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";
import { type Branch, branchOf } from "@/lib/units";

/**
 * AI and Tech (docs/02 F26): the kinds of records, the steps and the words.
 * Pure. The steps mirror the database (20261226080000_30_tech.sql), which
 * decides; here they only choose which buttons show.
 */

export type ProjectStatus = EnumValue<"project_status">;
export type MilestoneStatus = EnumValue<"milestone_status">;
export type Severity = EnumValue<"severity">;

export const RECORD_KINDS = [
  "defects",
  "releases",
  "incidents",
  "evaluations",
] as const;
export type RecordKind = (typeof RECORD_KINDS)[number];
export const TABS = ["projects", ...RECORD_KINDS] as const;
export type Tab = (typeof TABS)[number];

export const TAB_LABEL: Readonly<Record<Tab, string>> = {
  projects: "Projects",
  defects: "Defects",
  releases: "Releases",
  incidents: "Incidents",
  evaluations: "Evaluations",
};
export const KIND_ONE: Readonly<Record<RecordKind, string>> = {
  defects: "defect",
  releases: "release",
  incidents: "incident",
  evaluations: "evaluation",
};

export function isRecordKind(value: string): value is RecordKind {
  return (RECORD_KINDS as readonly string[]).includes(value);
}
export function isTab(value: string | undefined): value is Tab {
  return (TABS as readonly string[]).includes(value ?? "");
}

/**
 * Kiganto AI and Kiganto Tech have an entry each in the menu, with the same
 * lists of their own records (user decision 2026-12-28). The projects and
 * records themselves share the addresses under /tech.
 */
export type TechBranch = Extract<Branch, "ai_studio" | "tech">;
export interface TechPlace {
  unit: TechBranch;
  name: string;
  /** Its lists. */
  href: "/ai" | "/tech";
  /** Its page remarks (threads.pages), and `?branch=` where a form is shared. */
  key: "ai" | "tech";
}
export function techPlace(unit: string | null | undefined): TechPlace {
  return unit === "ai_studio"
    ? { unit, name: branchOf(unit).name, href: "/ai", key: "ai" }
    : { unit: "tech", name: branchOf("tech").name, href: "/tech", key: "tech" };
}

/** The branch a shared form was opened for (`?branch=`), else the person's own; Kiganto Tech otherwise. */
export function placeAsked(
  asked: string | undefined,
  department: string | null | undefined,
): TechPlace {
  const key = asked === "ai" || asked === "tech" ? asked : department;
  return techPlace(key === "ai" ? "ai_studio" : "tech");
}

/** The two units of docs/02 F26. */
export const TECH_UNITS: string[] = ["ai_studio", "tech"];

/**
 * Who is offered New project under /tech; /projects asks the database, for
 * every department (docs/04 §3 "Tasks and projects" W): the
 * Business Head, the Founder, the Operations Head, an Account Manager for their
 * brands and the Team Lead of AI or Tech. The database decides.
 */
export function offersNewProject(
  role: AppRole,
  department: string | null,
): boolean {
  if (role === "team_lead") return department === "ai" || department === "tech";
  return isTop(role) || ["operations_head", "account_manager"].includes(role);
}

const PROJECT_NEXT: Readonly<Record<ProjectStatus, readonly ProjectStatus[]>> =
  {
    proposal_drafting: ["awaiting_approval", "on_hold", "cancelled"],
    awaiting_approval: ["proposal_sent", "proposal_drafting", "cancelled"],
    proposal_sent: ["planning", "proposal_drafting", "on_hold", "cancelled"],
    planning: ["build", "on_hold", "cancelled"],
    build: ["uat", "planning", "on_hold", "cancelled"],
    uat: ["live", "build", "on_hold", "cancelled"],
    live: ["active", "build", "done", "on_hold"],
    active: ["live", "build", "done", "on_hold", "cancelled"],
    on_hold: [
      "proposal_drafting",
      "planning",
      "build",
      "uat",
      "live",
      "active",
      "cancelled",
    ],
    done: ["live", "build"],
    cancelled: ["proposal_drafting", "planning"],
  };

const BEFORE_APPROVAL: readonly ProjectStatus[] = [
  "proposal_drafting",
  "on_hold",
  "cancelled",
];

/**
 * The steps offered now. Sending for approval has its own form (it names the
 * approver), and a proposal is sent only once it is approved. One without an
 * approval (never given, or dropped by a change) goes back to drafting from a
 * hold or a cancellation: projects.needs_approval says so.
 */
export function projectSteps(
  status: ProjectStatus,
  approved: boolean,
  needsApproval = false,
): ProjectStatus[] {
  return PROJECT_NEXT[status].filter(
    (next) =>
      next !== "awaiting_approval" &&
      (next !== "proposal_sent" || approved) &&
      (!needsApproval || BEFORE_APPROVAL.includes(next)),
  );
}

/**
 * The steps of a project outside AI and Tech (docs/02 F8): it is planned, under
 * way, then done. The database has no fixed steps for these, only the proposal
 * ones are refused. One that came in from a file at a step of AI and Tech can
 * leave it.
 */
const OTHER_PROJECT_NEXT: Readonly<
  Record<ProjectStatus, readonly ProjectStatus[]>
> = {
  proposal_drafting: ["planning", "on_hold", "cancelled"],
  awaiting_approval: ["planning", "on_hold", "cancelled"],
  proposal_sent: ["planning", "on_hold", "cancelled"],
  planning: ["active", "on_hold", "cancelled"],
  build: ["active", "done", "on_hold", "cancelled"],
  uat: ["active", "done", "on_hold", "cancelled"],
  live: ["active", "done", "on_hold", "cancelled"],
  active: ["done", "planning", "on_hold", "cancelled"],
  on_hold: ["planning", "active", "cancelled"],
  done: ["active"],
  cancelled: ["planning"],
};
export function otherProjectSteps(status: ProjectStatus): ProjectStatus[] {
  return [...OTHER_PROJECT_NEXT[status]];
}

/** What the button of each step says. */
export function projectStepLabel(
  from: ProjectStatus,
  to: ProjectStatus,
): string {
  if (to === "proposal_sent") return "Mark the proposal sent";
  if (to === "proposal_drafting" && from === "awaiting_approval")
    return "Take back to drafting";
  if (to === "cancelled") return "Cancel the project";
  const step = enumLabel("project_status", to);
  return `Move to ${to === "uat" ? step : step.toLowerCase()}`;
}

/** Every project, not only AI and Tech (docs/02 F8; 20261226091000). */
const MILESTONE_NEXT: Readonly<
  Record<MilestoneStatus, readonly MilestoneStatus[]>
> = {
  planned: ["in_progress", "submitted", "missed", "cancelled"],
  in_progress: ["submitted", "planned", "missed", "cancelled"],
  submitted: ["accepted", "changes_requested", "in_progress", "cancelled"],
  changes_requested: ["in_progress", "submitted", "missed", "cancelled"],
  accepted: ["changes_requested"],
  missed: ["in_progress", "submitted", "cancelled"],
  cancelled: ["planned"],
};

/** What the button of each step says, on every project's page. */
export const MILESTONE_STEP_LABEL: Readonly<Record<MilestoneStatus, string>> = {
  planned: "Back to planned",
  in_progress: "In progress",
  submitted: "Hand in",
  accepted: "Accept",
  changes_requested: "Ask for changes",
  missed: "Mark missed",
  cancelled: "Cancel",
};

export interface Rights {
  can_edit: boolean;
  can_work: boolean;
  can_lead: boolean;
  can_accept: boolean;
  can_decide: boolean;
}
export const NO_RIGHTS: Rights = {
  can_edit: false,
  can_work: false,
  can_lead: false,
  can_accept: false,
  can_decide: false,
};

export function milestoneSteps(
  status: MilestoneStatus,
  rights: Rights,
  /** They handed it in, or owned the project then or since: they do not accept it. */
  barred = false,
): MilestoneStatus[] {
  if (!rights.can_work) return [];
  return MILESTONE_NEXT[status].filter((next) => {
    if (next === "accepted" || next === "changes_requested")
      return rights.can_accept && !barred;
    if (next === "cancelled" || next === "missed" || status === "cancelled")
      return rights.can_lead;
    return true;
  });
}

export const DEFECT_STATUSES = ["open", "fixed", "closed"] as const;
export type DefectStatus = (typeof DEFECT_STATUSES)[number];
export const DEFECT_LABEL: Readonly<Record<DefectStatus, string>> = {
  open: "Open",
  fixed: "Fixed",
  closed: "Closed",
};

export interface DefectStep {
  to: DefectStatus;
  label: string;
}
export function defectSteps(
  status: DefectStatus,
  rights: Rights,
): DefectStep[] {
  if (!rights.can_work) return [];
  switch (status) {
    case "open":
      return [
        { to: "fixed", label: "Mark fixed" },
        ...(rights.can_lead
          ? [{ to: "closed", label: "Close without a fix" } as const]
          : []),
      ];
    case "fixed":
      return [
        ...(rights.can_lead
          ? [{ to: "closed", label: "Close, the fix is checked" } as const]
          : []),
        { to: "open", label: "Open again, the fix did not hold" },
      ];
    case "closed":
      return rights.can_lead ? [{ to: "open", label: "Open again" }] : [];
  }
}

export function asDefectStatus(value: string | null): DefectStatus {
  return (DEFECT_STATUSES as readonly string[]).includes(value ?? "")
    ? (value as DefectStatus)
    : "open";
}

/** Still open after its due day (both are India dates). */
export function isOverdue(
  row: { status: string | null; due_on: string | null },
  today: string,
): boolean {
  return row.status === "open" && row.due_on !== null && row.due_on < today;
}

/** "2 h 15 min": the clock time from start to restore, never working hours. */
export function restoreText(
  startedAt: string,
  restoredAt: string | null,
): string {
  if (!restoredAt) return "Not restored yet";
  const minutes = Math.round(
    (Date.parse(restoredAt) - Date.parse(startedAt)) / 60_000,
  );
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const parts = [
    days ? `${days} d` : "",
    hours ? `${hours} h` : "",
    minutes % 60 ? `${minutes % 60} min` : "",
  ].filter(Boolean);
  return parts.length ? parts.join(" ") : "Under a minute";
}

/**
 * A run beside its target, in words. For some metrics (a load time) lower is
 * better, so this says where the result is and gives no verdict.
 */
export function targetText(value: number, target: number | null): string {
  if (target === null) return "No target set";
  if (value === target) return "At the target";
  return value > target ? "Above the target" : "Below the target";
}

/** The columns each "Change the details" form can write. */
const FORM_COLUMNS = {
  projects: [
    "name",
    "owner_id",
    "start_on",
    "target_end_on",
    "health",
    "health_reason",
    "description",
  ],
  milestones: ["name", "due_on"],
  defects: ["title", "severity", "reported_on", "owner_id", "resolved_on"],
  releases: ["version", "released_at", "notes", "rolled_back"],
  incidents: ["severity", "started_at", "restored_at", "cause", "release_id"],
  evaluations: ["metric", "value", "target", "run_at", "release_id"],
} as const;
export type SavedTable = keyof typeof FORM_COLUMNS;

export function formColumns(table: SavedTable): readonly string[] {
  return FORM_COLUMNS[table];
}

/**
 * The version of a row for its details form: the stored values of the form's
 * own columns. Not the row's updated_at, which other forms on the same page
 * move too (a step, the documentation), so they would refuse each other.
 */
export function rowVersion(table: SavedTable, row: object): string {
  const values = row as Record<string, unknown>;
  return JSON.stringify(
    Object.fromEntries(
      FORM_COLUMNS[table].map((column) => [column, values[column] ?? null]),
    ),
  );
}
