"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type HandOverResult,
  handOverSchema,
  type KindResult,
  stop,
} from "./_lib/model";

/**
 * Checks or carries out a hand-over (public.hand_over), as the signed-in
 * person: each record goes through its own policies and guards, each kind
 * moves as a whole or not at all (docs/02 F24). A check runs the same moves
 * and undoes them, so its answer cannot differ from the real one's rules.
 */
export async function handOver(input: unknown): Promise<HandOverResult> {
  await requireMe();
  const parsed = handOverSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      error:
        parsed.error.issues[0]?.code === "too_big"
          ? "Hand over at most 100 things at a time."
          : "Open the page again.",
    };
  const { person, moves, check, before, last } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hand_over", {
    p_person_id: person,
    p_moves: moves,
    p_check: check,
    p_before: before,
  });
  // The last part and one that failed show the lists as they are now.
  if (!check && (last || error)) revalidatePath("/", "layout");
  if (error?.code === "57014")
    return { ok: false, slow: true, error: "It took too long." };
  if (error || !data)
    return {
      ok: false,
      // 42501 and 22023 carry the database's own plain sentence.
      error:
        error && ["42501", "22023"].includes(error.code)
          ? stop(error.message)
          : "The hand-over could not be checked or done. Nothing was moved. Try again in a moment.",
    };
  return { ok: true, kinds: (data as { kinds: KindResult[] }).kinds };
}
