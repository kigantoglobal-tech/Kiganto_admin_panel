import { z } from "zod";
import { homeLayoutFor } from "@/components/home/model";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * Admin, Role profiles (P1-T20, docs/02 F27 "Editing what happens"): what a
 * role profile holds and who may change which part. The database decides
 * (role_profiles_update policy, P1-T04b guard_columns, P1-T20
 * role_profiles_30_check_values); this file only mirrors those rules so the
 * form can say what is wrong before saving.
 *
 *   home_page                       the Portal Admin, the Founder, the Business Head
 *   everything else                 the Founder, the Business Head and HR
 */

export const ROLE_PROFILE_COLUMNS =
  "role, home_page, daily_update_required, capacity_points_per_week, default_kpi_codes, get_started_steps, joiner_items";

/**
 * What a person may change on this page: "setup" (Founder, Business Head)
 * everything; "steps" (HR) the defaults, steps and checklist
 * (spec default_kpi_codes @founder/bh, guard_columns); "home_page" (Portal
 * Admin) the home layout only.
 */
export type ProfileAccess = "none" | "home_page" | "steps" | "setup";

export function roleProfilesAccess(role: AppRole): ProfileAccess {
  if (role === "portal_admin") return "home_page";
  if (isTop(role)) return "setup";
  if (role === "hr") return "steps";
  return "none";
}

/** The steps, checklist and defaults: the Founder, the Business Head and HR. */
export function editsSetup(access: ProfileAccess): boolean {
  return access === "setup" || access === "steps";
}

/** The KPIs on a role's scorecard: the Founder and the Business Head only. */
export function editsKpis(access: ProfileAccess): boolean {
  return access === "setup";
}

/** The home layout: the Portal Admin, the Founder and the Business Head. */
export function editsHome(access: ProfileAccess): boolean {
  return access === "home_page" || access === "setup";
}

/** The home layouts a role can point at (components/home/model.ts LAYOUT_OF). */
export const HOME_PAGES = [
  { value: "home/leadership", label: "Leadership (company view)" },
  { value: "home/manager", label: "Manager (my team)" },
  { value: "home/personal", label: "Personal (my own work)" },
  { value: "home/admin", label: "Portal Admin (system health)" },
] as const;

export const JOINER_CATEGORIES = [
  { value: "hr", label: "HR" },
  { value: "it", label: "IT" },
  { value: "manager", label: "Manager" },
  { value: "role", label: "Role" },
] as const;

/** Who can own a checklist item: setup.owner_for in the database. */
export const OWNER_CODES: readonly string[] = [
  "manager",
  "team_lead",
  ...APP_ROLES.filter((role) => role !== "team_lead"),
];

export const MAX_STEPS = 20;
export const MAX_ITEMS = 30;
export const MAX_DUE_DAYS = 60;
export const MAX_CAPACITY = 200;

/** The database's app-path rule (19_home_page_check, person_setup_steps_link_path_check). */
export function isAppPath(path: string): boolean {
  return (
    /^\/[A-Za-z0-9._~&+,;=:@%?#/-]*$/.test(path) &&
    !path.includes("//") &&
    !/javascript:/i.test(path)
  );
}

const dueDays = z.number().int().min(0).max(MAX_DUE_DAYS);

export const stepSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,39}$/),
  label: z.string().trim().min(1).max(200),
  link_path: z.string().refine(isAppPath),
  required: z.boolean(),
  due_working_days: dueDays,
});
export type Step = z.infer<typeof stepSchema>;

export const joinerItemSchema = z.object({
  item: z.string().trim().min(1).max(200),
  category: z.enum(["hr", "it", "manager", "role"]),
  owner: z.string().refine((value) => OWNER_CODES.includes(value)),
  due_working_days: dueDays,
});
export type JoinerItem = z.infer<typeof joinerItemSchema>;

export interface RoleProfile {
  role: AppRole;
  home_page: string;
  daily_update_required: boolean;
  capacity_points_per_week: number;
  default_kpi_codes: string[];
  get_started_steps: Step[];
  joiner_items: JoinerItem[];
}

export interface ProfileRow {
  role: AppRole;
  home_page: string;
  daily_update_required: boolean | null;
  capacity_points_per_week: number | null;
  default_kpi_codes: string[] | null;
  get_started_steps: unknown;
  joiner_items: unknown;
}

/** A row as the database returned it, read leniently: a part that does not parse is dropped, never invented. */
export function profileFromRow(row: ProfileRow): RoleProfile {
  const list = <T>(value: unknown, schema: z.ZodType<T>): T[] =>
    Array.isArray(value)
      ? value.flatMap((entry) => {
          const parsed = schema.safeParse(entry);
          return parsed.success ? [parsed.data] : [];
        })
      : [];
  return {
    role: row.role,
    home_page: row.home_page,
    daily_update_required: row.daily_update_required ?? true,
    capacity_points_per_week: row.capacity_points_per_week ?? 20,
    default_kpi_codes: row.default_kpi_codes ?? [],
    get_started_steps: list(row.get_started_steps, stepSchema),
    joiner_items: list(row.joiner_items, joinerItemSchema),
  };
}

