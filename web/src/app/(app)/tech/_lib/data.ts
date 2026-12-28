import {
  istToday,
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { inParts, readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { isTop } from "@/lib/top";
import {
  asDefectStatus,
  type DefectStatus,
  type MilestoneStatus,
  NO_RIGHTS,
  type ProjectStatus,
  type Rights,
  type Severity,
  TECH_UNITS,
  techPlace,
  type TechBranch,
} from "./model";
import { nextProjectStep, type Proposal, waitsForApproval } from "./overview";
import { readSteps } from "./steps";

/**
 * AI and Tech reads (docs/02 F26), as the signed-in person: RLS decides every
 * row (defects, releases, incidents and evaluations: same as the project).
 * Null means the database could not answer.
 */

export const LIST_LIMIT = 200;

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The functions of 20261226080000_30_tech.sql and 20261227130000_46_projects_for_all.sql,
 * with the type of their answer.
 */
export async function techRpc<T>(
  supabase: Client,
  name:
    | "tech_project_rights"
    | "tech_projects_rights"
    | "tech_project_people"
    | "defect_fix_hours"
    | "decide_project_proposal"
    | "new_project_departments"
    | "new_project_brands"
    | "create_project",
  args: Record<string, unknown> = {},
): Promise<{
  data: T | null;
  error: { code?: string; message?: string } | null;
}> {
  await requireMe();
  // tech_projects_rights is not in the generated types yet (P5-FIX).
  const { data, error } = await supabase.rpc(
    name as "tech_project_rights",
    args as never,
  );
  return { data: data as T | null, error };
}

export interface ProjectRef {
  id: string;
  code: string;
  name: string;
  /** Kiganto AI or Kiganto Tech. */
  unit: { code: string } | null;
}
export interface TechProject extends ProjectRef {
  kind: EnumValue<"project_kind">;
  status: ProjectStatus;
  health: EnumValue<"health"> | null;
  health_reason: string | null;
  start_on: string | null;
  target_end_on: string | null;
  docs_complete: boolean | null;
  waiting_since: string | null;
  approved_at: string | null;
  brand_id: string | null;
  brand: { name: string } | null;
  department: { name: string } | null;
  unit: { code: string; name: string } | null;
  owner: PersonRef | null;
  approver_id: string | null;
  approver: PersonRef | null;
  needs_approval: boolean | null;
}
/** A project of the list, with what decides who may change it. */
export interface TechProjectRow extends TechProject {
  unit_id: string | null;
  department_id: string | null;
}
export interface TechProjectDetail extends TechProject {
  description: string | null;
  owner_id: string;
  approved_by: PersonRef | null;
  proposal_version: number;
}
export interface Milestone {
  id: string;
  name: string;
  due_on: string;
  status: MilestoneStatus;
  acceptance_criteria: string | null;
  accepted_at: string | null;
  accepted_by: PersonRef | null;
  accept_barred_ids: string[] | null;
}
export interface Defect {
  id: string;
  title: string;
  severity: Severity;
  status: DefectStatus;
  reported_on: string;
  due_on: string | null;
  resolved_on: string | null;
  owner_id: string | null;
  owner: PersonRef | null;
  project: ProjectRef;
}
export interface Release {
  id: string;
  version: string;
  released_at: string;
  rolled_back: boolean | null;
  caused_incident: boolean | null;
  notes: string | null;
  project: ProjectRef;
}
export interface Incident {
  id: string;
  severity: Severity;
  started_at: string;
  restored_at: string | null;
  cause: string | null;
  release_id: string | null;
  release: { id: string; version: string } | null;
  project: ProjectRef;
}
export interface Evaluation {
  id: string;
  metric: string;
  value: number;
  target: number | null;
  run_at: string;
  release_id: string | null;
  release: { id: string; version: string } | null;
  project: ProjectRef;
}
export interface RecordOf {
  defects: Defect;
  releases: Release;
  incidents: Incident;
  evaluations: Evaluation;
}

const UNIT = "unit:business_units!inner(code, name)";
const PROJECT: string =
  "id, code, name, kind, status, health, health_reason, start_on, target_end_on, docs_complete, " +
  "waiting_since, approved_at, brand_id, brand:brands(name), department:departments(name), " +
  `approver_id, needs_approval, ${UNIT}, owner:people!projects_owner_id_fkey(${PERSON_EMBED}), ` +
  `approver:people!projects_approver_id_fkey(${PERSON_EMBED})`;
const PROJECT_DETAIL: string =
  `${PROJECT}, description, owner_id, proposal_version, ` +
  `approved_by:people!projects_approved_by_fkey(${PERSON_EMBED})`;
const OF_PROJECT =
  "project:projects!inner(id, code, name, unit:business_units!inner(code))";
const COLUMNS: Readonly<Record<keyof RecordOf, string>> = {
  defects: `id, title, severity, status, reported_on, due_on, resolved_on, owner_id, owner:people!defects_owner_id_fkey(${PERSON_EMBED}), ${OF_PROJECT}`,
  releases: `id, version, released_at, rolled_back, caused_incident, notes, ${OF_PROJECT}`,
  incidents: `id, severity, started_at, restored_at, cause, release_id, release:releases(id, version), ${OF_PROJECT}`,
  evaluations: `id, metric, value, target, run_at, release_id, release:releases(id, version), ${OF_PROJECT}`,
};

type WithPeople<T, K extends keyof T> = Omit<T, K> &
  Record<K, PersonEmbed | null>;

function toDefect(raw: WithPeople<Defect, "owner">): Defect {
  return {
    ...raw,
    status: asDefectStatus(raw.status),
    owner: person(raw.owner),
  };
}

/**
 * Every project of the branch the person can open. The numbers above the list
 * count them all, so the page filters and orders what was read here.
 */
export async function loadTechProjects(
  unit: TechBranch,
): Promise<TechProjectRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const found = await readAll((from, to) =>
    supabase
      .from("projects")
      .select(`${PROJECT}, unit_id, department_id`)
      .eq("unit.code", unit)
      .order("code", { ascending: true })
      .order("id")
      .range(from, to),
  );
  if (!found) return null;
  return (
    found.rows as unknown as WithPeople<TechProjectRow, "owner" | "approver">[]
  ).map((raw) => ({
    ...raw,
    owner: person(raw.owner),
    approver: person(raw.approver),
  }));
}

/** The most projects tech_projects_rights answers in one call. */
const RIGHTS_AT_ONCE = 200;

export interface RowRights {
  /** May move it to its next step (projects_update). */
  edit: boolean;
  /** May decide on its proposal. */
  decide: boolean;
}

/**
 * What the person may do in each row, as the database says it: which buttons
 * show. Who decides on a proposal is asked for each one that waits. Who may
 * change a project depends on its department, unit and brand alone
 * (can_edit_project), so one project answers for all that share them. The
 * Founder and the Business Head may do both everywhere (docs/04 ¹⁵). Null
 * when it could not be asked.
 */
export async function loadRowRights(
  rows: readonly TechProjectRow[],
): Promise<Map<string, RowRights> | null> {
  const me = await requireMe();
  const rights = new Map<string, RowRights>();
  if (isTop(me.role)) {
    for (const row of rows)
      rights.set(row.id, { edit: true, decide: waitsForApproval(row) });
    return rights;
  }
  const place = (row: TechProjectRow) =>
    [row.department_id, row.unit_id, row.brand_id].join("|");
  const waiting = rows.filter(waitsForApproval);
  const asked = new Map(waiting.map((row) => [place(row), row.id]));
  for (const row of rows)
    if (nextProjectStep(row) && !asked.has(place(row)))
      asked.set(place(row), row.id);
  const ids = [
    ...new Set([...waiting.map((row) => row.id), ...asked.values()]),
  ];
  const supabase = await createClient();
  const read = await Promise.all(
    inParts(ids, RIGHTS_AT_ONCE).map((part) =>
      techRpc<(Rights & { project_id: string })[]>(
        supabase,
        "tech_projects_rights",
        { p_project_ids: part },
      ),
    ),
  );
  if (read.some(({ data, error }) => error || !data)) return null;
  const answers = new Map(
    read.flatMap(({ data }) => data ?? []).map((one) => [one.project_id, one]),
  );
  for (const row of rows)
    rights.set(row.id, {
      edit: answers.get(asked.get(place(row)) ?? "")?.can_edit === true,
      decide: answers.get(row.id)?.can_decide === true,
    });
  return rights;
}

/** The proposals that wait, as an approver reads them; one that could not be read is not in it. */
export async function loadProposals(
  ids: readonly string[],
): Promise<Map<string, Proposal>> {
  await requireMe();
  const proposals = new Map<string, Proposal>();
  if (ids.length === 0) return proposals;
  const supabase = await createClient();
  const answers = await Promise.all(
    inParts([...ids]).map((part) =>
      supabase
        .from("projects")
        .select("id, name, kind, brand_id, description, proposal_version")
        .in("id", part),
    ),
  );
  for (const { id, ...proposal } of answers.flatMap(({ data }) => data ?? []))
    proposals.set(id, proposal);
  return proposals;
}

/**
 * An address of one of the two branches that is about the other one: a filter
 * by a project of it, or a remark on its page. From before Kiganto AI had a
 * page of its own (/ai). Null: it is right, or nobody can say.
 */
export async function otherBranch(
  unit: TechBranch,
  { project, thread }: { project: string | null; thread: string | null },
): Promise<TechBranch | null> {
  await requireMe();
  if (!project && !thread) return null;
  const supabase = await createClient();
  if (project) {
    const { data } = await supabase
      .from("projects")
      .select("unit:business_units!inner(code)")
      .eq("code", project)
      .in("unit.code", TECH_UNITS)
      .maybeSingle();
    const code = (data as unknown as { unit: { code: TechBranch } } | null)
      ?.unit.code;
    if (code) return code === unit ? null : code;
  }
  if (!thread) return null;
  const { data } = await supabase
    .from("threads")
    .select("page_key")
    .eq("id", thread)
    .eq("record_type", "page")
    .maybeSingle();
  const place = (["ai_studio", "tech"] as const).find(
    (code) => techPlace(code).key === data?.page_key,
  );
  return place && place !== unit ? place : null;
}

/** The projects a list can be filtered by, or a record filed on. */
export async function loadProjectOptions(
  unit: TechBranch,
): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const found = await readAll((from, to) =>
    supabase
      .from("projects")
      .select(`id, code, name, ${UNIT}`)
      .eq("unit.code", unit)
      .order("code", { ascending: true })
      .order("id")
      .range(from, to),
  );
  if (!found) return null;
  return (found.rows as unknown as ProjectRef[]).map((row) => ({
    id: row.code,
    label: `${row.code} · ${row.name}`,
  }));
}

