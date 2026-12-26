"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../brands/actions";
import { readsAdminConfig } from "../settings/_lib/settings";
import { isSerious, type RuleValues, stepSchema } from "./_lib/rules";

/**
 * Changes one alert rule, as the signed-in person: RLS and guard_alert_rules
 * decide who may change which column, values_check whether the values are
 * allowed (G-04). Only the columns that differ from `seen`, what the form was
 * filled from, are written, and only while they still hold what was seen.
 */
const REFUSED =
  "You may not change this. The Founder and the Business Head change every rule; the Portal Admin switches the integration rules and sets their limits.";

const valuesSchema = z.object({
  enabled: z.boolean(),
  severity: z.enum(ENUM_VALUES.severity),
  params: z.record(z.string(), z.union([z.number(), z.string()])),
  escalation: z.array(stepSchema).max(3).nullable(),
  manual_resolve: z.boolean(),
});
const inputSchema = z.object({
  code: z.string().regex(/^[a-z][a-z0-9_]{0,79}$/),
  values: valuesSchema,
  seen: valuesSchema,
  confirmed: z.boolean(),
});

export type RuleState = BrandFormState & {
  /** A serious rule is about to go off: ask once more. */
  confirm?: boolean;
};

const COLUMNS = [
  "enabled",
  "severity",
  "params",
  "escalation",
  "manual_resolve",
] as const satisfies readonly (keyof RuleValues)[];

/** The same whatever the order of the keys, which the database may change. */
function sameJson(a: unknown, b: unknown): boolean {
  const sorted = (_: string, value: unknown) =>
    value !== null && typeof value === "object" && !Array.isArray(value)
      ? Object.fromEntries(
          Object.entries(value).sort(([x], [y]) => (x < y ? -1 : 1)),
        )
      : value;
  return JSON.stringify(a, sorted) === JSON.stringify(b, sorted);
}

export async function saveRule(input: {
  code: string;
  values: RuleValues;
  seen: RuleValues;
  confirmed: boolean;
}): Promise<RuleState> {
  try {
    const me = await requireMe();
    if (!readsAdminConfig(me.role)) return { error: REFUSED };
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { error: "You are signed out. Sign in again." };
    throw error;
  }
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "These values could not be read." };
  const { code, values, seen, confirmed } = parsed.data;

  const changed = COLUMNS.filter(
    (column) => !sameJson(values[column], seen[column]),
  );
  if (changed.length === 0)
    return { error: "Nothing was changed, so nothing was saved." };
  if (
    changed.includes("enabled") &&
    !values.enabled &&
    (isSerious(seen.severity) || isSerious(values.severity)) &&
    !confirmed
  )
    return { confirm: true };

  const supabase = await createClient();
  const patch = Object.fromEntries(
    changed.map((column) => [column, values[column]]),
  );
  const seenNow = changed.map((column) => {
    const value = seen[column];
    return {
      column,
      operator: value === null ? "is" : "eq",
      value: typeof value === "object" ? JSON.stringify(value) : value,
    };
  });
  let save = supabase
    .from("alert_rules")
    .update(patch as never)
    .eq("code", code);
  for (const { column, operator, value } of seenNow)
    save = save.filter(column, operator, value);
  const { data, error } = await save.select(
    "enabled, severity, params, escalation, manual_resolve",
  );
  if (error) {
    console.warn(`[alert-rules] save ${code}: ${error.code || "no code"}`);
    if (error.code === "42501") return { error: REFUSED };
    if (error.code === "22023")
      return {
        error:
          "The database refused a value. Check the limits beside the fields.",
      };
    return { error: "The rule could not be saved. Try again in a moment." };
  }
  if (data.length === 1) {
    revalidatePath("/admin/alert-rules");
    // In the order of ruleValues(), which the page compares with.
    const { enabled, severity, params, escalation, manual_resolve } = data[0];
    return {
      saved: true,
      stored: {
        value: JSON.stringify({
          enabled,
          severity,
          params,
          escalation,
          manual_resolve,
        }),
      },
    };
  }

  // Nothing was written: the rule is another one by now, or it is not theirs to change.
  let look = supabase.from("alert_rules").select("code").eq("code", code);
  for (const { column, operator, value } of seenNow)
    look = look.filter(column, operator, value);
  const now = await look;
  if (now.error || now.data.length === 1) return { error: REFUSED };
  return {
    error: "Someone changed this rule in the meantime, so yours was not saved.",
    stale: true,
  };
}
