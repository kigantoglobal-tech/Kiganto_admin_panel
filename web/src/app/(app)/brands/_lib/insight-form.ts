import { revalidatePath } from "next/cache";
import type { z } from "zod";
import type { BrandFormState } from "../actions";

/** What the actions of the Competitors and Budget plan tabs share (P3-T10). */

export type Values = Record<string, string>;
/** The database's own fixed messages, and what the page says instead (G-06). */
export type Words = readonly [RegExp, string][];
interface DbError {
  code?: string | null;
  message?: string | null;
}

export const STALE =
  "Nothing was changed. Someone else changed this after the form was filled in, or you can no longer change it. Copy what you typed if you need it, then load the new values.";

export function readValues(formData: FormData): Values {
  const values: Values = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  return values;
}

export function invalid(error: z.ZodError, values: Values): BrandFormState {
  const fields: Values = {};
  for (const issue of error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return { fields, values };
}

export function errorWords(error: DbError | null, words: Words): string {
  const text = error?.message ?? "";
  for (const [pattern, said] of words) if (pattern.test(text)) return said;
  if (error?.code === "42501")
    return "You cannot make this change on this brand.";
  if (["23514", "22023", "23502"].includes(error?.code ?? ""))
    return "Some details are missing or not valid. Check the form and try again.";
  return "This could not be saved. Try again in a moment.";
}

/** The pages of the brand show the change. */
export function saved(stored?: Record<string, unknown>): BrandFormState {
  revalidatePath("/brands", "layout");
  return stored ? { saved: true, stored } : { saved: true };
}

/**
 * The outcome of a write that returns its rows. None: the access rules let
 * nothing through, or (`overSeen`) the row is no longer the one shown.
 */
export function outcome(
  result: { data: unknown[] | null; error: DbError | null },
  values: Values,
  words: Words,
  overSeen: boolean,
): BrandFormState {
  if (result.error) return { error: errorWords(result.error, words), values };
  const row = result.data?.[0] as Record<string, unknown> | undefined;
  if (!row)
    return overSeen
      ? { error: STALE, stale: true, values }
      : { error: errorWords({ code: "42501" }, words), values };
  return saved(overSeen ? row : undefined);
}
