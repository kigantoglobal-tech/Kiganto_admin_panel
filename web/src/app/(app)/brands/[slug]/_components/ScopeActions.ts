"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../actions";

/**
 * Ends what a client from before the panel has signed, takes that last day off
 * again, or takes the whole back when it was loaded wrongly (P5 loose ends C, docs/02 F6). public.end_loaded_sow
 * decides who may, and for how long (G-04).
 */
const schema = z
  .object({
    id: z.string().refine(isUuid),
    seen: z.string().min(1),
    end_on: z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a day.")
      .or(z.literal(""))
      .default(""),
    /** There is a last day now, so an empty field takes it off. */
    has_end: z.literal("yes").optional(),
    back: z.literal("on").optional(),
  })
  .refine((v) => v.back === "on" || v.end_on !== "" || v.has_end, {
    path: ["end_on"],
    message: "Choose the last day.",
  })
  .refine((v) => v.back !== "on" || v.end_on === "", {
    path: ["end_on"],
    message: "Leave the day empty to take it back, or untick the box.",
  });

export async function endLoadedScope(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = schema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return { fields, values, error: "Check the marked fields." };
  }
  const { id, seen, end_on, back } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("end_loaded_sow", {
    p_id: id,
    p_move: back ? "back" : end_on ? "end" : "keep",
    p_last_day: end_on || null,
    p_seen: seen,
  });
  if (error || !data) {
    // Our own sentences come with these codes and no document or table name.
    const ours =
      error &&
      ["P0001", "42501"].includes(error.code) &&
      !/row-level|permission denied|_/.test(error.message);
    return {
      error: ours
        ? error.message
        : "This could not be saved. Try again in a moment.",
      ...(error?.details === "stale" ? { stale: true } : {}),
      values,
    };
  }
  revalidatePath("/brands/[slug]", "page");
  return {
    saved: true,
    stored: { end_on: end_on || null, version: String(data) },
  };
}
