import { z } from "zod";
import { APP_ROLES, type AppRole } from "@/lib/enums";

/**
 * The New joiner panel's form (docs/09 §8), shared by the panel and its
 * Server Functions: one zod schema checks both sides (docs/09 §6).
 *
 * The private step (personal email, personal phone, date of birth,
 * emergency contact) is NOT part of this form: it is never autosaved, never
 * kept in joiner_setups.draft and never sent with a save (P1-T02/T05 security
 * M1). It lives in the browser until Create, which sends it once to
 * public.create_joiner, and that writes it straight to people_private. For a
 * role that is approved first, HR adds it after the approval, from the
 * progress view (public.save_joiner_private). The
 * save schema is strict, so a stray private key is refused, and the database
 * strips those keys from the draft anyway (06_triggers_joiners).
 */

export const JOINER_STEPS = [
  { n: 1, key: "person", label: "Person" },
  { n: 2, key: "private", label: "Private" },
  { n: 3, key: "job", label: "Job" },
  { n: 4, key: "work", label: "Work setup" },
  { n: 5, key: "daily", label: "Daily work and KPIs" },
  { n: 6, key: "week", label: "First week" },
  { n: 7, key: "review", label: "Review" },
] as const;

export type JoinerStepKey = (typeof JOINER_STEPS)[number]["key"];

export const PRIVATE_KEYS = [
  "personal_email",
  "personal_phone",
  "date_of_birth",
  "emergency_contact",
] as const;

export const REQUEST_KINDS = [
  "department_lead",
  "unit_head",
  "scope_grant",
  "brand_account_manager",
  "brand_member",
  "project_member",
] as const;
export type RequestKind = (typeof REQUEST_KINDS)[number];

export const MEMBER_ROLES = [
  "team_lead",
  "executor",
  "reviewer",
  "observer",
] as const;

export const EMPLOYMENT_TYPES = [
  "full_time",
  "part_time",
  "intern",
  "contract",
  "consultant",
] as const;

/**
 * The roles HR adds alone (P1-T21 round 2, user decision "approval first"):
 * Create makes the person at once. Any other role is sent to the Business
 * Head (or the Founder) to approve; the database decides the same
 * (setup.direct_roles).
 */
export const DIRECT_ROLES: readonly AppRole[] = [
  "employee",
  "sales_exec",
  "talent",
];
export function isDirectRole(role: AppRole | ""): boolean {
  return role !== "" && DIRECT_ROLES.includes(role);
}

/** The text P1-T20 puts before a checklist item a role change made unnecessary. */
export const NOT_NEEDED_PREFIX = "Not needed after the role change: ";
/** The checklist items that count (R2-1): not the ones a role change made unnecessary. */
export function countedItems<T extends { item: string }>(
  items: readonly T[],
): T[] {
  return items.filter((i) => !i.item.startsWith(NOT_NEEDED_PREFIX));
}

/** A role profile's defaults for step ⑤ (QA L-1). */
export interface RoleDefaults {
  role: AppRole;
  capacity_points_per_week: number | null;
  daily_update_required: boolean | null;
}
/** What Create makes from the role profile, for the preview: read only. */
export interface RoleSheet extends RoleDefaults {
  kpi_codes: string[];
  items: { item: string; owner: string; days: number }[];
  steps: string[];
}
export interface KpiOption {
  code: string;
  name: string;
  role: AppRole;
  department_code: string | null;
}

/**
 * The names on the scorecard of this role and place, as setup.scorecard_codes
 * picks them: the role profile's, and a Team Lead's those of the department.
 * Null when the profile or the names could not be read.
 */
