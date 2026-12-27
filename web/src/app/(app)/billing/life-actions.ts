"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  CHANGED,
  type Saved,
  salesErrorMessage,
  type Values,
} from "@/app/(app)/sales/_lib/errors";
import {
  fieldErrors,
  optionalDate,
  realDate,
} from "@/app/(app)/sales/_lib/schema";
import { requireMe } from "@/lib/auth/require-me";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { type Move, MOVES } from "./_lib/life";

/**
 * Ends, pauses, resumes or reopens a contract, as the signed-in person.
 * public.move_contract runs as the caller, so the policies and guards decide
 * who may (G-04), and it writes the day and the reason.
 */

const reason = z
  .string("Give a reason.")
  .trim()
  .min(3, "Give a reason.")
  .max(500, "Keep this under 500 characters.");
const day = (message: string) => z.string(message).refine(realDate, message);
const until = z.object({ day: optionalDate, reason });
const from = z.object({ day: day("Add the day."), reason });

const PAST = "The last day has passed. Tick the box below to end it from then.";
const SCHEMAS = {
  end: z
    .object({
      day: day("Add the last day."),
      reason,
      confirmed: z.string().default(""),
    })
    .refine((v) => v.day >= istDateKey(new Date()) || v.confirmed === "yes", {
      path: ["day"],
      message: PAST,
    }),
  keep: until,
  pause: from,
  resume: from,
  reopen: until,
} satisfies Record<Move, z.ZodType>;

const DONE: Record<Move, string> = {
  end: "Saved.",
  keep: "The planned end is taken back.",
  pause: "The contract is paused.",
  resume: "The contract runs again.",
  reopen: "The contract is open again.",
};

export async function moveContract(
  slug: string,
  contractId: string,
  move: Move,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  if (!MOVES.includes(move))
    return { ok: false, error: "Open the page again." };
  const parsed = SCHEMAS[move].safeParse(values);
  if (!parsed.success) {
    const fields = fieldErrors(parsed.error.issues);
    return {
      ok: false,
      error: Object.values(fields)[0] ?? "Check the form.",
      fields,
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("move_contract", {
    p_id: contractId,
    p_move: move,
    p_day: parsed.data.day,
    p_reason: parsed.data.reason,
    p_seen: base,
  });
  const refresh = () => {
    revalidatePath(`/brands/${encodeURIComponent(slug)}`);
    revalidatePath("/billing");
  };
  if (error) {
    if (error.details === "changed") {
      refresh();
      return { ok: false, error: CHANGED };
    }
    const message = salesErrorMessage(error);
    return {
      ok: false,
      error: message.includes("this deal")
        ? "You cannot end, pause or reopen this contract."
        : message,
    };
  }
  refresh();
  return {
    ok: true,
    message: DONE[move],
    ...(typeof data === "string" ? { base: data } : {}),
  };
}
