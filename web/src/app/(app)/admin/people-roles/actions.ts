"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { stop } from "@/app/(app)/handover/_lib/model";
import type { PeopleFormState } from "@/app/(app)/people/actions";
import { revokeGrant } from "@/components/access/actions";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { leadSchema, leadWas } from "./_lib/leads";
import {
  exitSchema,
  exitWas,
  placeSchema,
  placeWas,
  remitSchema,
} from "./_lib/model";

/**
 * Role, place, manager, last working day and units to oversee, as the
 * signed-in person. The functions of 20261226090000_32_people_changes decide
 * who may do what (docs/04 §7) and answer in plain sentences.
 */

interface DbError {
  code?: string;
  message: string;
  details?: string | null;
}

/** Raised by our own functions with a sentence for the reader. */
const OURS = ["42501", "22023", "P0001"];
const TECHNICAL = /row-level|permission denied|violates|_|docs\//;

function refused(
  error: DbError | null,
  values: Record<string, string>,
): PeopleFormState {
  if (
    error?.code &&
    OURS.includes(error.code) &&
    !TECHNICAL.test(error.message)
  )
    return {
      error: stop(error.message),
      values,
      ...(error.details === "stale" ? { stale: true } : {}),
    };
  return { error: "It could not be saved. Try again in a moment.", values };
}

function typed(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  return values;
}

function read<S extends z.ZodType, W extends z.ZodType>(
  schema: S,
  was: W,
  values: Record<string, string>,
): { data: z.output<S>; was: z.output<W> } | { state: PeopleFormState } {
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return {
      state: {
        fields,
        values,
        ...(fields.id ? { error: "Open the page again." } : {}),
      },
    };
  }
  let seen: unknown = null;
  try {
    seen = JSON.parse(values.was ?? "");
  } catch {
    // Handled below.
  }
  const before = was.safeParse(seen);
  if (!before.success)
    return { state: { error: "Open the page again.", values } };
  return { data: parsed.data, was: before.data };
}

/** What people can open follows their role and place, so every page may have changed. */
function refresh() {
  revalidatePath("/", "layout");
}

export async function savePlace(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(placeSchema, placeWas, values);
  if ("state" in form) return form.state;
  const { id, role, place, manager_id } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("change_person_place", {
    p_person_id: id,
    p_role: role,
    p_unit_id: place.unit,
    p_department_id: place.department,
    p_manager_id: manager_id,
    p_was: form.was,
  });
  if (error || !data) return refused(error, values);
  refresh();
  const { changed, hr_waits, ...stored } = data as {
    changed: boolean;
    hr_waits?: boolean;
  };
  return {
    saved: true,
    message: hr_waits
      ? "Saved. Their role stays until the Founder approves that they become HR."
      : changed
        ? "Saved. They are told."
        : "Nothing to change.",
    stored,
  };
}

/** The last working day, "has left", or both taken back. */
export async function saveExit(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(exitSchema, exitWas, values);
  if ("state" in form) return form.state;
  const { id, exit_on, left, confirmed, back } = form.data;
  if (!back && !left && !exit_on)
    return { fields: { exit_on: "Choose the last working day" }, values };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_person_exit", {
    p_person_id: id,
    p_exit_on: back ? null : exit_on,
    p_left: !back && left === "on",
    p_confirmed: confirmed === "on",
    p_was: form.was,
  });
  if (error || !data) return refused(error, values);
  refresh();
  const { changed, ...stored } = data as {
    changed: boolean;
    employment_status: string;
  };
  return {
    saved: true,
    message: !changed
      ? "Nothing to change."
      : back
        ? "Taken back. They can sign in."
        : stored.employment_status === "exited"
          ? "Saved. Their access has ended."
          : "Saved. Their access ends after that day.",
    stored,
  };
}

export async function giveRemit(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const parsed = remitSchema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return { fields, values };
  }
  const [type, scope] = parsed.data.scope.split(":");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("grant_remit", {
    p_person_id: parsed.data.id,
    p_scope_type: type,
    p_scope_id: scope,
    p_reason: parsed.data.reason,
  });
  if (error || !data) return refused(error, values);
  refresh();
  return { saved: true, message: "Given. They are told." };
}

/** Who leads a department or heads a unit; empty for nobody. */
export async function saveLead(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(leadSchema, leadWas, values);
  if ("state" in form) return form.state;
  const { scope, id, person_id } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_lead", {
    p_scope: scope,
    p_id: id,
    p_person: person_id,
    p_was: form.was.person_id,
  });
  if (error || !data) return refused(error, values);
  refresh();
  return {
    saved: true,
    message: !(data as { changed: boolean }).changed
      ? "Nothing to change."
      : person_id
        ? "Saved. They are told."
        : "Saved. Nobody holds it now.",
    stored: { person_id },
  };
}

/** Ends one access grant now (P1-T17's own function and rules). */
export async function endGrant(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const answer = await revokeGrant({ grantId: formData.get("id") });
  if (!answer.ok) return { error: answer.message };
  refresh();
  return { saved: true, message: "Ended." };
}
