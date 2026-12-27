"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import { registerErrorMessage } from "./_lib/registers";
import { decideSchema, raiseDecisionSchema } from "./_lib/schema";

/**
 * Decision writes (docs/02 F22), as the signed-in person: RLS
 * (can_raise_decision) and P1-T04b's guards decide (open only below the
 * Founder and the Business Head; the decider a Founder or Business Head;
 * decided_at the database's; status and decision theirs).
 */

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

export async function raiseDecision(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const values = valuesOf(formData);
  const parsed = raiseDecisionSchema.safeParse(values);
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error.issues), values };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("decisions")
    .insert({
      ...parsed.data,
      owner_id: me.person.id,
      status: "open",
      ...onceId(values),
    })
    .select("id")
    .single();
  if (error || !data)
    return { error: registerErrorMessage(error, "decision"), values };
  revalidatePath("/decisions");
  redirect(`/decisions/${data.id}`);
}

/** The Founder or the Business Head decides, defers or cancels (docs/02 F22). */
export async function decideDecision(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = decideSchema.safeParse(values);
  if (!parsed.success)
    return { fields: fieldErrors(parsed.error.issues), values };
  const { id, status, decision } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("decisions")
    .update({ status, decision })
    .eq("id", id)
    .select("id");
  if (error) return { error: registerErrorMessage(error, "decision"), values };
  if (!data || data.length === 0) {
    return { error: "You cannot make this change to this decision.", values };
  }
  revalidatePath("/decisions");
  revalidatePath(`/decisions/${id}`);
  return { saved: true };
}
