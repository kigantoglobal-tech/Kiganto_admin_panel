import type { AppRole } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * What a person does on /tasks (docs/04 §3 "Tasks and projects"; coordinator
 * decision D9 option (a), P1-T14 round 2b):
 * - "work": the roles docs/04 §3 gives W (Founder, Business Head, DMH,
 *   Operations Head, Head of Sales (Q-50), Account Managers, Team Leads,
 *   employees): their scope and their own work, New task and N;
 * - "own": everyone else (Sales executive, Sales Ops, HR, Talent, Finance, the Portal Admin): My tasks, the detail of
 *   a task they can see, and the assignee's moves on tasks assigned to them;
 *   they file no task.
 * UI only: RLS and the task triggers decide (G-04); the database refuses a
 * task filed by an "own" role and any change by an "own" role to a
 * task not assigned to it (06_triggers_work F6, F8).
 *
 * The Head of Sales and HR also check the work of others (seesTeamTasks).
 *
 * /projects follows docs/04 §3 strictly: the Tasks-and-projects roles only.
 */
export type TasksAccess = "work" | "own";

const FILERS: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
  "employee",
];

export function tasksAccess(role: AppRole): TasksAccess {
  return FILERS.includes(role) ? "work" : "own";
}

/**
 * Who opens the lists of recurring work: whoever files tasks, but the Head of
 * Sales, who gives single tasks only (Q-50).
 */
export function recurringAccess(role: AppRole): boolean {
  return tasksAccess(role) === "work" && role !== "sales_head";
}

/**
 * Who checks the tasks of people of certain departments (user decision,
 * 28 Dec 2026, Q-48; docs/04 §3 note 26): the Head of Sales those of Sales
 * and Sales Operations, HR those of Talent. HR files none. The database says
 * which tasks (private.task_check_rule); whoever covers their approvals finds
 * them on the home, under Waiting for my decision.
 */
const CHECKERS: readonly AppRole[] = ["sales_head", "hr"];

/** The role has a list of other people's tasks, not only its own. */
export function seesTeamTasks(role: AppRole): boolean {
  return tasksAccess(role) === "work" || CHECKERS.includes(role);
}

/**
 * Who sets up the recurring work of every department (the task_templates
 * policies): the Business Head and the Founder; a Team Lead does it for the
 * departments they lead.
 */
export function writesEveryTemplate(role: AppRole): boolean {
  return isTop(role);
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
 * Who reads projects.value (docs/04 §6 "fees"; coordinator decision, P1-T14
 * round 2b): the Founder, the Business Head, Finance and the Head of Sales on
 * every project they can see, and an Account Manager on the projects of the
 * brands they manage. Team Leads, the DMH, the Operations Head and employees
 * see the project without its value. The database enforces it
 * (public.projects_public gives the value to no one else, and only the same
 * people write it); the page shows the column only to these roles.
 */
const PROJECT_VALUE_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "finance",
  "sales_head",
];

/** The role reads every value it can see the project of. */
export function projectValueAccess(role: AppRole): boolean {
  return PROJECT_VALUE_ROLES.includes(role);
}

/** The role may read some values: the value roles, and the AM (its brands' projects). */
export function projectValueColumn(role: AppRole): boolean {
  return projectValueAccess(role) || role === "account_manager";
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

/**
 * Who opens /handoffs and /blockers (P1-T16; docs/04 §3 gives "—" to these
 * roles): everyone but the Portal Admin, HR, Talent and Finance, who see the
 * no-access panel. UI only: RLS and the handoff and blocker triggers decide.
 */
const NO_HANDOFFS: readonly AppRole[] = [
  "portal_admin",
  "hr",
  "talent",
  "finance",
];

export function handoffsAccess(role: AppRole): boolean {
  return !NO_HANDOFFS.includes(role);
}
