"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import { requireMe } from "@/lib/auth/require-me";
import { REPEAT } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import { taskErrorMessage } from "./_lib/errors";
import {
  istLocalToIso,
  moveSchema,
  newTaskSchema,
  sowLineSchema,
  type MoveInput,
} from "./_lib/schema";

/**
 * Task writes, as the signed-in person (G-04, G-05: the publishable key and
 * the person's session; RLS, guard_tasks and work_tasks_flow decide).
 */

export interface FormState {
  /** A message for the whole form. */
  error?: string;
  /** Messages per field, in plain words. */
  fields?: Record<string, string>;
  /** What was typed, so nothing is lost after an error. */
  values?: Record<string, string>;
}

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const name = String(issue.path[0] ?? "form");
    fields[name] ??= issue.message;
  }
  return fields;
}

/** How long a task counts as the one of a press that got no answer. */
const REPEAT_WINDOW_MS = 60 * 60 * 1000;

/** New task (docs/02 F8 "assign"): filed in my name; the database gives it its key. */
export async function createTask(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  const parsed = newTaskSchema.safeParse(values);
  if (!parsed.success) {
    return { fields: fieldErrors(parsed.error.issues), values };
  }
  const input = parsed.data;
  const supabase = await createClient();
  const { data: department, error: departmentError } = await supabase
    .from("departments")
    .select("unit_id")
    .eq("id", input.department_id)
    .maybeSingle();
  if (departmentError || !department) {
    return {
      fields: { department_id: "Choose a department from the list." },
      values,
    };
  }
  // The press before got no answer: the task of that press is the one asked for.
  // The database gives a task its own id, so it is known by its title (once.ts).
  if (values[REPEAT]) {
    const { data: made, error: unknown } = await supabase
      .from("tasks")
      .select("key, description, assignee_id, priority, effort, due_at")
      .eq("assigned_by", me.person.id)
      .eq("title", input.title)
      .gte("created_at", new Date(Date.now() - REPEAT_WINDOW_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(1);
    if (unknown) return { error: taskErrorMessage(unknown), values };
    const task = made?.[0];
    if (task) {
      revalidatePath("/tasks");
      const same =
        (task.description ?? "") === (input.description ?? "") &&
        task.assignee_id === input.assignee_id &&
        task.priority === input.priority &&
        task.effort === input.effort &&
        Date.parse(task.due_at) === Date.parse(istLocalToIso(input.due) ?? "");
      if (same) redirect(`/tasks/${encodeURIComponent(task.key)}`);
      return {
        error: `This task was already saved the first time you pressed, as ${task.key}, without what you changed since then. Open it to change it. For a second task, give this one another title.`,
        values,
      };
    }
  }
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      // The database writes the key (06_triggers_work); an empty key asks for one.
      key: "",
      title: input.title,
      description: input.description,
      department_id: input.department_id,
      unit_id: department.unit_id,
      assigned_by: me.person.id,
      assignee_id: input.assignee_id,
      reviewer_id: input.reviewer_id,
      brand_id: input.brand_id,
      // Without a brand there is no SOW, whatever the form still held.
      sow_item_id: input.brand_id ? input.sow_item_id : null,
      priority: input.priority,
      effort: input.effort,
      due_at: istLocalToIso(input.due) ?? "",
      status: "assigned",
    })
    .select("key")
    .single();
  if (error || !data) {
    return {
      error: error
        ? taskErrorMessage(error)
        : "The task could not be saved. Try again in a moment.",
      values,
    };
  }
  revalidatePath("/tasks");
  redirect(`/tasks/${encodeURIComponent(data.key)}`);
}

/** Which SOW line the task delivers (P2-T04). Saved only over the line the person saw. */
export async function linkTaskToSowLine(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = sowLineSchema.safeParse(values);
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error.issues), values };
  const { task_id, sow_item_id, seen } = parsed.data;
  const supabase = await createClient();
  const query = supabase
    .from("tasks")
    .update({ sow_item_id })
    .eq("id", task_id);
  const { data, error } = await (
    seen === null
      ? query.is("sow_item_id", null)
      : query.eq("sow_item_id", seen)
  ).select("id, sow_item_id");
  if (error) return { error: taskErrorMessage(error), values };
  if (!data?.length)
    return {
      error:
        "Nothing was changed. Someone else changed the SOW line, or you can no longer change this task. Load the new values.",
      stale: true,
      values,
    };
  revalidatePath("/tasks", "layout");
  revalidatePath("/brands/[slug]", "page");
  return { saved: true, stored: { sow_item_id: data[0].sow_item_id } };
}

export type MoveResult =
  { ok: true } | { ok: false; error: string; fields?: Record<string, string> };

/** A status move through public.task_move (with the reason, note, unblocker and score it needs). */
export async function moveTask(input: MoveInput): Promise<MoveResult> {
  await requireMe();
  const parsed = moveSchema.safeParse(input);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error.issues);
    return {
      ok: false,
      error: Object.values(fields)[0] ?? "Check the form.",
      fields,
    };
  }
  const move = parsed.data;
  const supabase = await createClient();
  if (move.to === "submitted" && move.deliverable_url) {
    const { error } = await supabase
      .from("tasks")
      .update({ deliverable_url: move.deliverable_url })
      .eq("id", move.task_id);
    if (error) return { ok: false, error: taskErrorMessage(error) };
  }
  const { error } = await supabase.rpc("task_move", {
    p_task_id: move.task_id,
    p_status: move.to,
    p_note: move.note ?? undefined,
    p_needed_from: move.needed_from ?? undefined,
    p_score: move.score ?? undefined,
  });
  if (error) return { ok: false, error: taskErrorMessage(error) };
  revalidatePath("/tasks");
  revalidatePath(`/tasks/${encodeURIComponent(move.key)}`);
  return { ok: true };
}