/** The whole edit, as the form sends it. */
export const profileEditSchema = z.object({
  role: z.enum(APP_ROLES),
  home_page: z.string(),
  daily_update_required: z.boolean(),
  capacity_points_per_week: z.number().int().min(0).max(MAX_CAPACITY),
  default_kpi_codes: z.array(z.string().min(1)).max(60),
  get_started_steps: z.array(stepSchema).max(MAX_STEPS),
  joiner_items: z.array(joinerItemSchema).max(MAX_ITEMS),
});
export type ProfileEdit = z.infer<typeof profileEditSchema>;

/**
 * What is wrong with an edit, in plain words, or null. The same rules as the
 * database's check, so a refusal there is rare.
 */
export function profileProblem(
  edit: ProfileEdit,
  knownKpis: readonly string[],
): string | null {
  // home/<layout> or the seeded home/<role> (components/home/model.ts).
  if (homeLayoutFor(edit.home_page).fallback) return "Pick a home layout.";
  if (
    !Number.isInteger(edit.capacity_points_per_week) ||
    edit.capacity_points_per_week < 0 ||
    edit.capacity_points_per_week > MAX_CAPACITY
  )
    return `Capacity is a whole number from 0 to ${MAX_CAPACITY} points a week.`;
  if (edit.get_started_steps.length > MAX_STEPS)
    return `A role has at most ${MAX_STEPS} get-started steps.`;
  const codes = new Set<string>();
  for (const [index, step] of edit.get_started_steps.entries()) {
    const n = index + 1;
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(step.code))
      return `Step ${n}: the code uses lower-case letters, digits and _ and starts with a letter.`;
    if (codes.has(step.code))
      return `Step ${n}: the code ${step.code} is used twice.`;
    codes.add(step.code);
    if (!step.label.trim() || step.label.trim().length > 200)
      return `Step ${n}: the label is 1 to 200 characters.`;
    if (!isAppPath(step.link_path))
      return `Step ${n}: the page is a path in Kiganto OS starting with /, such as /settings.`;
    if (
      !Number.isInteger(step.due_working_days) ||
      step.due_working_days < 0 ||
      step.due_working_days > MAX_DUE_DAYS
    )
      return `Step ${n}: due days are a whole number from 0 to ${MAX_DUE_DAYS}.`;
  }
  if (edit.joiner_items.length > MAX_ITEMS)
    return `A role has at most ${MAX_ITEMS} checklist items.`;
  for (const [index, item] of edit.joiner_items.entries()) {
    const n = index + 1;
    if (!item.item.trim() || item.item.trim().length > 200)
      return `Checklist item ${n}: the text is 1 to 200 characters.`;
    if (!OWNER_CODES.includes(item.owner))
      return `Checklist item ${n}: pick who owns it.`;
    if (
      !Number.isInteger(item.due_working_days) ||
      item.due_working_days < 0 ||
      item.due_working_days > MAX_DUE_DAYS
    )
      return `Checklist item ${n}: due days are a whole number from 0 to ${MAX_DUE_DAYS}.`;
  }
  const kpis = new Set<string>();
  for (const code of edit.default_kpi_codes) {
    if (!knownKpis.includes(code)) return `KPI ${code} does not exist.`;
    if (kpis.has(code)) return `KPI ${code} is listed twice.`;
    kpis.add(code);
  }
  return null;
}

/**
 * The columns this person's save sends: the Portal Admin only the home page;
 * the Founder and the Business Head everything but the home page; HR that
 * without the KPIs. The database refuses anything else anyway (guard_columns).
 */
export function updateFor(access: ProfileAccess, edit: ProfileEdit) {
  if (access === "home_page") return { home_page: edit.home_page };
  if (editsSetup(access))
    return {
      ...(editsHome(access) ? { home_page: edit.home_page } : {}),
      daily_update_required: edit.daily_update_required,
      capacity_points_per_week: edit.capacity_points_per_week,
      ...(editsKpis(access)
        ? { default_kpi_codes: edit.default_kpi_codes }
        : {}),
      get_started_steps: edit.get_started_steps.map((step) => ({
        ...step,
        label: step.label.trim(),
      })),
      joiner_items: edit.joiner_items.map((item) => ({
        ...item,
        item: item.item.trim(),
      })),
    };
  return null;
}

/** Owner codes as people read them. */
export function ownerLabel(code: string, roleLabel: (role: AppRole) => string) {
  if (code === "manager") return "Their manager";
  if (code === "team_lead") return "Their Team Lead";
  return (APP_ROLES as readonly string[]).includes(code)
    ? roleLabel(code as AppRole)
    : code;
}
