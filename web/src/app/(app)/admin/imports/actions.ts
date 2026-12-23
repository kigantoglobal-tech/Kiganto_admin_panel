"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { type Problem, problemSchema } from "./_lib/contract";

/**
 * Server Functions of /admin/imports. Each checks the session first
 * (requireMe), then acts as the signed-in person: RLS and the
 * imports_bookkeeping trigger decide (P1-T18 contract). Only a status goes
 * back to the page, never a database message (G-06).
 */

const IMPORTS_PATH = "/admin/imports";
const idSchema = z.guid();

export type CancelResult =
  { ok: true } | { ok: false; reason: "not_cancellable" | "error" };

/**
 * Cancel, as the contract says: straight to PostgREST, as the user. Allowed
 * for the uploader from validating, ready or failed; anything else is
 * refused by the database (42501), or matches no row the person can see.
 */
export async function cancelImport(id: unknown): Promise<CancelResult> {
  try {
    await requireMe();
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { ok: false, reason: "error" };
    throw error;
  }
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false, reason: "not_cancellable" };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("imports")
    .update({ status: "cancelled" })
    .eq("id", parsed.data)
    .select("id");
  if (error) {
    console.warn(`[imports] cancel: ${error.code || "no code"}`);
    return {
      ok: false,
      reason: error.code === "42501" ? "not_cancellable" : "error",
    };
  }
  revalidatePath(IMPORTS_PATH);
  return data.length === 1
    ? { ok: true }
    : { ok: false, reason: "not_cancellable" };
}

export type ProblemsResult = { ok: true; problems: Problem[] } | { ok: false };

/** One import's problems, as stored by the function (read as the person). */
export async function loadProblems(id: unknown): Promise<ProblemsResult> {
  try {
    await requireMe();
  } catch (error) {
    if (error instanceof MeUnavailableError) return { ok: false };
    throw error;
  }
  const parsed = idSchema.safeParse(id);
  if (!parsed.success) return { ok: false };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("imports")
    .select("errors")
    .eq("id", parsed.data)
    .maybeSingle();
  if (error || data === null) return { ok: false };
  const problems = z.array(problemSchema).safeParse(data.errors ?? []);
  return problems.success
    ? { ok: true, problems: problems.data }
    : { ok: false };
}
