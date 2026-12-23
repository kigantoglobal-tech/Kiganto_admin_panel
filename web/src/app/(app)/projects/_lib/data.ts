import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";

/**
 * Project reads for /projects and /projects/[code], as the signed-in person
 * (RLS: projects_select, milestones_select, project_members_select,
 * tasks_select). Null means the database could not answer.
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
  /** Paise (G-08); null when no value is recorded. */
  value: number | null;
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
  "id, code, name, kind, status, health, health_reason, start_on, target_end_on, value, " +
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
  value: number | null;
  brand: { name: string } | null;
  owner: Named | null;
  unit: { name: string } | null;
  department: { name: string } | null;
}

function toRow(raw: RowRaw): ProjectRow {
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
    value: raw.value,
    brand: raw.brand?.name ?? null,
    owner: nameOf(raw.owner),
    unit: raw.unit?.name ?? null,
    department: raw.department?.name ?? null,
  };
}

export async function loadProjects(): Promise<ProjectRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(COLUMNS)
    .order("code", { ascending: true })
    .limit(500);
  if (error || !data) return null;
  return (data as unknown as RowRaw[]).map(toRow);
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
  await requireMe();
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
  const [milestones, members, tasks] = await Promise.all([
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
  if (milestones.error || members.error || tasks.error)
    return { state: "error" };
  return {
    state: "found",
    project: {
      ...toRow(raw),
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
