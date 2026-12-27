import { BASES, EARNS, termsOf } from "../_lib/performance";
import { enumOptions, money, words } from "./fields";
import type { FieldSpec } from "./RecordForm";

/** How a contract earns: the same fields on a deal and in Billing (docs/02 F4). */
export function pricingFields(stored?: unknown): FieldSpec[] {
  const basis = words(termsOf(stored).basis as string | null);
  const when = { field: "pricing_model", in: [...EARNS] };
  return [
    {
      name: "pricing_model",
      label: "Pricing model",
      type: "select",
      options: enumOptions("pricing_model"),
    },
    {
      name: "perf_rate",
      label: "Performance fee (percent)",
      type: "number",
      hint: "For example 10 or 7.5.",
      when,
    },
    {
      name: "perf_basis",
      label: "Percentage of",
      type: "select",
      options: [
        { value: "", label: "Not chosen" },
        ...BASES,
        // Terms from a file may use other words.
        ...(basis && !BASES.some((item) => item.value === basis)
          ? [{ value: basis, label: basis.replace(/_/g, " ") }]
          : []),
      ],
      when,
    },
    {
      name: "perf_cap",
      label: "Cap on the performance fee (rupees)",
      type: "money",
      hint: "The most that is charged. Leave it empty if there is no cap.",
      when,
    },
  ];
}

export function pricingValues(row: {
  pricing_model: string;
  performance_terms: unknown;
}) {
  const terms = termsOf(row.performance_terms);
  return {
    pricing_model: row.pricing_model,
    perf_rate: words(terms.rate as number | null),
    perf_basis: words(terms.basis as string | null),
    perf_cap: typeof terms.cap_paise === "number" ? money(terms.cap_paise) : "",
  };
}