/** Each list shows newest first, except open defects: the earliest due first. */
export interface RecordFilters {
  /** One of the two branches; null: both, where the project is known. */
  unit: TechBranch | null;
  /** A project code. */
  project: string | null;
  severity: Severity | null;
  /** defects: open, fixed, closed; releases: rolled_back, incident; incidents: open, restored. */
  state: string | null;
  /** Open defects past their due day. */
  late: boolean;
  metric: string | null;
}
export const NO_FILTERS: RecordFilters = {
  unit: null,
  project: null,
  severity: null,
  state: null,
  late: false,
  metric: null,
};

export async function loadDefects(
  f: RecordFilters,
  limit = LIST_LIMIT,
): Promise<Defect[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("defects").select(COLUMNS.defects);
  if (f.unit) query = query.eq("project.unit.code", f.unit);
  if (f.project) query = query.eq("project.code", f.project);
  if (f.severity) query = query.eq("severity", f.severity);
  if (f.state) query = query.eq("status", f.state);
  if (f.late) query = query.eq("status", "open").lt("due_on", istToday());
  const { data, error } = await query
    .order("due_on", { ascending: f.state === "open" || f.late })
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error || !data) return null;
  return (data as unknown as WithPeople<Defect, "owner">[]).map(toDefect);
}