export function scorecardOf(
  form: Pick<JoinerForm, "role" | "department_id">,
  from: {
    roleProfiles: readonly RoleSheet[];
    kpis: readonly KpiOption[] | null;
    departments: readonly { id: string; code: string }[];
  },
): string[] | null {
  const profile = from.roleProfiles.find((p) => p.role === form.role);
  if (!profile || from.kpis === null) return null;
  const place = from.departments.find((d) => d.id === form.department_id)?.code;
  return from.kpis
    .filter(
      (k) =>
        profile.kpi_codes.includes(k.code) ||
        (form.role === "team_lead" &&
          k.role === "team_lead" &&
          place !== undefined &&
          k.department_code === place),
    )
    .map((k) => k.name);
}

/** When a checklist item is due, counted from the first day. */
export function dueText(workingDays: number): string {
  if (workingDays === 0) return "Joining day";
  const n = Math.abs(workingDays);
  return `${n} working ${n === 1 ? "day" : "days"} ${workingDays < 0 ? "before" : "after"}`;
}

export interface ChecklistLine {
  item: string;
  /** An owner code: manager, team_lead or a role (setup.owner_for). */
  owner: string;
  days: number;
}

/**
 * The joiner checklist Create will make (setup.add_joiner_items and
 * setup.make_person): the role's items, one for each tool, and the Google
 * account when nothing else names it. Null when the profile is not known.
 */
export function checklistOf(
  form: Pick<JoinerForm, "role" | "tools">,
  from: {
    roleProfiles: readonly RoleSheet[];
    tools: readonly { code: string; label: string; owner: string }[];
  },
): ChecklistLine[] | null {
  const profile = from.roleProfiles.find((p) => p.role === form.role);
  if (!profile) return null;
  const lines: ChecklistLine[] = [
    ...profile.items,
    ...from.tools
      .filter((t) => form.tools.includes(t.code))
      .map((t) => ({ item: `Access: ${t.label}`, owner: t.owner, days: -1 })),
  ];
  if (!lines.some((l) => /google workspace/i.test(l.item)))
    lines.push({
      item: "Confirm the Google Workspace account exists (IT asked)",
      owner: "portal_admin",
      days: -2,
    });
  return lines;
}

export function defaultsFor(
  role: AppRole | "",
  profiles: readonly RoleDefaults[],
): Pick<JoinerForm, "capacity_points_per_week" | "daily_update_required"> {
  const p = profiles.find((x) => x.role === role);
  return {
    capacity_points_per_week: p?.capacity_points_per_week ?? 20,
    daily_update_required: p?.daily_update_required ?? true,
  };
}

/**
 * What HR may ask for in step ④, by role (docs/09 §8 "Step ④ by role"); the
 * database checks the same. It still takes scope_grant for an Operations Head,
 * for sheets from before the role gave them their units (Q-35).
 */
export function requestKindsFor(role: AppRole | ""): RequestKind[] {
  switch (role) {
    case "employee":
      return ["brand_member", "project_member"];
    case "team_lead":
      return ["department_lead"];
    case "account_manager":
      return ["brand_account_manager"];
    case "digital_marketing_head":
      return ["unit_head"];
    default:
      return [];
  }
}

/** The approver docs/04 §7 gives a kind, as people read it (the database works out the person). */
export const REQUEST_APPROVER: Readonly<Record<RequestKind, string>> = {
  department_lead: "Business Head",
  scope_grant: "Business Head",
  unit_head: "Founder",
  brand_account_manager: "Head of Sales",
  brand_member: "the brand's Account Manager, or the department's Team Lead",
  project_member: "the project's owner, or the department's Team Lead",
};

export const REQUEST_LABEL: Readonly<Record<RequestKind, string>> = {
  department_lead: "Make them the lead of their department",
  unit_head: "Make them the head of a unit",
  scope_grant: "Units and departments to oversee",
  brand_account_manager: "Brands to take over",
  brand_member: "Brands to join",
  project_member: "Projects to join",
};

/** What a role sees and fills (docs/09 §8 step ③ role cards). */
export const ROLE_CARD: Readonly<
  Record<AppRole, { sees: string; fills: string }>
