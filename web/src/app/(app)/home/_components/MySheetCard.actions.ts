"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

/**
 * "Create my Google Sheet" (P1-T22, docs/02 F28): public.make_work_sheet()
 * for the signed-in person. The database decides that the sheet is theirs to
 * make (setup_by joiner, not made yet) and asks sheets-make for it (G-04).
 */
export async function createMySheet(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  await requireMe();
  const supabase = await createClient();
  const { error } = await supabase.rpc("make_work_sheet", {});
  if (error) {
    console.warn(`[my-sheet] make: ${error.code || "no code"}`);
    return {
      ok: false,
      message:
        error.code === "42501" || error.code === "22023"
          ? "Your sheet is made by HR. Ask HR if it is not ready."
          : "Your sheet could not be asked for. Try again in a moment.",
    };
  }
  revalidatePath("/");
  return { ok: true };
}