export async function loadReleases(
  f: RecordFilters,
  limit = LIST_LIMIT,
): Promise<Release[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("releases").select(COLUMNS.releases);
  if (f.unit) query = query.eq("project.unit.code", f.unit);
  if (f.project) query = query.eq("project.code", f.project);
  if (f.state === "rolled_back") query = query.eq("rolled_back", true);
  if (f.state === "incident") query = query.eq("caused_incident", true);
  const { data, error } = await query
    .order("released_at", { ascending: false })
    .limit(limit);
  return error || !data ? null : (data as unknown as Release[]);
}

export async function loadIncidents(
  f: RecordFilters,
  limit = LIST_LIMIT,
): Promise<Incident[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("incidents").select(COLUMNS.incidents);
  if (f.unit) query = query.eq("project.unit.code", f.unit);
  if (f.project) query = query.eq("project.code", f.project);
  if (f.severity) query = query.eq("severity", f.severity);
  if (f.state === "open") query = query.is("restored_at", null);
  if (f.state === "restored") query = query.not("restored_at", "is", null);
  const { data, error } = await query
    .order("started_at", { ascending: false })
    .limit(limit);
  return error || !data ? null : (data as unknown as Incident[]);
}

export async function loadEvaluations(
  f: RecordFilters,
  limit = LIST_LIMIT,
): Promise<Evaluation[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("evaluations").select(COLUMNS.evaluations);
  if (f.unit) query = query.eq("project.unit.code", f.unit);
  if (f.project) query = query.eq("project.code", f.project);
  if (f.metric)
    query = query.ilike("metric", `%${f.metric.replace(/[\\%_]/g, "\\$&")}%`);
  const { data, error } = await query
    .order("run_at", { ascending: false })
    .limit(limit);
  return error || !data ? null : (data as unknown as Evaluation[]);
}

