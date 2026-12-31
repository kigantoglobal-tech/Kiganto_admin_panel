"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import type { PeopleFormState } from "@/app/(app)/people/actions";
import { requireMe } from "@/lib/auth/require-me";
import { REPEAT } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { taskErrorMessage } from "./_lib/errors";
import {
  EDIT_FIELDS,
  editFieldsOf,
  type EditFields,
  editTaskSchema,
  FROM_LIST,
  istLocalToIso,
  moveSchema,
  newTaskSchema,
  NOT_THESE,
  plainText,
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
const SENT_WITH_A_TASK =
  "title, description, department_id, assignee_id, reviewer_id, brand_id, project_id, sow_item_id, priority, effort, due_at, source, source_ref";

type SentTask = Pick<
  Database["public"]["Tables"]["tasks"]["Row"],
  | "title"
  | "description"
  | "department_id"
  | "assignee_id"
  | "reviewer_id"
  | "brand_id"
  | "project_id"
  | "sow_item_id"
  | "priority"
  | "effort"
  | "due_at"
  | "source"
  | "source_ref"
>;

/** Whether two tasks are the same in everything the New task form sends. */
function sameTask(a: SentTask, b: SentTask): boolean {
  const { title, description, due_at, ...rest } = b;
  return (
    plainText(a.title) === plainText(title) &&
    plainText(a.description) === plainText(description) &&
    Date.parse(a.due_at) === Date.parse(due_at) &&
    (Object.keys(rest) as (keyof typeof rest)[]).every(
      (name) => a[name] === rest[name],
    )
  );
}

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
  // Filed above the list: back to the list, with the new task open in it.
  const pageOf = (key: string) =>
    values[FROM_LIST]
      ? `/tasks?view=${input.assignee_id === me.person.id ? "mine" : "team"}&open=${encodeURIComponent(key)}`
      : `/tasks/${encodeURIComponent(key)}`;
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
  const task = {
    title: input.title,
    description: input.description,
    department_id: input.department_id,
    assignee_id: input.assignee_id,
    reviewer_id: input.reviewer_id,
    brand_id: input.brand_id,
    project_id: input.project_id,
    // Without a brand there is no SOW, whatever the form still held.
    sow_item_id: input.brand_id ? input.sow_item_id : null,
    priority: input.priority,
    effort: input.effort,
    due_at: istLocalToIso(input.due) ?? "",
    // guard_tasks: a person names these two sources only, and never later.
    source: input.decision_id
      ? ("decision" as const)
      : input.improvement
        ? ("improvement" as const)
        : ("manual" as const),
    source_ref: input.decision_id,
  };
  // The press before got no answer, so its task may be there. The database
  // gives a task its own id (once.ts): it is known by all that was sent.
  if (values[REPEAT]) {
    const { data: made, error: unknown } = await supabase
      .from("tasks")
      .select(`key, ${SENT_WITH_A_TASK}`)
      .eq("assigned_by", me.person.id)
      .eq("title", task.title)
      .gte("created_at", new Date(Date.now() - REPEAT_WINDOW_MS).toISOString())
      .order("created_at", { ascending: false })
      .limit(20);
    if (unknown || !made)
      return {
        error: "The task could not be saved. Try again in a moment.",
        values,
      };
    const same = made.find((other) => sameTask(other, task));
    if (same) {
      revalidatePath("/tasks");
      return openMade(pageOf(same.key));
    }
    // Only the title is the same. The person says which it is, once for each.
    const told = (values[NOT_THESE] ?? "").split(" ");
    const others = made.map(({ key }) => key);
    if (others.some((key) => !told.includes(key)))
      return {
        error: `Not saved yet. In the last hour you filed ${others.length === 1 ? "another task" : "other tasks"} with this title: ${others.join(", ")}. Look in a new tab whether ${others.length === 1 ? "it is" : "one of them is"} the task you mean here. If not, press Create task again and this one is saved too.`,
        values: { ...values, [NOT_THESE]: others.join(" ") },
      };
  }
  const { source, source_ref, ...sent } = task;
  const { data, error } = await supabase
    .from("tasks")
    .insert({
      // The database writes the key (06_triggers_work); an empty key asks for one.
      key: "",
      ...sent,
      ...(source === "manual" ? {} : { source, source_ref }),
      unit_id: department.unit_id,
      assigned_by: me.person.id,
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
  if (input.decision_id) revalidatePath(`/decisions/${input.decision_id}`);
  return openMade(pageOf(data.key));
}

const EDITED =
  "id, title, description, brand_id, project_id, assignee_id, reviewer_id, due_at, priority, effort";

/**
 * "Edit the task" (docs/02 F8). Only what the person changed is written, and
 * only while the task still holds what their form was filled with, so two
 * people who change different things both succeed. Who may is guard_tasks and
 * the policies; the history is written by work_tasks_log.
 */
export async function editTask(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const seen = readSeen(values.seen);
  if (!seen || !values.task_id)
    return { error: "Open the page again. Nothing was saved.", values };
  const typed = { ...seen };
  for (const name of EDIT_FIELDS)
    if (values[name] !== undefined) typed[name] = plainText(values[name]);
  const parsed = editTaskSchema.safeParse(typed);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error.issues);
    // A field this person's form does not have has no place for its message.
    const hidden = Object.keys(fields).find((name) => !(name in values));
    return { fields, values, ...(hidden ? { error: fields[hidden] } : {}) };
  }
  const changed = EDIT_FIELDS.filter((name) => typed[name] !== seen[name]);
  if (changed.length === 0)
    return { saved: true, message: "Nothing was changed." };

  const supabase = await createClient();
  const { data: row, error: readError } = await supabase
    .from("tasks")
    .select(`${EDITED}, status, updated_at`)
    .eq("id", values.task_id)
    .maybeSingle();
  if (readError || !row)
    return {
      error: "The task could not be saved. Try again in a moment.",
      values,
    };
  const now = editFieldsOf(row);
  // What is stored as typed needs no save, whoever did it: after a lost answer
  // it was this person's own first press.
  const left = changed.filter((name) => now[name] !== typed[name]);
  const stored = (from: EditFields) =>
    Object.fromEntries(changed.map((name) => [name, from[name]]));
  if (left.length === 0) return { saved: true, stored: stored(now) };
  if (left.some((name) => now[name] !== seen[name]))
    return {
      error:
        "Somebody else changed the same thing after you opened this. Nothing was saved over it.",
      stale: true,
      values,
    };
  if (["approved", "closed", "cancelled"].includes(row.status))
    return {
      error: "This task is done, so it is not changed any more.",
      values,
    };
  if (
    ["submitted", "under_review"].includes(row.status) &&
    left.some((name) => name === "assignee_id" || name === "due")
  )
    return {
      error:
        "The work was handed in, so the person and the due time stay until the review is decided.",
      values,
    };

  const task = parsed.data;
  const has = (name: keyof EditFields) => left.includes(name);
  const { data, error } = await supabase
    .from("tasks")
    .update({
      ...(has("title") ? { title: task.title } : {}),
      ...(has("description") ? { description: task.description } : {}),
      // The SOW line and the milestone belong to the client and the project the task had.
      ...(has("brand_id")
        ? { brand_id: task.brand_id, sow_item_id: null }
        : {}),
      ...(has("project_id")
        ? { project_id: task.project_id, milestone_id: null }
        : {}),
      ...(has("assignee_id") ? { assignee_id: task.assignee_id } : {}),
      ...(has("reviewer_id") ? { reviewer_id: task.reviewer_id } : {}),
      ...(has("due") ? { due_at: istLocalToIso(task.due) ?? "" } : {}),
      ...(has("priority") ? { priority: task.priority } : {}),
      ...(has("effort") ? { effort: task.effort } : {}),
    })
    .eq("id", values.task_id)
    .eq("updated_at", row.updated_at)
    .select(EDITED);
  if (error)
    return {
      error:
        /row-level security/.test(error.message) &&
        (has("assignee_id") ||
          has("reviewer_id") ||
          has("brand_id") ||
          has("project_id"))
          ? "This was not saved. The reviewer is the Team Lead, somebody above the assignee or the client's Account Manager. The client and the project are ones you work with."
          : taskErrorMessage(error),
      values,
    };
  if (!data?.length)
    return {
      error:
        "The task was changed at the same moment, or you can no longer change it. Save again.",
      values,
    };
  revalidatePath("/tasks", "layout");
  // Only what this save wrote: anything else that is new was somebody else's, and the form does not show it.
  // With another person the database may name another checker: that is this save's too.
  const after = editFieldsOf(data[0]);
  return {
    saved: true,
    stored: {
      ...stored(after),
      ...(has("assignee_id") ? { reviewer_id: after.reviewer_id } : {}),
    },
  };
}

/** What the form was filled with, as it sent it. */
function readSeen(text: string | undefined): EditFields | null {
  try {
    const value: unknown = JSON.parse(text ?? "");
    if (typeof value !== "object" || value === null) return null;
    const seen = value as Record<string, unknown>;
    return EDIT_FIELDS.every((name) => typeof seen[name] === "string")
      ? (Object.fromEntries(
          EDIT_FIELDS.map((name) => [name, seen[name]]),
        ) as EditFields)
      : null;
  } catch {
    return null;
  }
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