> = {
  founder: { sees: "Everything.", fills: "Reviews." },
  business_head: {
    sees: "Everything except private HR fields.",
    fills: "Approvals.",
  },
  digital_marketing_head: {
    sees: "The Agency unit: its departments, brands and KPIs.",
    fills: "Weekly summary.",
  },
  operations_head: {
    sees: "The work of every unit but Management and Shared functions.",
    fills: "Weekly summary.",
  },
  sales_head: {
    sees: "Sales and every brand.",
    fills: "Approvals, weekly summary.",
  },
  sales_exec: {
    sees: "Their own leads and deals.",
    fills: "Daily update, calls.",
  },
  sales_ops: { sees: "Sales operations.", fills: "Daily update, routing." },
  account_manager: {
    sees: "Their brands.",
    fills: "Daily update, client calls, reports.",
  },
  team_lead: {
    sees: "Their department's people, tasks and brands.",
    fills: "Daily update, reviews.",
  },
  employee: {
    sees: "Own tasks, brands and projects they join, their KPIs.",
    fills: "Daily update, tasks.",
  },
  hr: { sees: "All people records.", fills: "Joiners, leave, HR requests." },
  talent: { sees: "Hiring.", fills: "Candidates, requisitions." },
  finance: { sees: "Billing.", fills: "Invoices, payments." },
  portal_admin: {
    sees: "The pages that look after the system.",
    fills: "Settings, imports.",
  },
};

const uuid = z.guid();
const optionalId = z.union([uuid, z.literal("")]);
const day = z.union([z.string().regex(/^\d{4}-\d{2}-\d{2}$/), z.literal("")]);
const text = (max: number) => z.string().trim().max(max);

export const setupRequestDraftSchema = z.strictObject({
  kind: z.enum(REQUEST_KINDS),
  scope_id: uuid,
  role_on_brand: z.enum(MEMBER_ROLES).optional(),
  note: text(500).optional(),
});
export type SetupRequestDraft = z.infer<typeof setupRequestDraftSchema>;

/** Every field HR fills, except the private step. */
export const joinerFormSchema = z.strictObject({
  work_email: text(254),
  full_name: text(200),
  display_name: text(80),
  employee_code: text(20),
  location: text(120),
  work_phone: text(30),
  role: z.union([z.enum(APP_ROLES), z.literal("")]),
  unit_id: optionalId,
  department_id: optionalId,
  designation: text(120),
  manager_id: optionalId,
  employment_type: z.enum(EMPLOYMENT_TYPES),
  joining_on: day,
  probation_ends_on: day,
  working_days: z.array(z.number().int().min(1).max(7)).max(7),
  joining_override_reason: text(300),
  requests: z.array(setupRequestDraftSchema).max(30),
  daily_update_required: z.boolean(),
  capacity_points_per_week: z.number().int().min(0).max(200),
  intro_meeting_at: z.union([
    z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
    z.literal(""),
  ]),
  buddy_id: optionalId,
  tools: z.array(z.string().regex(/^[a-z][a-z0-9_]{0,39}$/)).max(20),
  policies: z.array(text(200).min(1)).max(20),
  welcome_note: text(500),
});
export type JoinerForm = z.infer<typeof joinerFormSchema>;

export const privateStepSchema = z.strictObject({
  personal_email: z.union([z.email().max(254), z.literal("")]),
  personal_phone: z.union([
    z.string().regex(/^\+?[0-9][0-9 ()-]{5,24}$/, "Check the personal phone"),
    z.literal(""),
  ]),
  date_of_birth: day,
  emergency_contact: text(200),
});
export type PrivateStep = z.infer<typeof privateStepSchema>;

export const EMPTY_PRIVATE: PrivateStep = {
  personal_email: "",
  personal_phone: "",
  date_of_birth: "",
  emergency_contact: "",
};