/** The newest run of each metric of a project, however long ago. */
export async function loadLatestEvaluations(
  projectId: string,
): Promise<Evaluation[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .rpc("tech_latest_evaluations", { p_project_id: projectId })
    .select(COLUMNS.evaluations);
  return error || !data ? null : (data as unknown as Evaluation[]);
}

/** One record; "missing" when it does not exist or the person may not see it (they look the same). */
export async function loadRecord<K extends keyof RecordOf>(
  kind: K,
  id: string,
): Promise<RecordOf[K] | "missing" | null> {
  await requireMe();
  if (!UUID.test(id)) return "missing";
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(kind as "defects")
    .select(COLUMNS[kind])
    .eq("id", id)
    .maybeSingle();
  if (error) return null;
  if (!data) return "missing";
  return (
    kind === "defects"
      ? toDefect(data as unknown as WithPeople<Defect, "owner">)
      : data
  ) as RecordOf[K];
}

/** One AI and Tech project by its code. */
export async function loadTechProject(
  code: string,
): Promise<TechProjectDetail | "missing" | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("projects")
    .select(PROJECT_DETAIL)
    .eq("code", code)
    .in("unit.code", TECH_UNITS)
    .maybeSingle();
  if (error) return null;
  if (!data) return "missing";
  const raw = data as unknown as WithPeople<
    TechProjectDetail,
    "owner" | "approver" | "approved_by"
  >;
  return {
    ...raw,
    owner: person(raw.owner),
    approver: person(raw.approver),
    approved_by: person(raw.approved_by),
  };
}

/** What the person may do on the project: which buttons show. Null when it could not be asked. */
export async function loadRights(projectId: string): Promise<Rights | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await techRpc<Rights[]>(
    supabase,
    "tech_project_rights",
    { p_project_id: projectId },
  );
  return error || !data ? null : (data[0] ?? NO_RIGHTS);
}

export interface ProjectPerson extends PersonRef {
  can_fix: boolean;
  can_approve: boolean;
}
/** Null when they could not be asked, which is not "nobody". */
export async function loadPeople(
  projectId: string,
): Promise<ProjectPerson[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await techRpc<
    {
      person_id: string;
      person_name: string;
      can_fix: boolean;
      can_approve: boolean;
    }[]
  >(supabase, "tech_project_people", { p_project_id: projectId });
  if (error || !data) return null;
  return data.map((row) => ({
    id: row.person_id,
    name: row.person_name,
    can_fix: row.can_fix,
    can_approve: row.can_approve,
  }));
}

