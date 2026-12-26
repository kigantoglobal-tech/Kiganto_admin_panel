"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../actions";
import {
  correctionValues,
  deliverablesErrorMessage,
} from "./DeliverablesModel";

/**
 * The Team Lead's correction of a month's count (P2-T04, docs/02 F6), as the
 * signed-in person: the policy and guards of monthly_deliverables decide.
 * The count itself is the database's and is never sent.
 */

const text = z
  .string()
  .trim()
  .max(1000, "At most 1,000 characters.")
  .transform((value) => value || null);

const schema = z
  .object({
    id: z.string().refine(isUuid),
    correction_qty: z
      .string()
      .trim()
      .transform((value) => value.replace(/^[−–]/, "-"))
      .refine(
        (value) => /^([+-]?\d{1,5}(\.\d{1,2})?)?$/.test(value),
        "Enter a number, for example 2 or -1.",
      )
      // 0 and empty are the same: no correction.
      .transform((value) => Number(value) || null),
    correction_note: text,
    note: text,
    seen: z.string().transform((value, context) => {
      try {
        return z
          .tuple([
            z.number().nullable(),
            z.string().nullable(),
            z.string().nullable(),
          ])
          .parse(JSON.parse(value));
      } catch {
        context.addIssue({ code: "custom", message: "Reload the page." });
        return z.NEVER;
      }
    }),
  })
  .refine((v) => v.correction_qty === null || v.correction_note !== null, {
    path: ["correction_note"],
    message: "Say why the count is corrected.",
  })
  .refine((v) => v.correction_note === null || v.correction_qty !== null, {
    path: ["correction_qty"],
    message: "Enter the number to add or take away, or empty the reason.",
  });

export async function correctDeliverable(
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
  const { id, seen, ...fields } = parsed.data;
  const supabase = await createClient();
  // Only over the values the person saw. The count changes meanwhile, so the
  // row's updated_at would refuse a save for no reason.
  let query = supabase.from("monthly_deliverables").update(fields).eq("id", id);
  (["correction_qty", "correction_note", "note"] as const).forEach(
    (column, i) => {
      const was = seen[i];
      query = was === null ? query.is(column, null) : query.eq(column, was);
    },
  );
  const { data, error } = await query.select(
    "id, correction_qty, correction_note, note",
  );
  if (error) return { error: deliverablesErrorMessage(error), values };
  if (!data?.length)
    return {
      error:
        "Nothing was changed. Someone else changed this after the form was filled in, or you can no longer change it. Copy what you typed if you need it, then load the new values.",
      stale: true,
      values,
    };
  revalidatePath("/brands/[slug]", "page");
  return { saved: true, stored: { ...correctionValues(data[0]) } };
}
