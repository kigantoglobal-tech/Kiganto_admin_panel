import { z } from "zod";
import type { EnumValue } from "@/lib/enums";
import { formatRupees } from "@/lib/format";

/**
 * contracts.performance_terms (docs/02 F4): {"basis": "ad_spend_pct",
 * "rate": 10, "cap_paise": 50000000}. The database checks the same three keys
 * (private.performance_terms_problem). Terms an import wrote in other words
 * are kept and shown as they are.
 */

type Model = EnumValue<"pricing_model">;
export const EARNS: readonly Model[] = ["performance", "hybrid"];
export const earns = (model: string) => EARNS.includes(model as Model);

export const BASES = [
  { value: "ad_spend_pct", label: "Ad spend" },
  { value: "revenue_pct", label: "Revenue" },
] as const;
const OF: Readonly<Record<string, string>> = {
  ad_spend_pct: "of ad spend",
  revenue_pct: "of revenue",
};
const KEYS = ["basis", "rate", "cap_paise"];

export interface Terms {
  basis: string;
  rate: number;
  cap_paise?: number;
}

export const NO_TERMS = "Not recorded yet";

/** The stored terms as an object; what older rows hold for "none" is empty. */
export function termsOf(stored: unknown): Record<string, unknown> {
  return stored !== null && typeof stored === "object" && !Array.isArray(stored)
    ? (stored as Record<string, unknown>)
    : {};
}

/** Performance terms as words, such as "10% of ad spend, cap ₹5,00,000". Null when there are none. */
export function performanceText(terms: unknown): string | null {
  if (terms === null || terms === undefined || terms === "") return null;
  if (typeof terms !== "object") return String(terms);
  const all = terms as Record<string, unknown>;
  const of = OF[String(all.basis)];
  const known = of !== undefined && typeof all.rate === "number";
  const parts = Object.entries(all).flatMap(([key, value]) => {
    if (known && key === "rate") return `${String(value)}% ${of}`;
    if (known && key === "basis") return [];
    if (key === "cap_paise" && Number.isSafeInteger(value))
      return `cap ${formatRupees(value as number)}`;
    return `${key.replace(/_/g, " ")}: ${typeof value === "object" ? JSON.stringify(value) : String(value)}`;
  });
  // The percentage first, whatever order the database keeps the keys in.
  parts.sort(
    (a, b) => Number(b.includes("% of ")) - Number(a.includes("% of ")),
  );
  return parts.length > 0 ? parts.join(", ") : null;
}

/** A percentage as typed, with at most two decimals. Not money (G-08). */
export const percent = z
  .string()
  .trim()
  .default("")
  .refine(
    (value) =>
      value === "" ||
      (/^\d{1,3}(\.\d{1,2})?$/.test(value) &&
        Number(value) > 0 &&
        Number(value) <= 100),
    "Enter a percentage above 0 and up to 100, for example 10 or 7.5.",
  )
  .transform((value) => (value === "" ? null : Number(value)));

export const basis = z
  .string()
  .trim()
  .max(60, "Choose from the list.")
  .default("");

interface TermFields {
  pricing_model?: Model;
  perf_basis: string;
  perf_rate: number | null;
  perf_cap: number | null;
}

/** What is wrong with the three fields together. All empty is allowed: the page then says that they are not recorded. */
export function checkTerms(value: TermFields, ctx: z.RefinementCtx) {
  const add = (path: string, message: string) =>
    ctx.addIssue({ code: "custom", path: [path], message });
  const any =
    value.perf_basis !== "" ||
    value.perf_rate !== null ||
    value.perf_cap !== null;
  if (value.pricing_model === undefined || !any) return;
  if (!earns(value.pricing_model)) {
    add(
      "pricing_model",
      "A retainer or a project has no performance terms. Choose performance or hybrid, or empty the performance fields.",
    );
    return;
  }
  if (value.perf_rate === null) add("perf_rate", "Add the percentage.");
  if (value.perf_basis === "")
    add("perf_basis", "Choose what it is a percentage of.");
}

/**
 * Splits the form's fields into the columns of the row and its terms.
 * `stored` is what the contract holds now: keys this form does not know stay,
 * unless the contract stops earning on performance.
 */
export function withTerms<T extends TermFields>(
  input: T,
  stored: { pricing_model?: unknown; performance_terms?: unknown } | null,
) {
  const { perf_basis, perf_rate, perf_cap, ...row } = input;
  // An open page from before these fields sends no model, and changes no terms.
  if (input.pricing_model === undefined) return row;
  const other =
    earns(input.pricing_model) || stored?.pricing_model === input.pricing_model
      ? Object.fromEntries(
          Object.entries(termsOf(stored?.performance_terms)).filter(
            ([key]) => !KEYS.includes(key),
          ),
        )
      : {};
  const terms = {
    ...other,
    ...(perf_rate !== null && perf_basis !== ""
      ? {
          basis: perf_basis,
          rate: perf_rate,
          ...(perf_cap !== null ? { cap_paise: perf_cap } : {}),
        }
      : {}),
  };
  return {
    ...row,
    performance_terms: Object.keys(terms).length > 0 ? terms : null,
  };
}
