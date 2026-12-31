"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { TechFormState } from "./_components/TechForm";
import { techRpc } from "./_lib/data";
import { techErrorMessage } from "./_lib/errors";
import {
  formColumns,
  type ProjectStatus,
  type RecordKind,
  rowVersion,
  type SavedTable,
} from "./_lib/model";
import {
  askApprovalSchema,
  decisionSchema,
  defectSchema,
  defectStepSchema,
  docsSchema,
  evaluationSchema,
  incidentSchema,
  memberSchema,
  milestoneEditSchema,
  milestoneSchema,
  milestoneStepSchema,
  newDefectSchema,
  newEvaluationSchema,
  newIncidentSchema,
  newProjectSchema,
  newReleaseSchema,
  projectSchema,
  projectStepSchema,
  releaseSchema,
} from "./_lib/schema";

/**
 * AI and Tech writes (docs/02 F26), and those of every other project (F8), as the signed-in person. The policies and
 * triggers decide who writes what and which step comes next (docs/04 §3
 * "Tasks and projects"); the database works out due days, approvals and codes.
 */

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
):
  | { data: z.output<S>; values: Record<string, string> }
  | { state: TechFormState } {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data, values };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  // A hidden field that does not parse has no place to show its message.
  const error =
    fields.id ??
    fields.project_id ??
    fields.to ??
    fields.seen ??
    "Check the marked fields.";
  return { state: { fields, values, error } };
}

type Table = RecordKind | "projects" | "milestones";

const STALE =
  "Nothing was saved. Someone changed this after the form was filled in, or you can no longer change it.";

const MOVED =
  "Nothing was changed. Someone moved this meanwhile, or you can no longer change it. Look at where it stands now.";

/** A project's page under /projects shows its milestones and members too. */
function refresh(table: Table | "project_members"): void {
  revalidatePath("/tech", "layout");
  revalidatePath("/ai");
  if (["projects", "milestones", "project_members"].includes(table))
    revalidatePath("/projects", "layout");
}

/**
 * A row that RLS hides or that is gone matches nothing: a refusal, not a
 * success. With `from`, so does one that has left that status meanwhile.
 */
async function update(
  table: Table,
  id: string,
  change: Record<string, unknown>,
  values: Record<string, string>,
  from?: ProjectStatus,
): Promise<TechFormState> {
  const supabase = await createClient();
  let query = supabase
    .from(table as "projects")
    .update(change)
    .eq("id", id);
  if (from) query = query.eq("status", from);
  const { data, error } = await query.select("id");
  if (error) return { error: techErrorMessage(error), values };
  if (!data || data.length === 0) {
    if (!from) return { error: techErrorMessage({ code: "42501" }), values };
    refresh(table); // the page then shows where it stands
    return { error: MOVED, values };
  }
  refresh(table);
  return { saved: true };
}

/**
 * Saves a details form, but only while every column it writes still holds what
 * the fields were filled from (`seen`, model.ts rowVersion). The row is read,
 * compared, and changed only if nobody saved it in between (updated_at). The
 * answer carries the new version.
 */
async function save(
  table: SavedTable,
  id: string,
  change: Record<string, unknown>,
  seen: Record<string, unknown>,
  values: Record<string, string>,
): Promise<TechFormState> {
  const supabase = await createClient();
  const columns = [...formColumns(table), "updated_at"].join(", ");
  const read = await supabase
    .from(table as "projects")
    .select(columns)
    .eq("id", id)
    .maybeSingle();
  if (read.error) return { error: techErrorMessage(read.error), values };
  const row = read.data as unknown as Record<string, unknown> | null;
  if (!row) return { error: techErrorMessage({ code: "42501" }), values };
  const stale = () => {
    // The page then has the newer row to load.
    refresh(table);
    return { error: STALE, stale: true, values };
  };
  if (Object.keys(change).some((c) => (seen[c] ?? null) !== (row[c] ?? null)))
    return stale();
  const { data, error } = await supabase
    .from(table as "projects")
    .update(change)
    .eq("id", id)
    .eq("updated_at", String(row.updated_at))
    .select(columns);
  if (error) return { error: techErrorMessage(error), values };
  if (!data || data.length === 0) return stale();
  refresh(table);
  return { saved: true, version: rowVersion(table, data[0]) };
}

/** Adds a row and answers its id. */
async function insert(
  table: Table | "project_members",
  row: Record<string, unknown>,
): Promise<{ id: string } | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table as "projects")
    .insert(row)
    .select("id")
    .single();
  if (error || !data) return { error: techErrorMessage(error) };
  refresh(table);
  return { id: data.id };
}

