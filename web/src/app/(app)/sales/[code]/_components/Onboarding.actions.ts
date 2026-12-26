"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { type DbError, type Saved, salesErrorMessage } from "../../_lib/errors";
import { ACCESS_CODES, PLATFORM_CODES } from "./Onboarding.platforms";

/**
 * Onboarding writes, as the signed-in person (G-04). The database holds every
 * rule: who writes, which items are ticked, what they wait for, who and when.
 * Each save applies only to the version the person was shown.
 */

const id = z.string().refine(isUuid, "Choose from the list.");
const seen = z.string().min(1);
const reason = z
  .string()
  .trim()
  .max(500, "At most 500 characters.")
  .optional()
  .transform((value) => value || null);

const itemSchema = z
  .object({
    id,
    seen,
    status: z.enum(["pending", "done", "not_applicable"], "Choose a status."),
    na_reason: reason,
    owner_id: z
      .string()
      .refine((value) => value === "" || isUuid(value), "Choose from the list.")
      .transform((value) => value || null),
    due_on: z
      .string()
      .regex(/^(\d{4}-\d{2}-\d{2})?$/, "Pick a date.")
      .transform((value) => value || null),
  })
  .refine((row) => row.status !== "not_applicable" || row.na_reason, {
    path: ["na_reason"],
    message: "Say why this item is not applicable.",
  });

const accessSchema = z
  .object({
    id,
    seen,
    status: z.enum(ACCESS_CODES, "Choose a status."),
    not_needed_reason: reason,
  })
  .refine((row) => row.status !== "not_needed" || row.not_needed_reason, {
    path: ["not_needed_reason"],
    message: "Say why this platform is not needed.",
  });

const STALE =
  "Nothing was changed. Someone else changed this after the form was filled in, or you can no longer change it. Copy what you typed if you need it, then load the new values.";

const read = (data: FormData) =>
  Object.fromEntries(
    [...data].filter((pair): pair is [string, string] => {
      return typeof pair[1] === "string" && !pair[0].startsWith("$");
    }),
  );

function invalid(
  error: z.ZodError,
  values: Record<string, string>,
): BrandFormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return { fields, values };
}

/** The checklist shows on the deal, and what it reads on the brand. */
function refreshPages() {
  revalidatePath("/sales", "layout");
  revalidatePath("/brands", "layout");
}

function outcome(
  result: { data: unknown[] | null; error: DbError | null },
  values: Record<string, string>,
): BrandFormState {
  if (result.error) return { error: salesErrorMessage(result.error), values };
  if (!result.data?.length) return { error: STALE, stale: true, values };
  refreshPages();
  return { saved: true, stored: result.data[0] as Record<string, unknown> };
}

/** Status, owner, due day and reason of one checklist item. */
export async function saveChecklistItem(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = itemSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: itemId, seen: version, ...row } = parsed.data;
  const db = await createClient();
  return outcome(
    await db
      .from("onboarding_items")
      .update({
        ...row,
        na_reason: row.status === "not_applicable" ? row.na_reason : null,
      })
      .eq("id", itemId)
      .eq("updated_at", version)
      .select("updated_at, status, na_reason, owner_id, due_on"),
    values,
  );
}

/** Marks one item as done, as the page showed it. */
export async function tickChecklistItem(
  itemId: string,
  version: string,
): Promise<Saved> {
  await requireMe();
  if (!isUuid(itemId)) return { ok: false, error: STALE };
  const db = await createClient();
  const { data, error } = await db
    .from("onboarding_items")
    .update({ status: "done" })
    .eq("id", itemId)
    .eq("updated_at", version)
    .select("id");
  if (error) return { ok: false, error: salesErrorMessage(error) };
  refreshPages();
  return data?.length
    ? { ok: true, message: "Marked as done." }
    : {
        ok: false,
        error:
          "Nothing was changed. Someone else changed this item meanwhile, or you can no longer change it. The page shows it as it is now.",
      };
}

/** Where the access to one platform stands. Who and when are the database's. */
export async function savePlatformAccess(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = accessSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: rowId, seen: version, ...row } = parsed.data;
  const db = await createClient();
  return outcome(
    await db
      .from("platform_access")
      .update({
        ...row,
        not_needed_reason:
          row.status === "not_needed" ? row.not_needed_reason : null,
      })
      .eq("id", rowId)
      .eq("updated_at", version)
      .select("updated_at, status, not_needed_reason"),
    values,
  );
}

/** One more platform to ask access for. */
export async function addPlatform(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = z
    .object({
      brand_id: id,
      platform: z.enum(PLATFORM_CODES, "Choose a platform."),
    })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const db = await createClient();
  const { error } = await db.from("platform_access").insert(parsed.data);
  if (error)
    return {
      error:
        error.code === "23505"
          ? "This platform is already on the list. Reload the page to see it."
          : salesErrorMessage(error),
      values,
    };
  refreshPages();
  return { saved: true };
}

/** Links the deal to a brand that exists, or takes the link off, before its onboarding. */
export async function linkDealBrand(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const parsed = z
    .object({ deal_id: id, brand_id: id.or(z.literal("")), seen: z.string() })
    .safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const brand = parsed.data.brand_id || null;
  const db = await createClient();
  const { error } = await db.rpc("link_deal_brand", {
    p_opportunity_id: parsed.data.deal_id,
    p_brand_id: brand,
    p_seen: parsed.data.seen || null,
  });
  if (error)
    return {
      error: salesErrorMessage(error),
      stale: error.details === "stale_brand",
      values,
    };
  refreshPages();
  return { saved: true, stored: { brand_id: brand } };
}
