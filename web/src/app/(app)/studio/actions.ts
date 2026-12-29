"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { moveHandoff } from "@/app/(app)/handoffs/actions";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { TablesInsert, TablesUpdate } from "@/types/database";
import { studioErrorMessage } from "./_lib/errors";
import {
  acceptReplacementSchema,
  briefSchema,
  categoryCode,
  categorySchema,
  checkSchema,
  deliverReplacementSchema,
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
  return openMade(`/studio/${data.id}`);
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

/** Studio accepts a request to replace an ad. Who does it is chosen on the handoff's own page. */
export async function acceptReplacement(
  previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(acceptReplacementSchema, formData);
  if ("state" in form) return { error: "Load the page again." };
  const move = new FormData();
  move.set("id", form.data.id);
  move.set("to", "accepted");
  const answer = await moveHandoff(previous, move);
  revalidatePath("/studio");
  return answer;
}

const CLOSED =
  "This request is not open to you any more. Load the page again to see where it stands.";

/**
 * The new ad is ready (docs/02 F9, F13): the finished item goes to whoever
 * asked, as a handoff that carries it, and then the request is done. In this
 * order, so a request is never closed without its item; a second press goes on
 * where the first one stopped, because an item is handed to a team only once.
 */
export async function deliverReplacement(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const form = read(deliverReplacementSchema, formData);
  if ("state" in form) return form.state;
  const { values } = form;
  const { id, studio_item_id, due_on, notes_complete } = form.data;
  const supabase = await createClient();
  const [asked, item] = await Promise.all([
    supabase
      .from("handoffs")
      .select(
        "id, status, brand_id, task_id, from_department_id, to_department_id, requested_by, accepted_by, accepted_at, ad_creative_id",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("studio_items")
      .select("brand_id")
      .eq("id", studio_item_id)
      .maybeSingle(),
  ]);
  if (asked.error || item.error)
    return {
      error: "The request could not be loaded. Try again in a moment.",
      values,
    };
  const request = asked.data;
  if (!request?.ad_creative_id || request.status !== "accepted")
    return { error: CLOSED, values };
  if (!item.data || item.data.brand_id !== request.brand_id)
    return {
      fields: { studio_item_id: "Choose an item of the same brand." },
      values,
    };
  // Asked before anything is written: the item must not go out when the request cannot be closed.
  const may = await supabase.rpc("can_write_handoff", {
    p_id: request.id,
    p_from: request.from_department_id,
    p_to: request.to_department_id,
    p_brand_id: request.brand_id as string,
    p_task_id: request.task_id as string,
    p_requested_by: request.requested_by as string,
    p_status: "done",
    p_accepted_by: request.accepted_by as string,
    p_accepted_at: request.accepted_at as string,
  });
  if (may.error || may.data !== true) return { error: CLOSED, values };

  const { error: refused } = await supabase.from("handoffs").insert({
    from_department_id: request.to_department_id,
    to_department_id: request.from_department_id,
    brand_id: request.brand_id,
    due_on,
    requested_by: me.person.id,
    status: "requested",
    studio_item_id,
  } as TablesInsert<"handoffs">);
  if (refused && !/already handed to that team/.test(refused.message ?? ""))
    return { error: studioErrorMessage(refused, "handoff"), values };

  const { data: done, error } = await supabase
    .from("handoffs")
    .update({ status: "done", notes_complete })
    .eq("id", id)
    .eq("status", "accepted")
    .select("id");
  revalidatePath("/handoffs");
  revalidatePath("/studio");
  revalidatePath(`/studio/${studio_item_id}`);
  if (error || !done?.length)
    return {
      error:
        "The item is handed over, but the request could not be closed. Press again: the item is not sent twice.",
      values,
    };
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
