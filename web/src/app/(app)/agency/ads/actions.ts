"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { z } from "zod";
import {
  errorWords,
  invalid,
  readValues,
  STALE,
  type Values,
  type Words,
} from "@/app/(app)/brands/_lib/insight-form";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import { isIsoDay, istToday } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { ENUM_VALUES } from "@/lib/enums";
import { parseRupees } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  DETAILS,
  LIMITS,
  PLAN,
  readNumber,
  STUDIO_LINK,
  versionOf,
  asksForAds,
} from "./_lib/model";

/**
 * Writes of the Ads pages (P3-T04, docs/02 F12), as the signed-in person. The
 * database checks every rule again (G-04). Nothing here reaches an ad
 * platform: the panel never changes a campaign, a budget or a cap there
 * (Q-25).
 */

const ADS_WORDS: Words = [
  [
    /ad_accounts_platform_external_id/,
    "This account number is already entered, on this brand or another one. If it is archived, bring it back instead.",
  ],
  [/ad_accounts_external_id_digits/, "Enter the number, only the digits."],
  [
    /has been read, so its number stays/,
    "This account has been read already, so its platform and number stay. Enter the other account as a new one.",
  ],
  [
    /in rupees, and this account is not/,
    "Caps, budgets and targets are in rupees, and this account is in another currency.",
  ],
  [
    /so its time zone is the platform/,
    "This account has been read, so its time zone is the one set at the platform.",
  ],
  [
    /changes the time zone/,
    "Only a Team Lead or the Digital Marketing Head changes the time zone.",
  ],
  [/This is not a time zone/, "Choose a time zone from the list."],
  [
    /This is archived/,
    "This account is archived. Reload the page and bring it back before you change it.",
  ],
  [
    /sets the caps, budget, targets/,
    "Only a Team Lead or the Digital Marketing Head sets the caps, budget, targets, objective and owner.",
  ],
  [/marks a priority campaign/, "Only a Team Lead marks a priority campaign."],
  [
    /Only the person who recorded this/,
    "Only the person who recorded this can change it. You can add the result.",
  ],
  [/cannot be in the future/, "Pick today or a day before it."],
];

/** The pages that show the change: the Ads pages and the brand's Ads tab. */
function done(stored?: Record<string, unknown>): BrandFormState {
  revalidatePath("/agency/ads", "layout");
  revalidatePath("/brands", "layout");
  return stored ? { saved: true, stored } : { saved: true };
}

const refused = (values: Values): BrandFormState => ({
  error: errorWords({ code: "42501" }, ADS_WORDS),
  values,
});

const rupees = z
  .string()
  .optional()
  .transform((typed, context) => {
    if (!typed?.trim()) return null;
    const paise = parseRupees(typed);
    if (paise !== null && paise > 0 && paise <= 10_000_000_000_000)
      return paise;
    context.addIssue({
      code: "custom",
      message: "Enter an amount in rupees above 0, or leave it empty.",
    });
    return z.NEVER;
  });
const required = (missing: string) =>
  z.string().trim().min(1, missing).max(2000, "At most 2000 characters.");
const optional = z
  .string()
  .trim()
  .max(2000, "At most 2000 characters.")
  .optional()
  .transform((value) => value || null);

const number = {
  brand_id: z.string().refine(isUuid, "Choose a brand."),
  platform: z.enum(ENUM_VALUES.ad_platform, "Choose the platform."),
  external_id: z.string(),
  time_zone: z.string().min(1, "Choose a time zone."),
};
/** What a number looks like depends on the platform, so it is read after the rest. */
function withNumber<T extends { platform: string; external_id: string }>(
  row: T,
  context: z.RefinementCtx,
): T {
  const read = readNumber(row.platform, row.external_id);
  if ("value" in read) return { ...row, external_id: read.value };
  context.addIssue({
    code: "custom",
    path: ["external_id"],
    message: read.error,
  });
  return z.NEVER;
}
const limits = {
  objective: z
    .union([z.literal(""), z.enum(ENUM_VALUES.ad_objective)])
    .optional()
    .transform((value) => value || null),
  owner_id: z
    .string()
    .optional()
    .transform((value) => (value && isUuid(value) ? value : null)),
  daily_cap: rupees,
  monthly_budget: rupees,
  roas_floor: z
    .string()
    .optional()
    .transform((typed, context) => {
      const value = typed?.trim();
      if (!value) return null;
      if (/^\d{1,3}(\.\d{1,2})?$/.test(value) && Number(value) > 0)
        return Number(value);
      context.addIssue({
        code: "custom",
        message: "Enter a number such as 2.5, or leave it empty.",
      });
      return z.NEVER;
    }),
  cpl_target: rupees,
  cpa_target: rupees,
};
const newSchema = z
  .object({
    ...number,
    ...limits,
    currency: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, "Enter the currency's three letters, such as INR."),
  })
  .transform(withNumber);

