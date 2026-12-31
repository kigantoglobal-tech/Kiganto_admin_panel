"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  registerErrorMessage,
  UUID,
} from "@/app/(app)/decisions/_lib/registers";
import { IST_LOCAL, istLocalToIso } from "@/app/(app)/tasks/_lib/schema";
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

/** The person and the due time of the task a handoff becomes (docs/02 F9 step 2). */
const handoffTaskSchema = z.object({
  id: z.string().regex(UUID),
  assignee_id: z.string().regex(UUID, "Choose who will do the work."),
  due: z
    .string()
    .regex(IST_LOCAL, "Add the due date and time.")
    .refine(
      (value) => istLocalToIso(value) !== null,
      "Add a real due date and time.",
    ),
  title: z
    .string()
    .trim()
    .min(1, "Add a title: the action to take.")
    .max(200, "Keep the title under 200 characters."),
  description: z
    .string()
    .trim()
    .max(2000, "Keep the outcome under 2000 characters."),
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
  return openMade(`/handoffs/${data.id}`);
}

/**
 * The task of a handoff, for the person who was chosen (public.accept_handoff):
 * it accepts the handoff in the same step when nobody has yet, and never makes
 * a second task.
 */
export async function makeHandoffTask(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = handoffTaskSchema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return {
      fields,
      values,
      ...(fields.id ? { error: "Open the page again." } : {}),
    };
  }
  const { id, assignee_id, due, title, description } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("accept_handoff", {
    p_handoff_id: id,
    p_assignee_id: assignee_id,
    p_due_at: istLocalToIso(due),
    p_title: title,
    p_description: description,
  });
  if (error) return { error: registerErrorMessage(error, "handoff"), values };
  const made = (data as unknown as { created: boolean }[] | null)?.[0];
  revalidatePath("/handoffs");
  revalidatePath(`/handoffs/${id}`);
  revalidatePath("/tasks");
  return made?.created
    ? { saved: true }
    : {
        error:
          "This handoff has a task already, so no second one was made. It is named above.",
        values,
      };
}

/** Closes a request for a new ad that nobody needs any more, for either side (public.end_ad_request). */
export async function endAdRequest(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const reason = (values.reason ?? "").trim();
  if (!UUID.test(values.id ?? ""))
    return { error: "Open the page again.", values };
  if (!reason || reason.length > 500)
    return {
      fields: {
        reason: reason ? "At most 500 characters." : "Say why, in a few words.",
      },
      values,
    };
  const supabase = await createClient();
  // Not in the generated types yet (P5-FIX); the casts go when they are made again.
  const { error } = (await supabase.rpc(
    "end_ad_request" as never,
    { p_handoff_id: values.id, p_reason: reason } as never,
  )) as { error: { code?: string; message?: string } | null };
  if (error)
    return {
      error: /this request is closed/.test(error.message ?? "")
        ? "This request is closed already. Load the page again."
        : registerErrorMessage(error, "handoff"),
      values,
    };
  revalidatePath("/handoffs");
  revalidatePath(`/handoffs/${values.id}`);
  revalidatePath("/studio");
  return { saved: true };
}

/** Accept, decline (receiving side) or close with notes (docs/02 F9 steps 2 and 3). */
export async function moveHandoff(
  previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const values = valuesOf(formData);
  // Accepted for somebody: the task comes with it. Without a person it can be made later.
  if (values.to === "accepted" && values.assignee_id)
    return makeHandoffTask(previous, formData);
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
  if (to === "done") {
    const { data: asked, error: lost } = await supabase
      .from("handoffs")
      .select("ad_creative_id")
      .eq("id", id)
      .maybeSingle();
    if (lost) return { error: registerErrorMessage(lost, "handoff"), values };
    // An ad is replaced by an ad: deliverReplacement hands it over and closes this.
    if (asked?.ad_creative_id)
      return {
        error:
          "This one asks for a new ad. Close it in Kiganto Studio with Replacement delivered, which hands the new ad over.",
        values,
      };
  }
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
