"use server";

import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { parseRupees } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../actions";
import {
  errorWords,
  invalid,
  outcome,
  readValues,
  saved,
} from "../../_lib/insight-form";
import {
  BUDGET_WORDS,
  MAX_CHANNELS,
  MAX_TOTAL_PAISE,
  parseShare,
  shareText,
  WHOLE,
} from "./BudgetModel";

/**
 * Writes of the Budget plan tab (P3-T10, docs/02 F23), as the signed-in
 * person. The database checks every rule again, works out the amounts and
 * makes a changed plan a draft; only approve_budget_plan() approves (G-04).
 */

const planSchema = z.object({
  month: z
    .string()
    .regex(/^20\d{2}-(0[1-9]|1[0-2])$/, "Pick a month.")
    .transform((v) => `${v}-01`),
  total: z.string().transform((text, context) => {
    const paise = parseRupees(text);
    if (paise !== null && paise > 0 && paise <= MAX_TOTAL_PAISE) return paise;
    context.addIssue({
      code: "custom",
      message: "Enter the budget in rupees, for example 1,00,000.",
    });
    return z.NEVER;
  }),
});

/** The rows of the form: `row` names each, so its errors go back to it. */
function readSplits(formData: FormData) {
  const all = (name: string) => formData.getAll(name).map(String);
  const [keys, channels, shares, reasons] = [
    all("row"),
    all("channel"),
    all("share"),
    all("reason"),
  ];
  const fields: Record<string, string> = {};
  const seen = new Set<string>();
  let sum = 0;
  const splits = keys.map((key, i) => {
    const channel = (channels[i] ?? "").trim();
    const reason = (reasons[i] ?? "").trim();
    const share = parseShare(shares[i] ?? "");
    if (!channel) fields[`channel-${key}`] = "Name the channel.";
    else if (channel.length > 100)
      fields[`channel-${key}`] = "At most 100 characters.";
    else if (seen.has(channel.toLowerCase()))
      fields[`channel-${key}`] = "This channel is in the plan already.";
    seen.add(channel.toLowerCase());
    if (share === null)
      fields[`share-${key}`] =
        "Enter a share above 0 and up to 100, with at most two decimals.";
    if (!reason) fields[`reason-${key}`] = "Say why.";
    else if (reason.length > 1000)
      fields[`reason-${key}`] = "At most 1000 characters.";
    sum += share ?? 0;
    return { channel, share_pct: Number(shareText(share ?? 0)), reason };
  });
  if (splits.length === 0) fields.shares = "Add at least one channel.";
  else if (splits.length > MAX_CHANNELS)
    fields.shares = `Keep the plan to ${MAX_CHANNELS} channels.`;
  else if (Object.keys(fields).length === 0 && sum !== WHOLE)
    fields.shares = `The shares add up to ${shareText(sum)}%. Make them 100%.`;
  return { splits, fields };
}

/** Adds a plan, or changes one when `id` is given, while it is still the one shown. */
export async function saveBudgetPlan(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = planSchema.safeParse(values);
  const { splits, fields } = readSplits(formData);
  if (!parsed.success || Object.keys(fields).length > 0)
    return {
      fields: {
        ...(parsed.success ? {} : invalid(parsed.error, values).fields),
        ...fields,
      },
      values,
    };
  const plan = { ...parsed.data, splits };
  const supabase = await createClient();
  if (isUuid(values.id))
    return outcome(
      await supabase
        .from("budget_plans")
        .update(plan)
        .eq("id", values.id)
        .eq("updated_at", values.seen ?? "")
        .select("updated_at, month, total, splits"),
      values,
      BUDGET_WORDS,
      true,
    );
  if (!isUuid(values.brand_id))
    return { error: errorWords(null, BUDGET_WORDS), values };
  return outcome(
    await supabase
      .from("budget_plans")
      .insert({ ...plan, brand_id: values.brand_id })
      .select("id"),
    values,
    BUDGET_WORDS,
    false,
  );
}

/** Approves the version of a plan that was shown (public.approve_budget_plan). */
export async function approveBudgetPlan(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  if (!isUuid(values.id) || !values.seen)
    return { error: errorWords(null, BUDGET_WORDS), values };
  const supabase = await createClient();
  const { error } = await supabase.rpc("approve_budget_plan", {
    p_plan_id: values.id,
    p_seen: values.seen,
  });
  if (error?.message?.includes("changed after this page was opened")) {
    saved(); // brings the changed plan onto the page, to be read again
    return {
      error:
        "Nothing was approved. The plan was changed after this page was opened. Read it again before you approve it.",
      stale: true,
      values,
    };
  }
  return error ? { error: errorWords(error, BUDGET_WORDS), values } : saved();
}
