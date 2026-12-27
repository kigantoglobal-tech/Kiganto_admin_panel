"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  registerErrorMessage,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";

/**
 * Handoff writes (docs/02 F9), as the signed-in person: RLS
 * (can_write_handoff) and guard_handoffs decide who requests, accepts,
 * declines and closes, and write accepted_by and accepted_at.
 */

const optionalId = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine(
    (value) => value === null || UUID.test(value),
    "Choose from the list.",
  );

const requestHandoffSchema = z
  .object({
    from_department_id: z.string().regex(UUID, "Choose the asking department."),
    to_department_id: z
      .string()
      .regex(UUID, "Choose the receiving department."),
    brand_id: optionalId,
    due_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the agreed date."),
  })
  .refine((v) => v.from_department_id !== v.to_department_id, {
    path: ["to_department_id"],
    message: "A handoff goes to another department.",
  });

const moveHandoffSchema = z
  .object({
    id: z.string().regex(UUID),
    to: z.enum(["accepted", "declined", "done"]),
    notes_complete: z.enum(["on", ""]).optional(),
    decline_reason: z
      .string()
      .max(1000, "At most 1,000 characters.")
      .optional()
      .transform((value) => value?.trim() || null),
  })
  .refine((v) => v.to !== "declined" || v.decline_reason !== null, {
    path: ["decline_reason"],
    message: "Say why you decline it (docs/02 F9).",
  });

function valuesOf(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  return values;
}

export async function requestHandoff(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  const me = await requireMe();
  const values = valuesOf(formData);
  const parsed = requestHandoffSchema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return { fields, values };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("handoffs")
    .insert({
      ...parsed.data,
      requested_by: me.person.id,
      status: "requested",
      ...onceId(values),
    })
    .select("id")
    .single();
  if (error || !data)
    return { error: registerErrorMessage(error, "handoff"), values };
  revalidatePath("/handoffs");
  redirect(`/handoffs/${data.id}`);
}

/** Accept, decline (receiving side) or close with notes (docs/02 F9 steps 2 and 3). */
export async function moveHandoff(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = moveHandoffSchema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return fields.decline_reason
      ? { fields, values }
      : { error: "Check the form.", values };
  }
  const { id, to, notes_complete, decline_reason } = parsed.data;
  const supabase = await createClient();
  const patch: {
    status: typeof to;
    notes_complete?: boolean;
    decline_reason?: string;
  } = { status: to };
  if (to === "done") patch.notes_complete = notes_complete === "on";
  if (to === "declined" && decline_reason)
    patch.decline_reason = decline_reason;
  const { data, error } = await supabase
    .from("handoffs")
    .update(patch)
    .eq("id", id)
    .select("id");
  if (error) return { error: registerErrorMessage(error, "handoff"), values };
  if (!data || data.length === 0) {
    return { error: "You cannot make this change to this handoff.", values };
  }
  revalidatePath("/handoffs");
  revalidatePath(`/handoffs/${id}`);
  return { saved: true };
}