export function emptyForm(): JoinerForm {
  return {
    work_email: "",
    full_name: "",
    display_name: "",
    employee_code: "",
    location: "",
    work_phone: "",
    role: "",
    unit_id: "",
    department_id: "",
    designation: "",
    manager_id: "",
    employment_type: "full_time",
    joining_on: "",
    probation_ends_on: "",
    working_days: [1, 2, 3, 4, 5, 6],
    joining_override_reason: "",
    requests: [],
    daily_update_required: true,
    capacity_points_per_week: 20,
    intro_meeting_at: "",
    buddy_id: "",
    tools: [],
    policies: [],
    welcome_note: "",
  };
}

/** The draft keys: every form field that is not a column of joiner_setups. */
const DRAFT_KEYS = [
  "display_name",
  "employee_code",
  "location",
  "work_phone",
  "unit_id",
  "designation",
  "employment_type",
  "probation_ends_on",
  "working_days",
  "joining_override_reason",
  "requests",
  "daily_update_required",
  "capacity_points_per_week",
] as const;

/** IST wall time "YYYY-MM-DDTHH:MM" to an instant, and back (G-09). */
export function istLocalToIso(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  return new Date(`${value}:00+05:30`).toISOString();
}
export function isoToIstLocal(value: string | null | undefined): string {
  if (!value) return "";
  const t = new Date(value).getTime();
  if (Number.isNaN(t)) return "";
  return new Date(t + 330 * 60_000).toISOString().slice(0, 16);
}

export interface JoinerRowWrite {
  work_email: string;
  full_name: string;
  role: AppRole | null;
  department_id: string | null;
  manager_id: string | null;
  joining_on: string | null;
  tools: string[];
  policies: string[];
  intro_meeting_at: string | null;
  buddy_id: string | null;
  welcome_note: string | null;
  step: number;
  draft: Record<string, unknown>;
}

const orNull = (value: string) => (value === "" ? null : value);

/** The row a save writes: the columns, and the rest in draft. Never a private key. */
export function rowFromForm(form: JoinerForm, step: number): JoinerRowWrite {
  const draft: Record<string, unknown> = {};
  for (const key of DRAFT_KEYS) draft[key] = form[key];
  return {
    work_email: form.work_email.trim().toLowerCase(),
    full_name: form.full_name.trim(),
    role: form.role === "" ? null : form.role,
    department_id: orNull(form.department_id),
    manager_id: orNull(form.manager_id),
    joining_on: orNull(form.joining_on),
    tools: form.tools,
    policies: form.policies,
    intro_meeting_at: istLocalToIso(form.intro_meeting_at),
    buddy_id: orNull(form.buddy_id),
    welcome_note: orNull(form.welcome_note.trim()),
    step: Math.min(Math.max(Math.trunc(step), 1), JOINER_STEPS.length),
    draft,
  };
}

export interface JoinerRowRead {
  work_email: string;
  full_name: string;
  role: AppRole | null;
  department_id: string | null;
  manager_id: string | null;
  joining_on: string | null;
  tools: string[] | null;
  policies: string[] | null;
  intro_meeting_at: string | null;
  buddy_id: string | null;
  welcome_note: string | null;
  draft: unknown;
}

/** The form from a saved row: the columns and whatever of the draft still fits the schema. */
export function formFromRow(row: JoinerRowRead): JoinerForm {
  const base = emptyForm();
  const draft =
    row.draft && typeof row.draft === "object" && !Array.isArray(row.draft)
      ? (row.draft as Record<string, unknown>)
      : {};
  const merged: Record<string, unknown> = { ...base };
  for (const key of DRAFT_KEYS) {
    if (key in draft) merged[key] = draft[key];
  }
  Object.assign(merged, {
    work_email: row.work_email ?? "",
    full_name: row.full_name ?? "",
    role: row.role ?? "",
    department_id: row.department_id ?? "",
    manager_id: row.manager_id ?? "",
    joining_on: row.joining_on ?? "",
    tools: row.tools ?? [],
    policies: row.policies ?? [],
    intro_meeting_at: isoToIstLocal(row.intro_meeting_at),
    buddy_id: row.buddy_id ?? "",
    welcome_note: row.welcome_note ?? "",
  });
  // Field by field, so one old or odd value does not throw the whole draft away.
  const out = { ...base } as Record<string, unknown>;
  const shape = joinerFormSchema.shape as Record<string, z.ZodType>;
  for (const [key, schema] of Object.entries(shape)) {
    const parsed = schema.safeParse(merged[key]);
    if (parsed.success) out[key] = parsed.data;
  }
  return out as JoinerForm;
}

