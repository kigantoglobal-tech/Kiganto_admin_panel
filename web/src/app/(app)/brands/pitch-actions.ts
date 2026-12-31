"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { ENUM_VALUES } from "@/lib/enums";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "./actions";
import { pitchErrorMessage } from "./_lib/list-model";

/**
 * The pitch log (docs/02 F3), as the signed-in person: the policies and the
 * guard of service_pitches decide who logs and who changes one (docs/04 §3
 * note 24). Nothing is deleted: a pitch logged by mistake is cancelled.
 */

export type PitchAnswer = { ok: true } | { ok: false; error: string };

const id = z.string().refine(isUuid);
const UNREADABLE = "This could not be read. Reload the page and try again.";

/** One press in the matrix: today, the team's work in general. A second one meets the rule "one waits at a time". */
export async function pitchNow(input: {
  brandId: string;
  departmentId: string;
}): Promise<PitchAnswer> {
  const me = await requireMe();
  const parsed = z.object({ brandId: id, departmentId: id }).safeParse(input);
  if (!parsed.success) return { ok: false, error: UNREADABLE };
  const supabase = await createClient();
  const { error } = await supabase.from("service_pitches").insert({
    brand_id: parsed.data.brandId,
    department_id: parsed.data.departmentId,
    pitched_by: me.person.id,
  });
  if (error) return { ok: false, error: pitchErrorMessage(error) };
  revalidatePath("/brands");
  return { ok: true };
}

const outcome = z.enum(ENUM_VALUES.pitch_outcome);

/** What came of it, or a correction of that. `seen` is the outcome that was on the screen. */
export async function setPitchOutcome(input: {
  id: string;
  seen: string;
  outcome: string;
}): Promise<PitchAnswer> {
  await requireMe();
  const parsed = z.object({ id, seen: outcome, outcome }).safeParse(input);
  if (!parsed.success) return { ok: false, error: UNREADABLE };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("service_pitches")
    .update({ outcome: parsed.data.outcome })
    .eq("id", parsed.data.id)
    .eq("outcome", parsed.data.seen)
    .select("id");
  if (error) return { ok: false, error: pitchErrorMessage(error) };
  if (data.length === 0)
    return {
      ok: false,
      error:
        "Someone changed this pitch in the meantime, or it is not yours to change. Reload the page.",
    };
  revalidatePath("/brands");
  return { ok: true };
}

const pitchSchema = z.object({
  brand_id: z.string().refine(isUuid, "Choose a brand."),
  /** "<department>" for the team's work in general, "<department>:<service>" for one service. */
  what: z.string().refine((value) => {
    const [department, service, ...rest] = value.split(":");
    return (
      isUuid(department) &&
      (service === undefined || isUuid(service)) &&
      rest.length === 0
    );
  }, "Choose what you pitched."),
  pitched_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  note: z
    .string()
    .trim()
    .max(2000, "At most 2000 characters.")
    .optional()
    .transform((value) => value || null),
});

/** The form: one service, another day, a note. */
export async function logPitch(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const me = await requireMe();
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = pitchSchema.safeParse(values);
  if (!parsed.success)
    return {
      fields: Object.fromEntries(
        parsed.error.issues.map((issue) => [
          String(issue.path[0]),
          issue.message,
        ]),
      ),
      values,
    };
  const { what, ...row } = parsed.data;
  const [department_id, service_id = null] = what.split(":");
  const supabase = await createClient();
  const { error } = await supabase.from("service_pitches").insert({
    ...row,
    department_id,
    service_id,
    pitched_by: me.person.id,
    ...onceId(values),
  });
  if (error) return { error: pitchErrorMessage(error), values };
  revalidatePath("/brands");
  return { saved: true };
}