/** Enters an account. It starts as access requested: the platform says when it is connected. */
export async function addAccount(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = newSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const row = Object.fromEntries(
    Object.entries(parsed.data).filter(([, value]) => value !== null),
  );
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_accounts")
    .insert(row)
    .select("id");
  if (error) return { error: errorWords(error, ADS_WORDS), values };
  if (!data?.[0]) return refused(values);
  done();
  return openMade(`/agency/ads/${data[0].id}`);
}

/**
 * Saves over the values the form was filled from ("seen", versionOf). Each of
 * them is compared in the UPDATE itself, so a save over somebody else's
 * change of the same fields changes nothing, and says so.
 */
async function saveOver(
  table: "ad_accounts" | "ad_campaigns" | "ad_creatives",
  columns: readonly string[],
  patch: Record<string, unknown>,
  values: Values,
): Promise<BrandFormState> {
  let seen: unknown = null;
  try {
    seen = JSON.parse(values.seen ?? "");
  } catch {
    // Not our form: refused below.
  }
  if (
    !isUuid(values.id) ||
    !Array.isArray(seen) ||
    seen.length !== columns.length
  )
    return { error: errorWords(null, ADS_WORDS), values };
  const supabase = await createClient();
  let query = supabase.from(table).update(patch).eq("id", values.id);
  for (const [i, column] of columns.entries()) {
    const was = seen[i] as string | number | boolean | null;
    query = was === null ? query.is(column, null) : query.eq(column, was);
  }
  const { data, error } = await query.select(columns.join(", "));
  if (error) return { error: errorWords(error, ADS_WORDS), values };
  const row = data?.[0] as unknown as Record<string, unknown> | undefined;
  if (!row) return { error: STALE, stale: true, values };
  return done({ ...row, version: versionOf(row, columns) });
}

export async function saveDetails(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = z.object(number).transform(withNumber).safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return saveOver("ad_accounts", DETAILS, parsed.data, values);
}

export async function saveLimits(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = z.object(limits).safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  return saveOver("ad_accounts", LIMITS, parsed.data, values);
}

/** Archives an account, or brings it back. */
export async function setAccountArchived(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  if (!isUuid(values.id)) return refused(values);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_ad_account_archived", {
    p_ad_account_id: values.id,
    p_archived: values.archived === "yes",
  });
  return error ? { error: errorWords(error, ADS_WORDS), values } : done();
}

/** The launch day we plan, and whether it is a priority campaign: our own notes, not the platform's. */
export async function saveCampaign(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const day = (values.planned_launch_on ?? "").trim();
  if (day && !isIsoDay(day))
    return { fields: { planned_launch_on: "Pick a date." }, values };
  return saveOver(
    "ad_campaigns",
    PLAN,
    {
      planned_launch_on: day || null,
      // Only a Team Lead's form has the tick box.
      ...(values.sets_priority ? { priority: values.priority === "on" } : {}),
    },
    values,
  );
}

/** Which Studio item an ad was made from: the one thing people write on a synced ad. */
export async function saveStudioLink(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const item = values.studio_item_id ?? "";
  if (item && !isUuid(item))
    return {
      fields: { studio_item_id: "Choose an item from the list." },
      values,
    };
  return saveOver(
    "ad_creatives",
    STUDIO_LINK,
    { studio_item_id: item || null },
    values,
  );
}

const ASK_WORDS: Words = [
  [
    /handoffs_ad_creative_id/,
    "Studio has already been asked to replace this ad, and has not finished yet.",
  ],
];

