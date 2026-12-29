"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { ruleOf } from "./_lib/recurrence";
import {
  fieldErrors,
  itemsToStore,
  namesClient,
  startOf,
  type Stored,
  type TemplateInput,
  templateSchema,
  type TemplateValues,
  versionOf,
} from "./_lib/template-schema";

/**
 * Writes of recurring work, as the signed-in person: the task_templates
 * policies decide who (G-04). Nothing here makes a task; the nightly job does.
 */

const COLUMNS =
  "id, name, department_id, service_id, recurrence, items, brand_id, instructions, due_time, starts_on, gives_to, person_id, for_role";
const LIST = "/tasks?tab=templates";
const REFUSED =
  "You cannot set up recurring work for this department. Its Team Lead or the Business Head does.";
const FAILED = "This could not be saved. Try again in a moment.";
const STALE =
  "Nothing was changed. Someone else changed this after the form was filled in, or you can no longer change it. What you typed is still here.";

type DbError = { code?: string; details?: string; message?: string } | null;
const words = (error: DbError) =>
  error?.code === "42501"
    ? REFUSED
    : ["23502", "23503", "23514", "22023"].includes(error?.code ?? "")
      ? "Some details are missing or not valid. Check the form and try again."
      : FAILED;

/** The fields guard_task_templates speaks about; its words are plain ones. */
const GUARDED: Record<string, string> = {
  brand_id: "brand",
  due_time: "time",
  gives_to: "gives",
  person_id: "person",
  for_role: "role",
};

function refusal(error: DbError): BrandFormState {
  const field = error?.code === "22023" && GUARDED[error.details ?? ""];
  return field && error?.message
    ? {
        fields: { [field]: `${error.message}.` },
        error: "Nothing was saved. Check the marked fields.",
      }
    : { error: words(error) };
}

/** The rule to store; "kept" leaves the stored one, whatever it says. */
function rule(value: TemplateValues, stored: string | null): string | null {
  switch (value.when) {
    case "day":
      return ruleOf({ every: "day" });
    case "week":
      return ruleOf({ every: "week", days: value.days });
    case "month":
      return ruleOf({ every: "month", dates: [Number(value.date)] });
    case "kept":
      return stored;
  }
}

export async function saveTemplate(
  input: TemplateInput,
): Promise<BrandFormState> {
  await requireMe();
  const parsed = templateSchema.safeParse(input);
  if (!parsed.success)
    return {
      fields: fieldErrors(parsed.error),
      error: "Nothing was saved. Check the marked fields.",
    };
  const value = parsed.data;
  const row = {
    name: value.name,
    department_id: value.department,
    service_id: value.service,
    gives_to: value.gives,
    // What another choice left in the form is not stored.
    person_id: value.gives === "person" ? value.person : null,
    for_role: value.gives === "role" ? value.role : null,
    brand_id: namesClient(value.gives) ? value.brand : null,
    instructions: value.instructions,
    due_time: value.time,
    starts_on: value.start,
  };
  const supabase = await createClient();
  if (value.id === null) {
    const { data, error } = await supabase
      .from("task_templates")
      .insert({
        ...row,
        recurrence: rule(value, null),
        items: itemsToStore(value.tasks, null),
        active: true,
      })
      .select("id");
    if (error || !data?.[0]) return refusal(error);
    revalidatePath("/tasks");
    // Away from the empty form, so the same one is not sent twice.
    return openMade(`${LIST}&added=${data[0].id}`);
  }

  // Compared field by field with what the form was filled from; the row's own
  // updated_at only tells whether it moved between the reading and the writing.
  let last: string | null = null;
  for (let turn = 0; turn < 4; turn += 1) {
    const found = await supabase
      .from("task_templates")
      .select(`${COLUMNS}, updated_at`)
      .eq("id", value.id)
      .maybeSingle();
    if (found.error) return { error: words(found.error) };
    const now = found.data as unknown as
      (Stored & { updated_at: string }) | null;
    if (!now || versionOf(now) !== value.seen)
      return { error: STALE, stale: true };
    // The same row as a moment ago, and still not written: a policy says no.
    if (now.updated_at === last) return { error: REFUSED };
    last = now.updated_at;
    const { data, error } = await supabase
      .from("task_templates")
      .update({
        ...row,
        recurrence: rule(value, now.recurrence),
        items: itemsToStore(value.tasks, now.items),
      })
      .eq("id", value.id)
      .eq("updated_at", now.updated_at)
      .select(COLUMNS);
    if (error) return refusal(error);
    const stored = (data as unknown as Stored[] | null)?.[0];
    if (stored) {
      revalidatePath("/tasks");
      return { saved: true, stored: { ...startOf(stored) } };
    }
  }
  return { error: FAILED };
}

/** Off: the job makes nothing more from it. On again: from the next night. */
export async function switchTemplate(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const id = formData.get("id");
  const on = formData.get("on") === "yes";
  if (typeof id !== "string" || !isUuid(id)) return { error: FAILED };
  const supabase = await createClient();
  const query = supabase
    .from("task_templates")
    .update({ active: on })
    .eq("id", id);
  // Empty counts as on, as the job reads it.
  const { data, error } = await (
    on ? query.eq("active", false) : query.or("active.is.null,active.eq.true")
  ).select("id");
  if (error) return { error: words(error) };
  revalidatePath("/tasks");
  return data?.length
    ? { saved: true }
    : {
        error: `Nothing was changed. It may be switched ${on ? "on" : "off"} already, or you can no longer change it.`,
      };
}
