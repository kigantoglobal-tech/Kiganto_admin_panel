import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { inParts, readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import type { Me } from "@/lib/auth/me";
import { loadRights } from "../../tech/_lib/data";
import type { Rights } from "../../tech/_lib/model";
import {
  projectValueAccess,
  projectValueColumn,
} from "../../tasks/_lib/access";

/**
 * Project reads for /projects and /projects/[code], as the signed-in person
 * (RLS: projects_select, milestones_select, project_members_select,
 * tasks_select). Null means the database could not answer.
 *
 * projects.value is not readable from the table (P1-T14 round 2): the
 * Founder, Business Head, Finance and Head of Sales, and the Account Manager
 * of the project's brand, read it from public.projects_public (round 2b,
 * docs/04 §6); for everyone else it is not asked for, and valueVisible says
 * so (the page shows "Not shown", never a missing value).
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
  /** The viewer may read this project's value (then a null value is "No value recorded"). */
  valueVisible: boolean;
  /** The brand's id; set while its name is null means the viewer may not read the brand (G-10). */
  brand_id: string | null;
  brand: string | null;
  owner: string | null;
  owner_id: string | null;
  unit: string | null;
  /** Kiganto AI and Kiganto Tech projects also have a page under /tech (P4-T08). */
  tech: boolean;
  department: string | null;
}

export interface ProjectDetail extends ProjectRow {
  owner_id: string;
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
  /** They handed it in, or owned the project then or since: they do not accept it. */
  accept_barred_ids: string[] | null;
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
  "id, code, name, kind, status, health, health_reason, start_on, target_end_on, brand_id, owner_id, " +
  "brand:brands(name), owner:people!projects_owner_id_fkey(full_name, display_name), " +
  "unit:business_units(code, name), department:departments(name)";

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
  owner_id: string | null;
  owner: Named | null;
  unit: { code: string; name: string } | null;
  department: { name: string } | null;
}

function toRow(raw: RowRaw, values: ValueMap): ProjectRow {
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
    valueVisible: values.has(raw.id),
    brand_id: raw.brand_id ?? null,
    brand: raw.brand?.name ?? null,
    owner: nameOf(raw.owner),
    owner_id: raw.owner_id ?? null,
    unit: raw.unit?.name ?? null,
    tech: raw.unit?.code === "ai_studio" || raw.unit?.code === "tech",
    department: raw.department?.name ?? null,
  };
}

type Client = Awaited<ReturnType<typeof createClient>>;

/** Project id to value (paise), for the projects whose value the viewer may read; absent otherwise. */
export type ValueMap = Map<string, number | null>;

/**
 * Values for the rows the viewer may read (docs/04 §6): every row for the
 * value roles, the rows of the brands they manage for an Account Manager,
 * none for everyone else (nothing is asked).
 */
async function loadValues(
  supabase: Client,
  me: Me,
  rows: readonly { id: string; brand_id: string | null }[],
): Promise<ValueMap | null> {
  const values: ValueMap = new Map();
  if (!projectValueColumn(me.role) || rows.length === 0) return values;
  let ids = rows.map((row) => row.id);
  if (!projectValueAccess(me.role)) {
    const brandIds = [
      ...new Set(rows.flatMap((row) => (row.brand_id ? [row.brand_id] : []))),
    ];
    if (brandIds.length === 0) return values;
    const brands = await Promise.all(
      inParts(brandIds).map((part) =>
        supabase
          .from("brands")
          .select("id")
          .eq("account_manager_id", me.person.id)
          .in("id", part),
      ),
    );
    if (brands.some((found) => found.error)) return null;
    const mine = new Set(
      brands.flatMap((found) => (found.data ?? []).map((brand) => brand.id)),
    );
    ids = rows
      .filter((row) => row.brand_id && mine.has(row.brand_id))
      .map((row) => row.id);
    if (ids.length === 0) return values;
  }
  const answers = await Promise.all(
    inParts(ids).map((part) =>
      supabase.from("projects_public").select("id, value").in("id", part),
    ),
  );
  if (answers.some((found) => found.error)) return null;
  for (const row of answers.flatMap((found) => found.data ?? [])) {
    if (row.id) values.set(row.id, row.value ?? null);
  }
  return values;
}

/** The values of these projects for whoever may read them, for the lists of Kiganto AI and Kiganto Tech. */
export async function loadProjectValues(
  rows: readonly { id: string; brand_id: string | null }[],
): Promise<ValueMap | null> {
  const me = await requireMe();
  return loadValues(await createClient(), me, rows);
}

export async function loadProjects(): Promise<ProjectRow[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const found = await readAll((from, to) =>
    supabase
      .from("projects")
      .select(COLUMNS)
      .order("code", { ascending: true })
      .order("id")
      .range(from, to),
  );
  if (!found) return null;
  const rows = found.rows as unknown as RowRaw[];
  const values = await loadValues(supabase, me, rows);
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
      /** What the viewer may do here (tech_project_rights, for every project). Null: it could not be asked. */
      rights: Rights | null;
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
    owner_id: string;
    description: string | null;
    docs_complete: boolean | null;
    waiting_since: string | null;
    approver: Named | null;
  };
  const [values, milestones, members, tasks, rights] = await Promise.all([
    loadValues(supabase, me, [raw]),
    supabase
      .from("milestones")
      .select(
        "id, name, due_on, status, acceptance_criteria, accepted_at, accept_barred_ids",
      )
      .eq("project_id", raw.id)
      .order("due_on", { ascending: true })
      .order("created_at", { ascending: true }),
    supabase
      .from("project_members")
      .select(
        "id, role, person:people!project_members_person_id_fkey(full_name, display_name)",
      )
      .eq("project_id", raw.id),
    readAll((from, to) =>
      supabase
        .from("tasks")
        .select(
          "id, key, title, status, due_at, assignee:people!tasks_assignee_id_fkey(full_name, display_name)",
        )
        .eq("project_id", raw.id)
        .order("due_at", { ascending: true })
        .order("id")
        .range(from, to),
    ),
    loadRights(raw.id),
  ]);
  if (!values || milestones.error || members.error || !tasks)
    return { state: "error" };
  return {
    state: "found",
    rights,
    project: {
      ...toRow(raw, values),
      owner_id: raw.owner_id,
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
      tasks.rows as unknown as (Omit<ProjectTaskRow, "assignee"> & {
        assignee: Named | null;
      })[]
    ).map((row) => ({ ...row, assignee: nameOf(row.assignee) })),
  };
}