/**
 * A handoff to Studio that names the tired ad (docs/02 F9). Who may file it,
 * and that the ad is of this brand, the database decides.
 */
export async function askStudio(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const me = await requireMe();
  const values = readValues(formData);
  if (!isIsoDay(values.due_on) || values.due_on < istToday())
    return { fields: { due_on: "Pick today or a later day." }, values };
  if (!isUuid(values.ad_creative_id) || !isUuid(values.brand_id))
    return refused(values);
  const supabase = await createClient();
  const { data: found, error: lost } = await supabase
    .from("departments")
    .select("id, code")
    .in("code", ["studio", "performance_ads"]);
  if (lost) return { error: errorWords(lost, ASK_WORDS), values };
  const place = (code: string) =>
    (found as { id: string; code: string }[]).find((d) => d.code === code)?.id;
  const from = asksForAds(me.role)
    ? place("performance_ads")
    : me.department?.id;
  if (!from || !place("studio")) return refused(values);
  // As the handoff form has it: a handoff goes to another department.
  if (from === place("studio"))
    return {
      error:
        "You work in Kiganto Studio yourself, so there is nobody to hand this to. Add the new ad on the production board.",
      values,
    };
  const { data, error } = await supabase
    .from("handoffs")
    .insert({
      from_department_id: from,
      to_department_id: place("studio"),
      brand_id: values.brand_id,
      ad_creative_id: values.ad_creative_id,
      due_on: values.due_on,
      requested_by: me.person.id,
      status: "requested",
    })
    .select("id");
  if (error) return { error: errorWords(error, ASK_WORDS), values };
  if (!data?.length) return refused(values);
  revalidatePath("/handoffs");
  return done();
}

const change = {
  campaign_id: z
    .string()
    .optional()
    .transform((value) => (value && isUuid(value) ? value : null)),
  change: required("Say what was changed."),
  reason: required("Say why."),
  expected_effect: optional,
};

export async function addChange(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const me = await requireMe();
  const values = readValues(formData);
  const parsed = z.object(change).safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (!isUuid(values.ad_account_id)) return refused(values);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_change_log")
    .insert({
      ...parsed.data,
      ad_account_id: values.ad_account_id,
      changed_by: me.person.id,
    })
    .select("id");
  if (error) return { error: errorWords(error, ADS_WORDS), values };
  return data?.length ? done() : refused(values);
}

/** The result, days later. Whoever recorded the change can also correct what they wrote. */
export async function saveChange(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const result = { result: optional };
  const parsed = values.mine
    ? z.object({ ...change, ...result }).safeParse(values)
    : z.object(result).safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  if (!isUuid(values.id)) return refused(values);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_change_log")
    .update(parsed.data)
    .eq("id", values.id)
    .eq("updated_at", values.seen ?? "")
    .select("campaign_id, change, reason, expected_effect, result, updated_at");
  if (error) return { error: errorWords(error, ADS_WORDS), values };
  return data?.[0] ? done(data[0]) : { error: STALE, stale: true, values };
}

/** "" is not looked at, which is not the same as broken (G-10). */
const looked = z
  .enum(["works", "broken", ""])
  .optional()
  .transform((value) => (value ? value === "works" : null));

export async function addCheck(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  const me = await requireMe();
  const values = readValues(formData);
  const parsed = z
    .object({
      checked_on: z.string().refine(isIsoDay, "Pick a date."),
      pixel_ok: looked,
      capi_ok: looked,
      events_ok: looked,
      notes: optional,
    })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { pixel_ok, capi_ok, events_ok } = parsed.data;
  if (pixel_ok === null && capi_ok === null && events_ok === null)
    return {
      fields: { pixel_ok: "Say what you found for at least one of the three." },
      values,
    };
  if (!isUuid(values.ad_account_id)) return refused(values);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tracking_checks")
    .insert({
      ...parsed.data,
      ad_account_id: values.ad_account_id,
      checked_by: me.person.id,
    })
    .select("id");
  if (error) return { error: errorWords(error, ADS_WORDS), values };
  return data?.length ? done() : refused(values);
}
