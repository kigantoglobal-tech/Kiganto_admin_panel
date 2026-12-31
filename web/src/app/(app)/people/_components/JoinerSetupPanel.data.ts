import { profileFromRow } from "@/app/(app)/admin/role-profiles/_lib/profile";
import type { AppRole } from "@/lib/enums";
import { readAll } from "@/lib/supabase/read-all";
import type { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import {
  formFromRow,
  type JoinerChecks,
  type JoinerForm,
  type KpiOption,
  parseChecks,
  type RoleSheet,
} from "./JoinerSetupPanel.schema";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * Server reads for the New joiner panel (P1-T21). Every read is as the
 * signed-in person (RLS); the private step is never read here: the draft
 * holds none of it, and people_private is not shown in the panel.
 */

export interface Option {
  id: string;
  name: string;
}
export interface PersonOption extends Option {
  role: AppRole;
  department_id: string | null;
  unit_id: string;
}
export interface DepartmentOption extends Option {
  code: string;
  unit_id: string;
  lead_person_id: string | null;
}
export interface UnitOption extends Option {
  head_person_id: string | null;
}
export interface ScopeOption extends Option {
  kind: "brand" | "project";
  holder_name: string | null;
}
export interface ToolOption {
  code: string;
  label: string;
  owner: string;
}

/** One row of public.joiner_scope_options(). */
interface ScopeRow {
  kind: string;
  id: string;
  name: string;
  holder_id: string | null;
  holder_name: string | null;
}

export interface PanelOptions {
  units: UnitOption[];
  departments: DepartmentOption[];
  people: PersonOption[];
  scopes: ScopeOption[];
  tools: ToolOption[];
  policies: string[];
  /** Step ⑤ defaults per role (QA L-1), and what Create makes from them. */
  roleProfiles: RoleSheet[];
  /** The KPIs in the order of a scorecard, without the retired ones; null when they could not be read. */
  kpis: KpiOption[] | null;
}

export async function loadPanelOptions(
  supabase: Client,
): Promise<PanelOptions | null> {
  const [units, departments, people, scopes, tools, policies, profiles, kpis] =
    await Promise.all([
      supabase
        .from("business_units")
        .select("id, name, head_person_id")
        .order("sort"),
      supabase
        .from("departments")
        .select("id, code, name, unit_id, lead_person_id"),
      supabase
        .from("people")
        .select(
          "id, full_name, display_name, role, department_id, unit_id, employment_status",
        )
        .neq("employment_status", "exited")
        .order("full_name"),
      supabase.rpc("joiner_scope_options"),
      supabase.from("settings").select("value").eq("key", "joiner_tools"),
      // One row per person and policy: every one, or a policy would be missing.
      readAll((from, to) =>
        supabase
          .from("policy_acknowledgements")
          .select("policy")
          .order("id")
          .range(from, to),
      ),
      supabase
        .from("role_profiles")
        .select(
          "role, home_page, capacity_points_per_week, daily_update_required, default_kpi_codes, get_started_steps, joiner_items",
        ),
      supabase
        .from("kpi_definitions")
        .select("code, name, role, department_code")
        .eq("retired", false)
        .order("sort"),
    ]);
  if (units.error || departments.error || people.error) return null;
  const toolList = Array.isArray(tools.data?.[0]?.value)
    ? (tools.data[0].value as unknown[])
    : [];
  return {
    units: (units.data ?? []).map((u) => ({
      id: u.id,
      name: u.name,
      head_person_id: u.head_person_id,
    })),
    departments: inMenuOrder(departments.data ?? []).map((d) => ({
      id: d.id,
      code: d.code,
      name: d.name,
      unit_id: d.unit_id,
      lead_person_id: d.lead_person_id,
    })),
    people: (people.data ?? []).map((p) => ({
      id: p.id,
      name: p.display_name ?? p.full_name,
      role: p.role,
      department_id: p.department_id,
      unit_id: p.unit_id,
    })),
    scopes:
      ((scopes.error ? null : scopes.data) as ScopeRow[] | null)?.map((s) => ({
        id: s.id,
        name: s.name,
        kind: s.kind === "project" ? "project" : "brand",
        holder_name: s.holder_name,
      })) ?? [],
    tools: toolList.flatMap((t) => {
      if (!t || typeof t !== "object") return [];
      const r = t as Record<string, unknown>;
      return typeof r.code === "string" && typeof r.label === "string"
        ? [
            {
              code: r.code,
              label: r.label,
              owner: typeof r.owner === "string" ? r.owner : "",
            },
          ]
        : [];
    }),
    policies: [
      ...new Set((policies?.rows ?? []).map((p) => p.policy).filter(Boolean)),
    ].sort(),
    roleProfiles: (profiles.error ? [] : (profiles.data ?? [])).map((p) => {
      const profile = profileFromRow(p);
      return {
        role: p.role,
        capacity_points_per_week: p.capacity_points_per_week,
        daily_update_required: p.daily_update_required,
        kpi_codes: profile.default_kpi_codes,
        items: profile.joiner_items.map((i) => ({
          item: i.item,
          owner: i.owner,
          days: i.due_working_days,
        })),
        steps: profile.get_started_steps.map((x) => x.label),
      };
    }),
    kpis: kpis.error ? null : (kpis.data ?? []),
  };
}

export interface JoinerSheet {
  id: string;
  status: "draft" | "submitted" | "created" | "cancelled";
  step: number;
  form: JoinerForm;
  checks: JoinerChecks | null;
  personId: string | null;
  createdPersonAt: string | null;
  cancelledReason: string | null;
  updatedAt: string;
  /** Approval first (P1-T21 round 2): who approves it, when it was sent and decided, the note. */
  approverId: string | null;
  submittedAt: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
}

export async function loadJoinerSheet(
  supabase: Client,
  id: string,
): Promise<JoinerSheet | null | "error"> {
  const { data, error } = await supabase
    .from("joiner_setups_public")
    .select(
      "id, work_email, full_name, role, department_id, manager_id, joining_on, status, step, draft, checks, tools, policies, intro_meeting_at, buddy_id, welcome_note, person_id, created_person_at, cancelled_reason, updated_at, approver_id, submitted_at, decided_at, decision_note",
    )
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  if (!data || !data.id || !data.status) return null;
  return {
    id: data.id,
    status: data.status,
    step: data.step ?? 1,
    form: formFromRow({
      work_email: data.work_email ?? "",
      full_name: data.full_name ?? "",
      role: data.role,
      department_id: data.department_id,
      manager_id: data.manager_id,
      joining_on: data.joining_on,
      tools: data.tools,
      policies: data.policies,
      intro_meeting_at: data.intro_meeting_at,
      buddy_id: data.buddy_id,
      welcome_note: data.welcome_note,
      draft: data.draft,
    }),
    checks: parseChecks(data.checks),
    personId: data.person_id,
    createdPersonAt: data.created_person_at,
    cancelledReason: data.cancelled_reason,
    updatedAt: data.updated_at ?? "",
    approverId: data.approver_id,
    submittedAt: data.submitted_at,
    decidedAt: data.decided_at,
    decisionNote: data.decision_note,
  };
}

export interface ProgressItem {
  id: string;
  item: string;
  category: string | null;
  owner_id: string | null;
  due_on: string | null;
  done_at: string | null;
}
export interface ProgressStep {
  id: string;
  label: string;
  required: boolean;
  due_on: string | null;
  done_at: string | null;
  skipped_reason: string | null;
}
export interface ProgressRequest {
  id: string;
  kind: string;
  scope_id: string;
  status: string;
  approver_id: string;
  decided_at: string | null;
  decision_note: string | null;
}
export interface JoinerProgress {
  person: {
    id: string;
    name: string;
    first_sign_in_at: string | null;
    setup_completed_at: string | null;
    joined_on: string | null;
  } | null;
  items: ProgressItem[];
  steps: ProgressStep[];
  requests: ProgressRequest[];
}

export async function loadJoinerProgress(
  supabase: Client,
  personId: string,
): Promise<JoinerProgress | "error"> {
  const [person, items, steps, requests] = await Promise.all([
    supabase
      .from("people")
      .select(
        "id, full_name, display_name, first_sign_in_at, setup_completed_at, joined_on",
      )
      .eq("id", personId)
      .maybeSingle(),
    supabase
      .from("employee_onboarding_items")
      .select("id, item, category, owner_id, due_on, done_at")
      .eq("person_id", personId)
      .order("due_on", { nullsFirst: false }),
    supabase
      .from("person_setup_steps")
      .select("id, label, required, due_on, done_at, skipped_reason")
      .eq("person_id", personId)
      .order("created_at"),
    supabase
      .from("setup_requests")
      .select(
        "id, kind, scope_id, status, approver_id, decided_at, decision_note",
      )
      .eq("person_id", personId)
      .order("created_at"),
  ]);
  if (person.error || items.error || steps.error || requests.error) {
    return "error";
  }
  const p = person.data;
  return {
    person: p
      ? {
          id: p.id,
          name: p.display_name ?? p.full_name,
          first_sign_in_at: p.first_sign_in_at,
          setup_completed_at: p.setup_completed_at,
          joined_on: p.joined_on,
        }
      : null,
    items: (items.data ?? []).map((i) => ({
      id: i.id,
      item: i.item,
      category: i.category,
      owner_id: i.owner_id,
      due_on: i.due_on,
      done_at: i.done_at,
    })),
    steps: (steps.data ?? []).map((s) => ({
      id: s.id,
      label: s.label,
      required: s.required ?? true,
      due_on: s.due_on,
      done_at: s.done_at,
      skipped_reason: s.skipped_reason,
    })),
    requests: (requests.data ?? []).map((r) => ({
      id: r.id,
      kind: r.kind,
      scope_id: r.scope_id,
      status: r.status ?? "pending",
      approver_id: r.approver_id,
      decided_at: r.decided_at,
      decision_note: r.decision_note,
    })),
  };
}