/** Every department's project, with its first milestones or neither (public.create_project). */
export async function createProject(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(newProjectSchema, formData);
  if ("state" in form) return form.state;
  const { page, team, steps, ...project } = form.data;
  const supabase = await createClient();
  const { data: code, error } = await techRpc<string>(
    supabase,
    "create_project",
    { p_project: { ...project, department: team }, p_steps: steps },
  );
  if (error || !code)
    return {
      error:
        error?.code === "42501"
          ? "You cannot add a project in this department for this brand. Choose another department or brand."
          : techErrorMessage(error),
      values: form.values,
    };
  refresh("projects");
  return openMade(
    `${page === "projects" ? "" : "/tech"}/projects/${encodeURIComponent(code)}`,
  );
}

export async function saveProject(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(projectSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("projects", id, change, seen, form.values);
}

export async function moveProject(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(projectStepSchema, formData);
  if ("state" in form) return form.state;
  const { id, to, from } = form.data;
  return update("projects", id, { status: to }, form.values, from);
}

/** Sends the proposal for its internal approval, or names another approver while it waits. */
export async function askApproval(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(askApprovalSchema, formData);
  if ("state" in form) return form.state;
  const { id, approver_id } = form.data;
  return update(
    "projects",
    id,
    { status: "awaiting_approval", approver_id },
    form.values,
  );
}

export async function decideProposal(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(decisionSchema, formData);
  if ("state" in form) return form.state;
  const { id, decision, note, seen } = form.data;
  const supabase = await createClient();
  const { error } = await techRpc(supabase, "decide_project_proposal", {
    p_project_id: id,
    p_approve: decision === "approve",
    p_note: note,
    p_seen: seen,
  });
  revalidatePath("/tech", "layout");
  revalidatePath("/ai");
  if (error) return { error: techErrorMessage(error), values: form.values };
  return { saved: true };
}

export async function confirmDocs(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(docsSchema, formData);
  if ("state" in form) return form.state;
  const { id, docs_complete } = form.data;
  return update("projects", id, { docs_complete }, form.values);
}

export async function addMilestone(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(milestoneSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("milestones", form.data);
  return "error" in added ? { ...added, values: form.values } : { saved: true };
}

export async function saveMilestone(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(milestoneEditSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("milestones", id, change, seen, form.values);
}

export async function moveMilestone(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(milestoneStepSchema, formData);
  if ("state" in form) return form.state;
  return update(
    "milestones",
    form.data.id,
    { status: form.data.to },
    form.values,
  );
}

export async function addMember(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(memberSchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data: already } = await supabase
    .from("project_members")
    .select("id")
    .eq("project_id", form.data.project_id)
    .eq("person_id", form.data.person_id)
    .limit(1);
  if (already?.length)
    return {
      fields: { person_id: "This person is already on the project." },
      values: form.values,
    };
  const added = await insert("project_members", form.data);
  return "error" in added ? { ...added, values: form.values } : { saved: true };
}

export async function createDefect(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(newDefectSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("defects", form.data);
  if ("error" in added) return { ...added, values: form.values };
  return openMade(`/tech/defects/${added.id}`);
}

export async function saveDefect(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(defectSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("defects", id, change, seen, form.values);
}

export async function moveDefect(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(defectStepSchema, formData);
  if ("state" in form) return form.state;
  return update("defects", form.data.id, { status: form.data.to }, form.values);
}

export async function createRelease(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(newReleaseSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("releases", form.data);
  if ("error" in added) return { ...added, values: form.values };
  return openMade(`/tech/releases/${added.id}`);
}

export async function saveRelease(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(releaseSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("releases", id, change, seen, form.values);
}

export async function createIncident(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(newIncidentSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("incidents", form.data);
  if ("error" in added) return { ...added, values: form.values };
  return openMade(`/tech/incidents/${added.id}`);
}

export async function saveIncident(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(incidentSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("incidents", id, change, seen, form.values);
}

export async function createEvaluation(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(newEvaluationSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("evaluations", form.data);
  if ("error" in added) return { ...added, values: form.values };
  return openMade(`/tech/evaluations/${added.id}`);
}

export async function saveEvaluation(
  _previous: TechFormState,
  formData: FormData,
): Promise<TechFormState> {
  await requireMe();
  const form = read(evaluationSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...change } = form.data;
  return save("evaluations", id, change, seen, form.values);
}
