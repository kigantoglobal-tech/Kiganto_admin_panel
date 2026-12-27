"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { STALE } from "@/app/(app)/people/_lib/schema";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { PeopleFormState } from "../actions";
import {
  addHolidaySchema,
  CHANGED,
  changeHolidaySchema,
  holidayErrorMessage,
  removeHolidaySchema,
} from "./_lib/model";

/**
 * The holiday list, as the signed-in person: the policies let HR write it, and
 * the database keeps a holiday that has passed as it is.
 */

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
):
  | { data: z.output<S>; values: Record<string, string> }
  | { state: PeopleFormState } {
  const values: Record<string, string> = {};
  for (const name of ["id", "seen", "day", "name"]) {
    const value = formData.get(name);
    if (typeof value === "string") values[name] = value;
  }
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data, values };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  const error = fields.id ?? fields.seen;
  return { state: { fields, values, ...(error ? { error } : {}) } };
}

function refresh() {
  revalidatePath("/people/holidays");
  revalidatePath("/updates");
}

export async function addHoliday(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const form = read(addHolidaySchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.from("holidays").insert(form.data);
  if (error) return { error: holidayErrorMessage(error), values: form.values };
  refresh();
  return { saved: true, message: `Added ${form.data.name}.` };
}

export async function changeHoliday(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const form = read(changeHolidaySchema, formData);
  if ("state" in form) return form.state;
  const { id, seen, day, name } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("holidays")
    .update({ day, name })
    .eq("id", id)
    .eq("updated_at", seen)
    .select("day, name, updated_at");
  if (error) return { error: holidayErrorMessage(error), values: form.values };
  if (!data?.length) return { error: STALE, values: form.values, stale: true };
  refresh();
  return { saved: true, message: `Saved ${name}.`, stored: data[0] };
}

/** Takes it off the list. Nothing is deleted (G-02): the audit log keeps it. */
export async function removeHoliday(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const form = read(removeHolidaySchema, formData);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("remove_holiday", {
    p_id: form.data.id,
    p_seen: form.data.seen,
  });
  if (error)
    return CHANGED.test(error.message)
      ? { error: STALE, stale: true }
      : { error: holidayErrorMessage(error) };
  refresh();
  return { saved: true };
}
