"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { z } from "zod";
import {
  NOT_SAVED_OVER,
  registerErrorMessage,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES } from "@/lib/enums";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";

/**
 * Blocker writes (docs/02 F8, spec blockers), as the signed-in person: RLS
 * (blockers_insert, blockers_update) and the database's resolved_at decide.
 */

export interface RegisterFormState {
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  saved?: boolean;
  /** Refused because the row changed after the form was filled (Filled.tsx). */
  stale?: boolean;
  /** What the person's own save left there, its new version included. */
  stored?: Record<string, unknown>;
}

const optionalId = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine(
    (value) => value === null || UUID.test(value),
    "Choose from the list.",
  );
const optionalDate = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine(
    (value) => value === null || /^\d{4}-\d{2}-\d{2}$/.test(value),
    "Pick a date.",
  );
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .transform((value) => (value === "" ? null : value));

const raiseBlockerSchema = z.object({
  task_id: z.string().trim().regex(UUID, "Choose the blocked task."),
  impact: z
    .string()
    .trim()
    .min(1, "Say what it stops.")
    .max(1000, "At most 1,000 characters."),
  needed_from_id: optionalId,
  required_by: optionalDate,
  severity: z.enum(ENUM_VALUES.severity),
});

const editBlockerSchema = z.object({
  id: z.string().regex(UUID),
  /** updated_at of the row the form was filled from. */
  seen: z.string().min(1),
  owner_id: optionalId,
  next_action: optionalText(1000),
  review_on: optionalDate,
  severity: z.enum(ENUM_VALUES.severity),
  status: z.enum(ENUM_VALUES.blocker_status),
});

function valuesOf(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  return values;
}

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const fields: Record<string, string> = {};
  for (const issue of issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return fields;
}

/** Raise a blocker on a task I can see (raised_by is me; brand and project are the task's). */
export async function raiseBlocker(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const values = valuesOf(formData);
  const parsed = raiseBlockerSchema.safeParse(values);
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error.issues), values };
  const input = parsed.data;
  const supabase = await createClient();
  const { data: task } = await supabase
    .from("tasks")
    .select("id, brand_id, project_id")
    .eq("id", input.task_id)
    .maybeSingle();
  if (!task)
    return { fields: { task_id: "Choose a task from the list." }, values };
  const { data, error } = await supabase
    .from("blockers")
    .insert({
      task_id: task.id,
      brand_id: task.brand_id,
      project_id: task.project_id,
      raised_by: me.person.id,
      impact: input.impact,
      needed_from_id: input.needed_from_id,
      required_by: input.required_by,
      severity: input.severity,
      ...onceId(values),
    })
    .select("id")
    .single();
  if (error || !data) {
    return { error: registerErrorMessage(error, "blocker"), values };
  }
  revalidatePath("/blockers");
  return openMade(`/blockers/${data.id}`);
}

/** The Team Lead's fields: owner, next action, review date, severity and status. */
export async function editBlocker(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = editBlockerSchema.safeParse(values);
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error.issues), values };
  const { id, seen, ...patch } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("blockers")
    .update(patch)
    .eq("id", id)
    .eq("updated_at", seen)
    .select("updated_at, owner_id, next_action, review_on, severity, status");
  if (error) return { error: registerErrorMessage(error, "blocker"), values };
  if (!data || data.length === 0) {
    return { error: NOT_SAVED_OVER, stale: true, values };
  }
  revalidatePath("/blockers");
  revalidatePath(`/blockers/${id}`);
  return { saved: true, stored: data[0] };
}
