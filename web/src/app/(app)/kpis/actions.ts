"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { parseRupees, toRupeesString } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../brands/actions";
import { kpiRpc } from "./_components/scorecard-data";
import { isStale, kpiErrorMessage } from "./_lib/errors";
import {
  parseWeight,
  readScopeKey,
  weightText,
  weightTotal,
} from "./_lib/model";

/**
 * KPI targets, weights and what counts (docs/02 F19 step 2), as the signed-in
 * person. The database decides who may (docs/04 §3), keeps finished periods as
 * they were and refuses an old form over newer data.
 */

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const CODE = /^[A-Z]{2,5}-\d{2}$/;

function read(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value.trim();
  return values;
}

/** A target as typed: rupees for money, stored in paise (G-08); else a plain number. */
function parseTarget(text: string, unit: string): number | null {
  if (unit === "inr") {
    const paise = parseRupees(text);
    return paise !== null && paise >= 0 ? paise : null;
  }
  // A comma only where it groups thousands ("1,25,000"), or "4,5" would be saved as 45.
  return /^(\d{1,9}|\d{1,3}(,\d{3}){1,2}|\d{1,2}(,\d{2}){0,3},\d{3})(\.\d{1,4})?$/.test(
    text,
  )
    ? Number(text.replace(/,/g, ""))
    : null;
}

export async function saveTarget(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  const role = values.scope === "role";
  const scope = role ? null : readScopeKey(values.scope ?? null);
  if (!CODE.test(values.code ?? "") || (!role && !scope))
    return { error: kpiErrorMessage({}), values };
  const supabase = await createClient();
  // The unit comes from the catalogue, not from the form: it decides rupees or not.
  const { data: kpi } = await supabase
    .from("kpi_definitions")
    .select("unit")
    .eq("code", values.code)
    .maybeSingle();
  if (!kpi) return { error: kpiErrorMessage({}), values };
  const wrong =
    kpi.unit === "inr"
      ? "Use an amount in rupees, for example 1,25,000."
      : "Use a number, for example 90 or 4.5.";
  const fields: Record<string, string> = {};
  const target = parseTarget(values.target ?? "", kpi.unit);
  const baseline = values.baseline
    ? parseTarget(values.baseline, kpi.unit)
    : null;
  if (target === null) fields.target = wrong;
  if (values.baseline && baseline === null) fields.baseline = wrong;
  if (!DAY.test(values.from ?? "")) fields.from = "Pick a day.";
  if (Object.keys(fields).length > 0) return { fields, values };
  const { data, error } = await kpiRpc<string>(supabase, "set_kpi_target", {
    p_kpi_code: values.code,
    p_scope_type: role ? "role" : scope!.type,
    p_scope_id: role ? null : scope!.id,
    p_from: values.from,
    p_target: target,
    p_baseline: baseline,
    p_seen: values.seen || null,
  });
  revalidatePath("/kpis", "layout");
  if (error)
    return { error: kpiErrorMessage(error), stale: isStale(error), values };
  const typed = (value: number | null) =>
    value === null
      ? ""
      : kpi.unit === "inr"
        ? toRupeesString(value)
        : String(value);
  return {
    saved: true,
    stored: {
      version: data ?? "",
      target: typed(target),
      baseline: typed(baseline),
      from: values.from,
    },
  };
}

/** All weights of a role's KPIs, or of a department's scorecard, in one save: they add up to 100 or are all empty. */
export async function saveWeights(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  let seen: Record<string, number | null>;
  try {
    seen = JSON.parse(values.seen ?? "") as Record<string, number | null>;
  } catch {
    return { error: kpiErrorMessage({}), values };
  }
  const codes = Object.keys(seen).filter((code) => CODE.test(code));
  const fields: Record<string, string> = {};
  const weights: Record<string, number | null> = {};
  for (const code of codes) {
    const text = values[code] ?? "";
    weights[code] = text ? parseWeight(text) : null;
    if (text && weights[code] === null)
      fields[code] =
        "Use a number above 0 and up to 100, with at most two decimals.";
  }
  if (Object.keys(fields).length > 0) return { fields, values };
  const { hundredths, any } = weightTotal(codes.map((code) => values[code]));
  if (any && hundredths !== 10_000)
    return {
      error: kpiErrorMessage({
        message: `the weights add up to ${weightText(hundredths)}, not 100`,
      }),
      values,
    };
  const supabase = await createClient();
  const { error } = await kpiRpc<null>(supabase, "set_kpi_weights", {
    p_role: values.role,
    p_department_code: values.department || null,
    p_weights: weights,
    p_seen: seen,
  });
  revalidatePath("/kpis", "layout");
  if (error)
    return { error: kpiErrorMessage(error), stale: isStale(error), values };
  return {
    saved: true,
    stored: { version: JSON.stringify(weights), weights },
  };
}

/** Makes a KPI count, or tracking only again. The button says which, so an old page cannot turn it the other way. */
export async function setCounting(
  _previous: BrandFormState,
  formData: FormData,
): Promise<BrandFormState> {
  await requireMe();
  const values = read(formData);
  if (!CODE.test(values.code ?? "") || !/^(yes|no)$/.test(values.counts ?? ""))
    return { error: kpiErrorMessage({}), values };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("kpi_definitions")
    .update({ active: values.counts === "yes" })
    .eq("code", values.code)
    .select("code");
  revalidatePath("/kpis", "layout");
  if (error) return { error: kpiErrorMessage(error), values };
  if (!data?.length)
    return { error: kpiErrorMessage({ code: "42501" }), values };
  return { saved: true };
}
