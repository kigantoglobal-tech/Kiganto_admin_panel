import type { AppRole } from "@/lib/enums";

/**
 * Who opens /tasks (docs/04 §3 "Tasks and projects", docs/09 §4 "all"):
 * everyone but the Portal Admin, who sees no business records (docs/04 §1).
 * HR, Talent and Finance have no team task access, but they keep their own
 * tasks (a task they file for themselves). UI only: RLS decides (G-04).
 *
 * /projects follows docs/04 §3 strictly: the Tasks-and-projects roles only.
 */
export type TasksAccess = "work" | "none";

export function tasksAccess(role: AppRole): TasksAccess {
  return role === "portal_admin" ? "none" : "work";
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
