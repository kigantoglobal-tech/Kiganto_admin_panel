"use server";

import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../actions";
import { safeHref } from "../../_lib/brand";
import {
  errorWords,
  invalid,
  outcome,
  readValues,
  saved,
  STALE,
} from "../../_lib/insight-form";
import {
  COMPETITOR_WORDS,
  countsVersion,
  googleAdvertiserId,
  metaPageId,
  RECOMMENDATION_SOURCE,
  RECOMMENDATION_STATUS,
  type RecommendationSource,
  type RecommendationStatus,
} from "./CompetitorsModel";

/**
 * Writes of the Competitors tab (P3-T10, docs/02 F23), as the signed-in
 * person: the policies and functions decide. A competitor is archived, never
 * deleted (G-02).
 */

const id = z.string().refine(isUuid, "Choose from the list.");
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters.`)
    .optional()
    .transform((value) => value || null);

const competitorSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "Enter the competitor's name.")
    .max(200, "At most 200 characters."),
  website: optional(500).refine(
    (v) => v === null || safeHref(v) !== null,
    "Use a full address, for example https://example.com.",
  ),
  meta_page_id: optional(2000)
    .transform((v) => v && metaPageId(v))
    .refine(
      (v) => v === null || /^\d{5,20}$/.test(v),
      "Enter the page id: a number of 5 to 20 digits.",
    ),
  google_advertiser_id: optional(2000)
    .transform((v) => v && googleAdvertiserId(v))
    .refine(
      (v) => v === null || /^AR\d{10,30}$/.test(v),
      "Enter the advertiser id: AR and at least 10 digits.",
    ),
  notes: optional(2000),
});

/** Adds a competitor, or changes one when `id` is given, while it is still the one shown. */
export async function saveCompetitor(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = competitorSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  if (isUuid(values.id))
    return outcome(
      await supabase
        .from("competitors")
        .update(parsed.data)
        .eq("id", values.id)
        .eq("updated_at", values.seen ?? "")
        .select(
          "updated_at, name, website, meta_page_id, google_advertiser_id, notes",
        ),
      values,
      COMPETITOR_WORDS,
      true,
    );
  if (!isUuid(values.brand_id))
    return { error: errorWords(null, COMPETITOR_WORDS), values };
  return outcome(
    await supabase
      .from("competitors")
      .insert({ ...parsed.data, brand_id: values.brand_id })
      .select("id"),
    values,
    COMPETITOR_WORDS,
    false,
  );
}

/** Archives a competitor, or brings it back (public.set_competitor_archived). */
export async function setCompetitorArchived(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = z
    .object({ id, archived: z.enum(["true", "false"]) })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { error } = await supabase.rpc("set_competitor_archived", {
    p_competitor_id: parsed.data.id,
    p_archived: parsed.data.archived === "true",
  });
  return error
    ? { error: errorWords(error, COMPETITOR_WORDS), values }
    : saved();
}

/** Empty is "not counted" and stays null; 0 is a count (G-10). */
const count = z
  .string()
  .trim()
  .refine(
    (v) => v === "" || (/^\d{1,7}$/.test(v) && Number(v) <= 1_000_000),
    "Enter a whole number, or leave it empty.",
  )
  .transform((v) => (v === "" ? null : Number(v)));

const countsSchema = z.object({
  id,
  /** The Monday on the page: numbers of another week are not filed under this one. */
  week: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** The version of this week's counts that was shown; empty: nothing was filled in. */
  seen: z.string().transform((v) => v || null),
  active_ads_meta: count,
  active_ads_google: count,
  posts_per_week: z
    .string()
    .trim()
    .refine(
      (v) =>
        v === "" || (/^\d{1,5}(\.\d{1,2})?$/.test(v) && Number(v) <= 10_000),
      "Enter a number, or leave it empty.",
    )
    .transform((v) => (v === "" ? null : Number(v))),
  differentiators: optional(2000),
});

/** The names ticked under "format:" or "channel:"; none is null, "not noted". */
function ticked(values: Record<string, string>, prefix: string) {
  const names = Object.keys(values)
    .filter((name) => name.startsWith(prefix))
    .map((name) => name.slice(prefix.length));
  return names.length > 0 ? names : null;
}

const NEW_WEEK =
  "Nothing was saved. A new week has started since this form was opened. Copy what you typed if you still need it, then load the new values.";

/** This week's counts of one competitor (public.save_competitor_snapshot). */
export async function saveCounts(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = countsSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: competitorId, week, seen, ...counts } = parsed.data;
  const row = {
    ...counts,
    main_formats: ticked(values, "format:"),
    channels: ticked(values, "channel:"),
  };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_competitor_snapshot", {
    p_competitor_id: competitorId,
    p_active_ads_meta: row.active_ads_meta,
    p_active_ads_google: row.active_ads_google,
    p_main_formats: row.main_formats,
    p_channels: row.channels,
    p_posts_per_week: row.posts_per_week,
    p_differentiators: row.differentiators,
    p_week: week,
    p_seen: seen,
  });
  if (error?.message?.includes("A new week has started"))
    return { error: NEW_WEEK, stale: true, values };
  if (error?.message?.includes("changed after this page was opened"))
    return { error: STALE, stale: true, values };
  if (error) return { error: errorWords(error, COMPETITOR_WORDS), values };
  return saved({
    ...row,
    updated_at: data,
    version: countsVersion(week, data as string),
  });
}

const recommendationSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, "Say what the brand should change.")
    .max(2000, "At most 2000 characters."),
  source: z
    .union(
      [
        z.literal(""),
        z.enum(Object.keys(RECOMMENDATION_SOURCE) as [RecommendationSource]),
      ],
      "Choose from the list.",
    )
    .transform((v) => v || null),
  status: z
    .enum(
      Object.keys(RECOMMENDATION_STATUS) as [RecommendationStatus],
      "Choose from the list.",
    )
    .default("open"),
});

/** Adds a recommendation, or changes one (its status too) when `id` is given. */
export async function saveRecommendation(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = readValues(formData);
  const parsed = recommendationSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  if (isUuid(values.id))
    return outcome(
      await supabase
        .from("recommendations")
        .update(parsed.data)
        .eq("id", values.id)
        .eq("updated_at", values.seen ?? "")
        .select("updated_at, text, source, status"),
      values,
      COMPETITOR_WORDS,
      true,
    );
  if (!isUuid(values.brand_id))
    return { error: errorWords(null, COMPETITOR_WORDS), values };
  return outcome(
    await supabase
      .from("recommendations")
      .insert({ ...parsed.data, brand_id: values.brand_id })
      .select("id"),
    values,
    COMPETITOR_WORDS,
    false,
  );
}