/** One live check from the database (joiner_setups.checks.items). */
export interface JoinerCheck {
  code: string;
  ok: boolean;
  blocking: boolean;
  text: string;
}
export interface JoinerApprover {
  kind: RequestKind;
  scope_id: string;
  label: string;
  approver_id: string | null;
  approver_name: string | null;
  /** Approved together with the sheet (the sheet's approver is this request's approver). */
  with_sheet?: boolean;
}
export interface JoinerChecks {
  items: JoinerCheck[];
  approvers: JoinerApprover[];
  blocking: number;
  /** HR adds this role alone (Create makes the person); null before a role is picked. */
  direct?: boolean | null;
  sheet_approver_id?: string | null;
  sheet_approver_name?: string | null;
}

const checkSchema = z.object({
  code: z.string(),
  ok: z.boolean(),
  blocking: z.boolean(),
  text: z.string(),
});
const checksSchema = z.object({
  items: z.array(checkSchema).catch([]),
  approvers: z
    .array(
      z.object({
        kind: z.enum(REQUEST_KINDS),
        scope_id: z.string(),
        label: z.string(),
        approver_id: z.string().nullable(),
        approver_name: z.string().nullable(),
        with_sheet: z.boolean().optional().catch(undefined),
      }),
    )
    .catch([]),
  blocking: z.number().catch(0),
  direct: z.boolean().nullable().optional().catch(null),
  sheet_approver_id: z.string().nullable().optional().catch(null),
  sheet_approver_name: z.string().nullable().optional().catch(null),
});

/** The checks as the database stored them; null when there are none yet. */
export function parseChecks(value: unknown): JoinerChecks | null {
  const parsed = checksSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

/** Only checks that hold up Create, not yet green. */
export function blockingChecks(checks: JoinerChecks | null): JoinerCheck[] {
  return (checks?.items ?? []).filter((c) => c.blocking && !c.ok);
}

/**
 * Whether the domain check of this email is green: the live answer for the
 * typed email, else the saved checks when the email is the saved one. null
 * while nothing has answered yet.
 */
export function domainOk(
  email: string,
  live: { email: string; checks: JoinerCheck[] } | null,
  saved: { email: string; checks: JoinerChecks | null },
): boolean | null {
  const typed = email.trim().toLowerCase();
  const from =
    live && live.email.trim().toLowerCase() === typed
      ? live.checks
      : saved.email.trim().toLowerCase() === typed
        ? (saved.checks?.items ?? null)
        : null;
  const check = from?.find((c) => c.code === "domain");
  return check ? check.ok : null;
}

/** A draft can be saved once it has a work email and a name (both are required columns). */
export function canSave(form: JoinerForm): boolean {
  return form.work_email.trim() !== "" && form.full_name.trim() !== "";
}

/** "Asha Rao" -> "Asha R." (docs/09 §8: the display name is filled in from the full name). */
export function suggestDisplayName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return parts[0] ?? "";
  const last = parts[parts.length - 1] ?? "";
  return `${parts[0]} ${last.charAt(0).toUpperCase()}.`;
}

/** Whether the private step has anything typed (so the panel can warn before a reload loses it). */
export function hasPrivate(value: PrivateStep): boolean {
  return PRIVATE_KEYS.some((key) => value[key].trim() !== "");
}
