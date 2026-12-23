import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { projectValueAccess } from "../../tasks/_lib/access";

/**
 * Project reads for /projects and /projects/[code], as the signed-in person
 * (RLS: projects_select, milestones_select, project_members_select,
 * tasks_select). Null means the database could not answer.
 *
 * projects.value is not readable from the table (P1-T14 round 2): the Team
 * Lead and above and Finance read it from public.projects_public; for
 * everyone else it stays null and the pages do not show it.
 */

export interface ProjectRow {
  id: string;
  code: string;
  name: string;
  kind: EnumValue<"project_kind">;
  status: EnumValue<"project_status">;
  health: EnumValue<"health"> | null;
  health_reason: string | null;
  start_on: string | null;
  target_end_on: string | null;
  /** Paise (G-08); null when no value is recorded, or when the viewer may not read it. */
  value: number | null;
  /** The brand's id; set while its name is null means the viewer may not read the brand (G-10). */
  brand_id: string | null;
  brand: string | null;
  owner: string | null;
  unit: string | null;
  department: string | null;
}

export interface ProjectDetail extends ProjectRow {
  description: string | null;
  docs_complete: boolean | null;
  waiting_since: string | null;
  approver: string | null;
}

export interface MilestoneRow {
  id: string;
  name: string;
  due_on: string;
  status: EnumValue<"milestone_status">;
  acceptance_criteria: string | null;
  accepted_at: string | null;
}

export interface MemberRow {
  id: string;
  name: string;
  role: string | null;
}

export interface ProjectTaskRow {
  id: string;
  key: string;
  title: string;
  status: EnumValue<"task_status">;
  due_at: string;
  assignee: string | null;
}

interface Named {
  full_name: string;
  display_name: string | null;
}

const nameOf = (value: Named | null | undefined) =>
  value ? value.display_name || value.full_name : null;

const COLUMNS =
  "id, code, name, kind, status, health, health_reason, start_on, target_end_on, brand_id, " +
  "brand:brands(name), owner:people!projects_owner_id_fkey(full_name, display_name), " +
  "unit:business_units(name), department:departments(name)";

interface RowRaw {
  id: string;
  code: string;
  name: string;
  kind: EnumValue<"project_kind">;
  status: EnumValue<"project_status">;
  health: EnumValue<"health"> | null;
  health_reason: string | null;
  start_on: string | null;
  target_end_on: string | null;
  brand_id: string | null;
  brand: { name: string } | null;
  owner: Named | null;
  unit: { name: string } | null;
  department: { name: string } | null;
}

function toRow(raw: RowRaw, values: Map<string, number | null>): ProjectRow {
  return {
    id: raw.id,
    code: raw.code,
    name: raw.name,
    kind: raw.kind,
    status: raw.status,
    health: raw.health,
    health_reason: raw.health_reason,
    start_on: raw.start_on,
    target_end_on: raw.target_end_on,
    value: values.get(raw.id) ?? null,
    brand_id: raw.brand_id ?? null,
    brand: raw.brand?.name ?? null,
    owner: nameOf(raw.owner),
    unit: raw.unit?.name ?? null,
    department: raw.department?.name ?? null,
  };
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Values (paise) for the roles that may read them; an empty map for everyone else (nothing is asked). */
async function loadValues(
  supabase: Client,
  allowed: boolean,
  ids: string[],
): Promise<Map<string, number | null> | null> {
  const values = new Map<string, number | null>();
  if (!allowed || ids.length === 0) return values;
  const { data, error } = await supabase
    .from("projects_public")
    .select("id, value")
    .in("id", ids);
  if (error) return null;
  for (const row of data ?? []) {
    if (row.id) values.set(row.id, row.value ?? null);
  }
  return values;
}

export async function loadProjects(): Promise<ProjectRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(COLUMNS)
    .order("code", { ascending: true })
    .limit(500);
  if (error || !data) return null;
  const rows = data as unknown as RowRaw[];
  const values = await loadValues(
    supabase,
    projectValueAccess(me.role),
    rows.map((row) => row.id),
  );
  if (!values) return null;
  return rows.map((row) => toRow(row, values));
}

export type ProjectLoad =
  | {
      state: "found";
      project: ProjectDetail;
      milestones: MilestoneRow[];
      members: MemberRow[];
      tasks: ProjectTaskRow[];
    }
  | { state: "missing" }
  | { state: "error" };

export async function loadProject(code: string): Promise<ProjectLoad> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(
      `${COLUMNS}, description, docs_complete, waiting_since, approver:people!projects_approver_id_fkey(full_name, display_name)`,
    )
    .eq("code", code)
    .maybeSingle();
  if (error) return { state: "error" };
  if (!data) return { state: "missing" };
  const raw = data as unknown as RowRaw & {
    description: string | null;
    docs_complete: boolean | null;
    waiting_since: string | null;
    approver: Named | null;
  };
  const [values, milestones, members, tasks] = await Promise.all([
    loadValues(supabase, projectValueAccess(me.role), [raw.id]),
    supabase
      .from("milestones")
      .select("id, name, due_on, status, acceptance_criteria, accepted_at")
      .eq("project_id", raw.id)
      .order("due_on", { ascending: true }),
    supabase
      .from("project_members")
      .select(
        "id, role, person:people!project_members_person_id_fkey(full_name, display_name)",
      )
      .eq("project_id", raw.id),
    supabase
      .from("tasks")
      .select(
        "id, key, title, status, due_at, assignee:people!tasks_assignee_id_fkey(full_name, display_name)",
      )
      .eq("project_id", raw.id)
      .order("due_at", { ascending: true })
      .limit(200),
  ]);
  if (!values || milestones.error || members.error || tasks.error)
    return { state: "error" };
  return {
    state: "found",
    project: {
      ...toRow(raw, values),
      description: raw.description,
      docs_complete: raw.docs_complete,
      waiting_since: raw.waiting_since,
      approver: nameOf(raw.approver),
    },
    milestones: (milestones.data ?? []) as MilestoneRow[],
    members: (
      (members.data ?? []) as unknown as {
        id: string;
        role: string | null;
        person: Named | null;
      }[]
    ).map((row) => ({
      id: row.id,
      role: row.role,
      name: nameOf(row.person) ?? "Someone you cannot see",
    })),
    tasks: (
      (tasks.data ?? []) as unknown as (Omit<ProjectTaskRow, "assignee"> & {
        assignee: Named | null;
      })[]
    ).map((row) => ({ ...row, assignee: nameOf(row.assignee) })),
  };
}
