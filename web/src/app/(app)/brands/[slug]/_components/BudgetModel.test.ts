import { describe, expect, it } from "vitest";
import { monthName, parseShare, shareText, splitAmounts } from "./BudgetModel";
import {
  countText,
  googleLibrary,
  hasCounts,
  metaLibrary,
  NOT_COUNTED,
  weekCounts,
} from "./CompetitorsModel";

describe("shares and amounts", () => {
  it.each([
    ["70", 7000],
    ["33.33", 3333],
    ["0.5", 50],
    [" 100 ", 10000],
    ["0", null],
    ["100.01", null],
    ["33.333", null],
    ["-5", null],
    ["1e2", null],
    ["", null],
  ])("reads %j as %j", (text, share) => {
    expect(parseShare(text)).toBe(share);
  });

  it("writes them back without a rounding", () => {
    expect([7000, 3333, 50, 1005, 10000, 0].map(shareText)).toEqual([
      "70",
      "33.33",
      "0.5",
      "10.05",
      "100",
      "0",
    ]);
  });

  // The same cases as supabase/tests/triggers/competitors_budget.test.sql.
  it("gives the same amounts as the database", () => {
    expect(splitAmounts(10000000, [7000, 3000])).toEqual([7000000, 3000000]);
    expect(splitAmounts(100, [3333, 3333, 3334])).toEqual([33, 33, 34]);
    expect(splitAmounts(101, [5000, 5000])).toEqual([51, 50]);
    const seven = splitAmounts(9999999999999, [
      ...Array<number>(6).fill(1428),
      1432,
    ]);
    expect(seven.reduce((a, b) => a + b, 0)).toBe(9999999999999);
  });

  it("names the month", () => {
    expect(monthName("2027-01-01")).toBe("January 2027");
    expect(monthName("2026-12-01")).toBe("December 2026");
  });
});

describe("counts and ad libraries", () => {
  it("never shows a missing count as 0", () => {
    expect(countText(0)).toBe("0");
    expect(countText(null)).toBe("Not counted yet");
    expect(countText(undefined)).toBe("Not counted yet");
    expect(countText(125000)).toBe("1,25,000");
    expect(hasCounts(NOT_COUNTED)).toBe(false);
    expect(hasCounts({ ...NOT_COUNTED, active_ads_google: 0 })).toBe(true);
  });

  it("a new week is a new version of the form, also when nothing is counted", () => {
    expect(weekCounts("2026-12-28", null).version).not.toBe(
      weekCounts("2026-12-21", null).version,
    );
    expect(weekCounts("2026-12-28", null).updated_at).toBeNull();
  });

  it("links to the competitor's own page, or searches for its name", () => {
    const named = { name: "A & B", meta_page_id: null };
    expect(new URL(metaLibrary(named)).searchParams.get("q")).toBe("A & B");
    const url = new URL(metaLibrary({ ...named, meta_page_id: "12345" }));
    expect(url.searchParams.get("view_all_page_id")).toBe("12345");
    expect(url.searchParams.has("q")).toBe(false);
    expect(googleLibrary({ google_advertiser_id: "AR0123456789" })).toBe(
      "https://adstransparency.google.com/advertiser/AR0123456789?region=IN",
    );
    expect(googleLibrary({ google_advertiser_id: null })).toBe(
      "https://adstransparency.google.com/?region=IN",
    );
  });
});