export async function loadMilestones(
  projectId: string,
): Promise<Milestone[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("milestones")
    .select(
      `id, name, due_on, status, acceptance_criteria, accepted_at, accept_barred_ids, accepted_by:people!milestones_accepted_by_fkey(${PERSON_EMBED})`,
    )
    .eq("project_id", projectId)
    .order("due_on", { ascending: true })
    .order("created_at", { ascending: true });
  if (error || !data) return null;
  return (data as unknown as WithPeople<Milestone, "accepted_by">[]).map(
    (row) => ({ ...row, accepted_by: person(row.accepted_by) }),
  );
}

export async function loadMembers(
  projectId: string,
): Promise<
  { id: string; person: PersonRef | null; role: string | null }[] | null
> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("project_members")
    .select(
      `id, role, person:people!project_members_person_id_fkey(${PERSON_EMBED})`,
    )
    .eq("project_id", projectId)
    .order("created_at", { ascending: true });
  if (error || !data) return null;
  return (
    data as unknown as {
      id: string;
      role: string | null;
      person: PersonEmbed | null;
    }[]
  ).map((row) => ({ ...row, person: person(row.person) }));
}

/** Working hours to fix a defect, by severity, as the database counts them (G-09). */
export async function loadFixHours(): Promise<
  { severity: Severity; hours: number }[]
> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await techRpc<{ severity: Severity; hours: number }[]>(
    supabase,
    "defect_fix_hours",
  );
  return data ?? [];
}

export interface NewProjectDepartment {
  /** departments.code */
  code: string;
  name: string;
  /** Kiganto AI or Tech: these have a proposal and its approval. */
  tech: boolean;
  /** An Account Manager adds projects for a brand of theirs only. */
  needsBrand: boolean;
}

/** The departments the person may add a project for; null when the database could not say. */
export async function loadNewProjectDepartments(): Promise<
  NewProjectDepartment[] | null
> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await techRpc<
    {
      department_code: string;
      department_name: string;
      is_tech: boolean;
      needs_brand: boolean;
    }[]
  >(supabase, "new_project_departments");
  if (error || !data) return null;
  return data.map((row) => ({
    code: row.department_code,
    name: row.department_name,
    tech: row.is_tech,
    needsBrand: row.needs_brand,
  }));
}

export interface NewProjectChoices {
  departments: NewProjectDepartment[];
  brands: Option[];
  owners: Option[];
  /** The names of settings.project_steps (Q-33). */
  steps: string[];
}

/** What the form of a new project offers. The database checks all of it again. */
export async function loadNewProjectChoices(): Promise<NewProjectChoices | null> {
  await requireMe();
  const supabase = await createClient();
  const [departments, brands, people, steps] = await Promise.all([
    loadNewProjectDepartments(),
    techRpc<{ brand_id: string; brand_name: string }[]>(
      supabase,
      "new_project_brands",
    ),
    supabase
      .from("people")
      .select(PERSON_EMBED)
      .in("role", [
        "founder",
        "business_head",
        "digital_marketing_head",
        "operations_head",
        "account_manager",
        "team_lead",
        "employee",
      ])
      .neq("employment_status", "exited")
      .order("full_name", { ascending: true })
      .limit(500),
    supabase
      .from("settings")
      .select("value")
      .eq("key", "project_steps")
      .maybeSingle(),
  ]);
  if (!departments || brands.error || people.error || steps.error) return null;
  return {
    departments,
    brands: (brands.data ?? []).map((b) => ({
      id: b.brand_id,
      label: b.brand_name,
    })),
    owners: ((people.data ?? []) as PersonEmbed[]).map((p) => ({
      id: p.id,
      label: p.display_name || p.full_name,
    })),
    steps: readSteps(steps.data?.value),
  };
}
