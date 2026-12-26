"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { techRpc } from "./_lib/data";
import { techErrorMessage } from "./_lib/errors";
import { type RecordKind, TEAMS } from "./_lib/model";
import {
  askApprovalSchema,
  decisionSchema,
  defectSchema,
  defectStepSchema,
  docsSchema,
  evaluationSchema,
  incidentSchema,
  memberSchema,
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
 * AI and Tech writes (docs/02 F26), as the signed-in person. The policies and
 * triggers decide who writes what and which step comes next (docs/04 §3
 * "Tasks and projects"); the database works out due days, approvals and codes.
 */

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
):
  | { data: z.output<S>; values: Record<string, string> }
  | { state: RegisterFormState } {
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
    fields.id ?? fields.project_id ?? fields.to ?? "Check the marked fields.";
  return { state: { fields, values, error } };
}

type Table = RecordKind | "projects" | "milestones";

/** A row that RLS hides or that is gone matches nothing: a refusal, not a success. */
async function update(
  table: Table,
  id: string,
  change: Record<string, unknown>,
  values: Record<string, string>,
): Promise<RegisterFormState> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table as "projects")
    .update(change)
    .eq("id", id)
    .select("id");
  if (error) return { error: techErrorMessage(error), values };
  if (!data || data.length === 0)
    return { error: techErrorMessage({ code: "42501" }), values };
  revalidatePath("/tech", "layout");
  return { saved: true };
}

/** Adds a row and answers its id. */
async function insert(
  table: Table | "project_members",
  row: Record<string, unknown>,
): Promise<{ id: string } | { error: string }> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from(table as "projects")
    .insert(row as never)
    .select("id")
    .single();
  if (error || !data) return { error: techErrorMessage(error) };
  revalidatePath("/tech", "layout");
  return { id: data.id };
}

export async function createProject(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newProjectSchema, formData);
  if ("state" in form) return form.state;
  const { team, ...project } = form.data;
  const supabase = await createClient();
  const { data: department } = await supabase
    .from("departments")
    .select("id, unit_id")
    .eq("code", TEAMS.find((t) => t.department === team)?.department ?? "")
    .maybeSingle();
  if (!department)
    return { error: techErrorMessage(null), values: form.values };
  const { data, error } = await supabase
    .from("projects")
    .insert({
      ...project,
      code: "", // the database gives it (PRJ-0001)
      unit_id: department.unit_id,
      department_id: department.id,
    })
    .select("code")
    .single();
  if (error || !data)
    return { error: techErrorMessage(error), values: form.values };
  revalidatePath("/tech", "layout");
  redirect(`/tech/projects/${encodeURIComponent(data.code)}`);
}

export async function saveProject(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(projectSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return update("projects", id, change, form.values);
}

export async function moveProject(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(projectStepSchema, formData);
  if ("state" in form) return form.state;
  return update(
    "projects",
    form.data.id,
    { status: form.data.to },
    form.values,
  );
}

/** Sends the proposal for its internal approval, or names another approver while it waits. */
export async function askApproval(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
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
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(decisionSchema, formData);
  if ("state" in form) return form.state;
  const { id, decision, note } = form.data;
  const supabase = await createClient();
  const { error } = await techRpc(supabase, "decide_project_proposal", {
    p_project_id: id,
    p_approve: decision === "approve",
    p_note: note,
  });
  if (error) return { error: techErrorMessage(error), values: form.values };
  revalidatePath("/tech", "layout");
  return { saved: true };
}

export async function confirmDocs(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(docsSchema, formData);
  if ("state" in form) return form.state;
  const { id, docs_complete } = form.data;
  return update("projects", id, { docs_complete }, form.values);
}

export async function addMilestone(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(milestoneSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("milestones", form.data);
  return "error" in added ? { ...added, values: form.values } : { saved: true };
}

export async function moveMilestone(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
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
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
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
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newDefectSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("defects", form.data);
  if ("error" in added) return { ...added, values: form.values };
  redirect(`/tech/defects/${added.id}`);
}

export async function saveDefect(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(defectSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return update("defects", id, change, form.values);
}

export async function moveDefect(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(defectStepSchema, formData);
  if ("state" in form) return form.state;
  return update("defects", form.data.id, { status: form.data.to }, form.values);
}

export async function createRelease(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newReleaseSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("releases", form.data);
  if ("error" in added) return { ...added, values: form.values };
  redirect(`/tech/releases/${added.id}`);
}

export async function saveRelease(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(releaseSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return update("releases", id, change, form.values);
}

export async function createIncident(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newIncidentSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("incidents", form.data);
  if ("error" in added) return { ...added, values: form.values };
  redirect(`/tech/incidents/${added.id}`);
}

export async function saveIncident(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(incidentSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return update("incidents", id, change, form.values);
}

export async function createEvaluation(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newEvaluationSchema, formData);
  if ("state" in form) return form.state;
  const added = await insert("evaluations", form.data);
  if ("error" in added) return { ...added, values: form.values };
  redirect(`/tech/evaluations/${added.id}`);
}

export async function saveEvaluation(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(evaluationSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return update("evaluations", id, change, form.values);
}
