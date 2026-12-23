import type { AppRole } from "@/lib/enums";

/**
 * Who opens /tasks (docs/04 §3 "Tasks and projects"; coordinator decision,
 * P1-T14 round 2, QA decision 2):
 * - "none": the Portal Admin (no business records, docs/04 §1) and HR,
 *   Talent and Finance ("—" in docs/04 §3): the no-access panel;
 * - "read": the Founder ("R"): reads every task, files none and moves none;
 * - "work": everyone else (their scope, and their own work).
 * UI only: RLS and the task triggers decide (G-04); the database refuses a
 * task filed by the Founder, HR, Talent or Finance (06_triggers_work F6).
 *
 * /projects follows docs/04 §3 strictly: the Tasks-and-projects roles only.
 */
export type TasksAccess = "work" | "read" | "none";

const NO_TASKS: readonly AppRole[] = [
  "portal_admin",
  "hr",
  "talent",
  "finance",
];

export function tasksAccess(role: AppRole): TasksAccess {
  if (NO_TASKS.includes(role)) return "none";
  return role === "founder" ? "read" : "work";
}

const PROJECT_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "sales_exec",
  "sales_ops",
  "account_manager",
  "team_lead",
  "employee",
];

export function projectsAccess(role: AppRole): boolean {
  return PROJECT_ROLES.includes(role);
}

/**
 * Who reads projects.value (coordinator decision, P1-T14 round 2): the Team
 * Lead and above and Finance. The database enforces it (projects has no
 * value for others; public.projects_public returns it only to these roles);
 * the page hides the column for everyone else.
 */
const PROJECT_VALUE_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "team_lead",
  "finance",
];

export function projectValueAccess(role: AppRole): boolean {
  return PROJECT_VALUE_ROLES.includes(role);
}

/**
 * A task's or project's brand as people read it (G-10): "Internal" only when
 * there is no brand; a brand the viewer may not read is "Brand hidden", never
 * "Internal".
 */
export function brandText(brandId: string | null, name: string | null): string {
  if (name) return name;
  return brandId ? "Brand hidden" : "Internal";
}
