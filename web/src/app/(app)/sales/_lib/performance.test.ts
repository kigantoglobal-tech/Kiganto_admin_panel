import { describe, expect, it } from "vitest";
import { performanceText, withTerms } from "./performance";
import { contractSchema, fieldErrors, reviewSchema } from "./schema";

const CONTRACT = { pricing_model: "hybrid", start_on: "2027-02-01" };
const read = (extra: Record<string, string>) =>
  contractSchema.safeParse({ ...CONTRACT, ...extra });
const wrong = (extra: Record<string, string>) => {
  const parsed = read(extra);
  return parsed.success ? {} : fieldErrors(parsed.error.issues);
};
const column = (
  extra: Record<string, string>,
  stored: Parameters<typeof withTerms>[1] = null,
) => {
  const row = withTerms(
    contractSchema.parse({ ...CONTRACT, ...extra }),
    stored,
  );
  expect(Object.keys(row).filter((key) => key.startsWith("perf_"))).toEqual([]);
  return "performance_terms" in row ? row.performance_terms : undefined;
};
const FULL = {
  perf_basis: "ad_spend_pct",
  perf_rate: "7.5",
  perf_cap: "5,00,000",
};

describe("performance terms (docs/02 F4)", () => {
  it("are stored as a percentage and a cap in whole paise", () => {
    expect(column(FULL)).toEqual({
      basis: "ad_spend_pct",
      rate: 7.5,
      cap_paise: 50_000_000,
    });
    expect(column({ perf_basis: "revenue_pct", perf_rate: "10" })).toEqual({
      basis: "revenue_pct",
      rate: 10,
    });
  });
  it("may be missing, but not half filled in", () => {
    expect(column({})).toBeNull();
    expect(wrong({ perf_cap: "100" })).toEqual({
      perf_rate: "Add the percentage.",
      perf_basis: "Choose what it is a percentage of.",
    });
  });
  it.each(["0", "101", "10%", "7.555", "-5", "ten"])("refuse %s", (rate) => {
    expect(wrong({ ...FULL, perf_rate: rate }).perf_rate).toMatch(
      /above 0 and up to 100/,
    );
  });
  it("are not for a retainer or a project", () => {
    expect(wrong({ ...FULL, pricing_model: "retainer" }).pricing_model).toMatch(
      /no performance terms/,
    );
    expect(column({ pricing_model: "retainer" })).toBeNull();
  });
  it("keep what a file wrote and this form does not ask, until the contract earns differently", () => {
    const stored = {
      pricing_model: "hybrid",
      performance_terms: { rate: 5, basis: "leads", floor: "x" },
    };
    expect(column(FULL, stored)).toEqual({
      floor: "x",
      basis: "ad_spend_pct",
      rate: 7.5,
      cap_paise: 50_000_000,
    });
    expect(column({ pricing_model: "project" }, stored)).toBeNull();
  });
  it("read as words", () => {
    expect(
      performanceText({
        cap_paise: 50_000_000,
        rate: 10,
        basis: "ad_spend_pct",
      }),
    ).toBe("10% of ad spend, cap ₹5,00,000");
    expect(performanceText({ rate: 10, basis: "leads" })).toBe(
      "rate: 10, basis: leads",
    );
    expect(performanceText({})).toBeNull();
    expect(performanceText(null)).toBeNull();
  });
});

describe("an account review (docs/02 F7)", () => {
  const of = (values: Record<string, string>) => {
    const parsed = reviewSchema.safeParse(values);
    return parsed.success ? {} : fieldErrors(parsed.error.issues);
  };
  it("that was held needs its summary; one still to come has none yet", () => {
    expect(of({ at: "2020-01-05T10:30" })).toEqual({
      summary: "Add what was said in the review.",
    });
    expect(of({ at: "2020-01-05T10:30", summary: "Good" })).toEqual({});
    expect(of({ at: "2099-01-05T10:30" })).toEqual({});
    expect(of({ at: "2099-01-05T10:30", summary: "Good" }).summary).toMatch(
      /still to come/,
    );
    expect(of({ at: "" }).at).toBeDefined();
  });
});
