"use server";

import { revalidatePath } from "next/cache";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  profileEditSchema,
  type ProfileRow,
  roleProfilesAccess,
  updateFor,
} from "./_lib/profile";

/**
 * Saves one role profile (Admin, Role profiles), as the signed-in person.
 * requireMe() first; then the role_profiles policy, guard_columns and
 * role_profiles_30_check_values decide (G-04). Only a plain message goes
 * back, never a database message (G-06). People already set up keep their
 * steps and checklist: the edit applies to the next joiner and the next role
 * change (setup.apply_role reads the profile when it runs).
 */

const PATH = "/admin/role-profiles";

export type SaveResult =
  | { ok: true; stored: Partial<ProfileRow> }
  | { ok: false; message: string; stale?: true };

/**
 * `seen` is the row the form was filled from. public.save_role_profile writes
 * only the parts this person saves, and none of them when somebody else
 * changed one meanwhile: HR and the Portal Admin do not get in each other's
 * way, and nobody's steps are undone from an old page.
 */
export async function saveRoleProfile(
  input: unknown,
  seen: ProfileRow,
): Promise<SaveResult> {
  let me;
  try {
    me = await requireMe();
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { ok: false, message: "You are signed out. Sign in again." };
    throw error;
  }
  const access = roleProfilesAccess(me.role);
  const parsed = profileEditSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Some values are not valid. Check the form and try again.",
    };
  const update = updateFor(access, parsed.data);
  if (update === null)
    return { ok: false, message: "Your role cannot change role profiles." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    "save_role_profile" as never,
    { p_role: parsed.data.role, p_seen: seen, p_new: update } as never,
  );
  if (error) {
    console.warn(`[role-profiles] save: ${error.code || "no code"}`);
    if (error.code === "42501")
      return {
        ok: false,
        message: "Your role cannot change this part of the profile.",
      };
    if (error.code === "22023" || error.code === "23514")
      return {
        ok: false,
        message:
          "The database refused a value. Check the steps, the checklist and the KPIs.",
      };
    return {
      ok: false,
      message: "The profile could not be saved. Try again in a moment.",
    };
  }
  if (!data)
    return {
      ok: false,
      stale: true,
      message:
        "Somebody else changed this profile after you opened it. Nothing was saved over it.",
    };
  revalidatePath(PATH);
  return { ok: true, stored: data as unknown as Partial<ProfileRow> };
}
