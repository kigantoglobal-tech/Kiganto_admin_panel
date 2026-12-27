"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

/**
 * The person's own get-started steps (P1-T20, docs/02 F27 row 8): tick, untick
 * or skip an optional one. requireMe() first; then the person_setup_steps
 * policy (own steps only) and guard (done_at stamped by the database, only
 * optional steps skipped, self-ticking steps left to the database) decide.
 * Only a plain message goes back (G-06).
 */

export type StepResult = { ok: true } | { ok: false; message: string };

const idSchema = z.guid();
const reasonSchema = z.string().trim().min(1).max(300);

function refused(code: string | undefined): StepResult {
  console.warn(`[get-started] update: ${code || "no code"}`);
  return {
    ok: false,
    message:
      code === "42501"
        ? "This step cannot be changed by hand."
        : "The step could not be saved. Try again in a moment.",
  };
}

export async function setStepDone(
  stepId: unknown,
  done: unknown,
): Promise<StepResult> {
  const me = await requireMe();
  const id = idSchema.safeParse(stepId);
  if (!id.success || typeof done !== "boolean")
    return { ok: false, message: "That step was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("person_setup_steps")
    .update({ done_at: done ? new Date().toISOString() : null })
    .eq("id", id.data)
    .eq("person_id", me.person.id)
    .select("id");
  if (error) return refused(error.code);
  if (!data || data.length !== 1)
    return { ok: false, message: "That step was not found." };
  revalidatePath("/");
  return { ok: true };
}

export async function skipStep(
  stepId: unknown,
  reason: unknown,
): Promise<StepResult> {
  const me = await requireMe();
  const id = idSchema.safeParse(stepId);
  const why = reasonSchema.safeParse(reason);
  if (!id.success) return { ok: false, message: "That step was not found." };
  if (!why.success)
    return {
      ok: false,
      message: "Say in a few words why you skip it (300 characters at most).",
    };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("person_setup_steps")
    .update({ skipped_reason: why.data })
    .eq("id", id.data)
    .eq("person_id", me.person.id)
    .select("id");
  if (error) return refused(error.code);
  if (!data || data.length !== 1)
    return { ok: false, message: "That step was not found." };
  revalidatePath("/");
  return { ok: true };
}
