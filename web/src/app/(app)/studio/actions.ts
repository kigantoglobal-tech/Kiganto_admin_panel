"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { TablesInsert, TablesUpdate } from "@/types/database";
import { studioErrorMessage } from "./_lib/errors";
import {
  briefSchema,
  categoryCode,
  categorySchema,
  checkSchema,
  filesSchema,
  handoverSchema,
  newCategorySchema,
  newItemSchema,
  planSchema,
  reviewSchema,
  stageSchema,
} from "./_lib/schema";

/**
 * Studio writes (docs/02 F13), as the signed-in person: the studio policies
 * and guards decide who writes what and which stage comes next.
 */

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
):
  | { data: z.output<S>; values: Record<string, string> }
  | { state: RegisterFormState } {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data, values };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return { state: { fields, values, error: "Check the marked fields." } };
}

/** The fields of a patch that differ from what the form was filled with. */
function changed<T extends object>(
  patch: T,
  seen: Record<string, unknown>,
): Partial<T> {
  return Object.fromEntries(
    Object.entries(patch).filter(([name, v]) => v !== (seen[name] ?? null)),
  ) as Partial<T>;
}

async function updateItem(
  id: string,
  patch: TablesUpdate<"studio_items">,
  values: Record<string, string>,
): Promise<RegisterFormState> {
  if (Object.keys(patch).length === 0) return { saved: true };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_items")
    .update(patch)
    .eq("id", id)
    .select("id");
  if (error) return { error: studioErrorMessage(error, "item"), values };
  if (!data || data.length === 0)
    return { error: "You cannot make this change to this item.", values };
  revalidatePath("/studio");
  revalidatePath(`/studio/${id}`);
  return { saved: true };
}

export async function createItem(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newItemSchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_items")
    .insert(form.data)
    .select("id")
    .single();
  if (error || !data)
    return { error: studioErrorMessage(error, "item"), values: form.values };
  revalidatePath("/studio");
  redirect(`/studio/${data.id}`);
}

/** The Team Lead's columns: type, category, owner, SOW line, shoot and due date. */
export async function savePlan(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(planSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...patch } = form.data;
  return updateItem(id, changed(patch, seen), form.values);
}

export async function saveBrief(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(briefSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, confirm, brief_ready, ...patch } = form.data;
  return updateItem(
    id,
    changed(confirm ? { ...patch, brief_ready } : patch, seen),
    form.values,
  );
}

export async function moveItem(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(stageSchema, formData);
  if ("state" in form) return { error: "Choose a stage." };
  return updateItem(form.data.id, { stage: form.data.to }, form.values);
}

export async function saveFiles(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(filesSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, asset_url } = form.data;
  return updateItem(id, changed({ asset_url }, seen), form.values);
}

/**
 * The Team Lead's checks: rework, and on a delivered item its day and its
 * files. A files check goes with the link the person saw; the database refuses
 * it when the item has another one by now.
 */
export async function saveChecks(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(checkSchema, formData);
  if ("state" in form) return form.state;
  const {
    id,
    seen,
    delivered,
    delivered_on,
    checks_files,
    handover_ok,
    rework,
    rework_reason,
  } = form.data;
  const patch = changed(
    {
      rework,
      rework_reason: rework ? rework_reason : null,
      ...(delivered ? { delivered_on } : {}),
      ...(delivered && checks_files ? { handover_ok } : {}),
    },
    seen,
  );
  // handover_files_url is newer than the generated types (20261225180000).
  const files = patch.handover_ok
    ? { handover_files_url: seen.asset_url ?? null }
    : {};
  return updateItem(
    id,
    { ...patch, ...files } as TablesUpdate<"studio_items">,
    form.values,
  );
}

/**
 * The internal review, or at client review the client's answer: the database
 * says which. An approval goes with the files link the person saw; the database
 * refuses it when the item has another one by now.
 */
export async function recordReview(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const form = read(reviewSchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, ...review } = form.data;
  const supabase = await createClient();
  const { error } = await supabase.from("reviews").insert({
    ...review,
    record_type: "studio_item",
    record_id: id,
    reviewer_id: me.person.id,
    // files_url is newer than the generated types (20261225180000).
    files_url: review.decision === "approved" ? (seen.asset_url ?? null) : null,
  } as TablesInsert<"reviews">);
  if (error)
    return { error: studioErrorMessage(error, "review"), values: form.values };
  revalidatePath("/studio");
  revalidatePath(`/studio/${id}`);
  return { saved: true };
}

/** Hands a delivered item to the next team: a handoff from Studio that carries it (docs/02 F9, F13). */
export async function handOver(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const form = read(handoverSchema, formData);
  if ("state" in form) return form.state;
  const { id, to_department_id, due_on } = form.data;
  const supabase = await createClient();
  const [item, studio] = await Promise.all([
    supabase.from("studio_items").select("brand_id").eq("id", id).maybeSingle(),
    supabase
      .from("departments")
      .select("id")
      .eq("code", "studio")
      .maybeSingle(),
  ]);
  if (!item.data || !studio.data)
    return {
      error: "The item could not be loaded. Try again in a moment.",
      values: form.values,
    };
  if (studio.data.id === to_department_id)
    return {
      fields: { to_department_id: "A handoff goes to another department." },
      values: form.values,
    };
  // studio_item_id is newer than the generated types (20261225180000).
  const row = {
    from_department_id: studio.data.id,
    to_department_id,
    brand_id: item.data.brand_id,
    due_on,
    requested_by: me.person.id,
    status: "requested",
    studio_item_id: id,
  } as TablesInsert<"handoffs">;
  const { error } = await supabase.from("handoffs").insert(row);
  if (error)
    return { error: studioErrorMessage(error, "handoff"), values: form.values };
  revalidatePath("/handoffs");
  revalidatePath(`/studio/${id}`);
  return { saved: true };
}

export async function addCategory(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(newCategorySchema, formData);
  if ("state" in form) return form.state;
  const code = categoryCode(form.data.name);
  if (!code)
    return {
      fields: { name: "Use letters or numbers in the name." },
      values: form.values,
    };
  const supabase = await createClient();
  const { error } = await supabase
    .from("studio_categories")
    .insert({ code, name: form.data.name });
  if (error)
    return {
      error: studioErrorMessage(error, "category"),
      values: form.values,
    };
  revalidatePath("/studio", "layout");
  return { saved: true };
}

/** Renames a category or switches it off; nothing is deleted (G-02). */
export async function saveCategory(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(categorySchema, formData);
  if ("state" in form) return form.state;
  const { id, name, active } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_categories")
    // active is newer than the generated types (20261225180000).
    .update({ name, active } as TablesUpdate<"studio_categories">)
    .eq("id", id)
    .select("id");
  if (error)
    return {
      error: studioErrorMessage(error, "category"),
      values: form.values,
    };
  if (!data || data.length === 0)
    return {
      error: "Only the Studio Team Lead changes the categories.",
      values: form.values,
    };
  revalidatePath("/studio", "layout");
  return { saved: true };
}
