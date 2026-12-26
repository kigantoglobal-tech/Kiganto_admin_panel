"use server";

import { revalidatePath } from "next/cache";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { canStillBeAccepted, milestoneStatus } from "./_lib/milestones";

/**
 * Accept a milestone, as the signed-in person: RLS and the trigger
 * work_milestones_accept decide who may, and write accepted_at and
 * accepted_by. The KPIs on milestones count from that time. The form sends the
 * status the person saw: a milestone that has moved since (sent back, for
 * example) is not accepted from an old page.
 */
export async function acceptMilestone(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const id = formData.get("id");
  if (typeof id !== "string" || !UUID.test(id))
    return { error: "This milestone could not be found." };
  const seen = milestoneStatus(formData.get("status"));
  if (!seen || !canStillBeAccepted(seen))
    return { error: "This milestone can no longer be accepted." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("milestones")
    .update({ status: "accepted" })
    .eq("id", id)
    .eq("status", seen)
    .select("id")
    .maybeSingle();
  if (error)
    return {
      error:
        error.code === "42501"
          ? "The Team Lead or the Account Manager accepts a milestone, never the project's owner."
          : "The milestone could not be accepted. Try again in a moment.",
    };
  revalidatePath("/projects/[code]", "page");
  if (!data)
    return {
      error:
        "Nothing was changed: the milestone has moved since you opened this page. Look at its status now, then decide.",
    };
  return { saved: true };
}
