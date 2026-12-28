import { describe, expect, it } from "vitest";
import {
  MISSING,
  MISSING_LABEL,
  formatDate,
  formatDateTime,
  formatRelative,
  formatRupees,
  formatRupeesCompact,
  formatTime,
  formatRupeesShort,
  oneStop,
  ruleText,
  istDateKey,
  parseRupees,
  toRupeesString,
} from "./format";

describe("formatRupees", () => {
  it("uses Indian grouping", () => {
    expect(formatRupees(0)).toBe("₹0");
    expect(formatRupees(100)).toBe("₹1");
    expect(formatRupees(99_900)).toBe("₹999");
    expect(formatRupees(100_000)).toBe("₹1,000");
    expect(formatRupees(1_000_000)).toBe("₹10,000");
    expect(formatRupees(12_500_000)).toBe("₹1,25,000");
    expect(formatRupees(123_456_789_000)).toBe("₹1,23,45,67,890");
  });

  it("shows paise only when there are any, unless asked", () => {
    expect(formatRupees(12_500_050)).toBe("₹1,25,000.50");
    expect(formatRupees(12_500_005)).toBe("₹1,25,000.05");
    expect(formatRupees(12_500_000, { paise: "always" })).toBe("₹1,25,000.00");
    expect(formatRupees(12_500_049, { paise: "never" })).toBe("₹1,25,000");
    expect(formatRupees(12_500_050, { paise: "never" })).toBe("₹1,25,001");
  });

  it("handles negative amounts, rounding half away from zero", () => {
    expect(formatRupees(-12_500_050)).toBe("-₹1,25,000.50");
    expect(formatRupees(-150, { paise: "never" })).toBe("-₹2");
    expect(formatRupees(-49, { paise: "never" })).toBe("₹0");
  });

  it("formats bigint paise beyond the safe integer range exactly", () => {
    const paise = BigInt("9007199254740993"); // 2^53 + 1: a float would lose the last digit
    expect(formatRupees(paise)).toBe("₹9,00,71,99,25,47,409.93");
  });

  it("shows missing money as missing, never as ₹0", () => {
    expect(formatRupees(null)).toBe(MISSING);
    expect(formatRupees(undefined)).toBe(MISSING);
    expect(formatRupees(null)).not.toContain("0");
    expect(formatRupees(undefined, { missing: MISSING_LABEL.incomplete })).toBe(
      "data incomplete",
    );
    expect(formatRupeesCompact(null)).toBe(MISSING);
    expect(formatRupeesCompact(undefined, { missing: "not reviewed" })).toBe(
      "not reviewed",
    );
  });

  it("refuses floats and non-finite numbers instead of showing a wrong amount", () => {
    expect(() => formatRupees(12.5)).toThrow(RangeError);
    expect(() => formatRupees(Number.NaN)).toThrow(RangeError);
    expect(() => formatRupees(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => formatRupees(2 ** 53)).toThrow(RangeError);
  });
});

describe("formatRupeesCompact", () => {
  it("uses L and Cr for tiles", () => {
    expect(formatRupeesCompact(4_500_000)).toBe("₹45,000");
    expect(formatRupeesCompact(10_000_000)).toBe("₹1L");
    expect(formatRupeesCompact(12_500_000)).toBe("₹1.25L");
    expect(formatRupeesCompact(12_000_000)).toBe("₹1.2L");
    expect(formatRupeesCompact(12_449_900)).toBe("₹1.24L");
    expect(formatRupeesCompact(12_450_000)).toBe("₹1.25L");
    expect(formatRupeesCompact(2_500_000_000)).toBe("₹2.5Cr");
    expect(formatRupeesCompact(BigInt("1234500000000"))).toBe("₹1,234.5Cr");
    expect(formatRupeesCompact(-12_500_000)).toBe("-₹1.25L");
  });

  it("moves to lakh when rupees round up to 1 lakh", () => {
    expect(formatRupeesCompact(9_999_900)).toBe("₹99,999"); // ₹99,999.00
    expect(formatRupeesCompact(9_999_949)).toBe("₹99,999"); // ₹99,999.49
    expect(formatRupeesCompact(9_999_950)).toBe("₹1L"); // ₹99,999.50
    expect(formatRupeesCompact(9_999_999)).toBe("₹1L"); // ₹99,999.99
    expect(formatRupeesCompact(-9_999_949)).toBe("-₹99,999");
    expect(formatRupeesCompact(-9_999_950)).toBe("-₹1L");
  });

  it("moves to crore when lakhs round up to 100", () => {
    expect(formatRupeesCompact(999_949_999)).toBe("₹99.99L"); // ₹99,99,499.99
    expect(formatRupeesCompact(999_950_000)).toBe("₹1Cr"); // ₹99,99,500
    expect(formatRupeesCompact(999_999_900)).toBe("₹1Cr"); // ₹99,99,999
    expect(formatRupeesCompact(1_000_000_000)).toBe("₹1Cr"); // ₹1,00,00,000
    expect(formatRupeesCompact(-999_950_000)).toBe("-₹1Cr");
  });

  it("never shows a whole-rupee amount of 1 lakh or more, or 100L or more", () => {
    for (let paise = 9_990_000; paise <= 10_010_000; paise += 1) {
      expect(formatRupeesCompact(paise), String(paise)).not.toBe("₹1,00,000");
    }
    for (let paise = 999_900_000; paise <= 1_000_100_000; paise += 97) {
      expect(formatRupeesCompact(paise), String(paise)).not.toMatch(
        /^₹100(\.\d+)?L$/,
      );
    }
  });
});

describe("parseRupees and toRupeesString", () => {
  it("reads rupee text into whole paise", () => {
    expect(parseRupees("1,25,000.50")).toBe(12_500_050);
    expect(parseRupees("125000")).toBe(12_500_000);
    expect(parseRupees("125,000.5")).toBe(12_500_050);
    expect(parseRupees("₹ 1,25,000")).toBe(12_500_000);
    expect(parseRupees("Rs. 500")).toBe(50_000);
    expect(parseRupees("  0.07 ")).toBe(7);
    expect(parseRupees("-1,000.10")).toBe(-100_010);
    expect(parseRupees("-0")).toBe(0);
    expect(Object.is(parseRupees("-0"), -0)).toBe(false);
  });

  it("is exact where floats are not", () => {
    // 0.1 + 0.2 and 1.005 * 100 go wrong as floats.
    expect(parseRupees("0.30")).toBe(30);
    expect(parseRupees("1.005")).toBeNull();
    expect(parseRupees("1.01")).toBe(101);
    expect(parseRupees("19.99")).toBe(1999);
    expect(parseRupees("90071992547409.91")).toBe(Number.MAX_SAFE_INTEGER);
    expect(parseRupees("90071992547409.92")).toBeNull();
    // Math.round(parseFloat(text) * 100) gives 9007199254740902, …912, …948 and …952 here.
    expect(parseRupees("90071992547409.01")).toBe(9_007_199_254_740_901);
    expect(parseRupees("90071992547409.13")).toBe(9_007_199_254_740_913);
    expect(parseRupees("90071992547409.49")).toBe(9_007_199_254_740_949);
    expect(parseRupees("90071992547409.51")).toBe(9_007_199_254_740_951);
  });

  it("rejects text that is not an amount", () => {
    for (const bad of [
      "",
      "   ",
      "abc",
      "1e5",
      "12.345",
      "1.",
      ".5",
      "1,2345",
      "12,50,00",
      "1,,000",
      ",100",
      "100,",
      "--5",
      "5-",
      "1 25 000",
      "₹",
      "Infinity",
      "0x10",
    ]) {
      expect(parseRupees(bad), bad).toBeNull();
    }
  });

  it("round-trips paise through rupee text without floats", () => {
    const samples = [
      0,
      1,
      5,
      10,
      99,
      100,
      101,
      110,
      1999,
      12_500_050,
      -12_500_050,
      -7,
      Number.MAX_SAFE_INTEGER,
      -Number.MAX_SAFE_INTEGER,
    ];
    for (let paise = 0; paise < 1000; paise += 1)
      samples.push(paise * 1_234_567 + paise);
    // Near 2^53 a float has no room for paise, so any float step shows up here.
    for (let k = 0; k < 1000; k += 1)
      samples.push(Number.MAX_SAFE_INTEGER - k * 97);
    for (const paise of samples) {
      expect(parseRupees(toRupeesString(paise)), String(paise)).toBe(paise);
      expect(parseRupees(formatRupees(paise)), String(paise)).toBe(paise);
      expect(
        parseRupees(formatRupees(paise, { paise: "always" })),
        String(paise),
      ).toBe(paise);
    }
  });

  it("writes plain rupee text for forms and CSV", () => {
    expect(toRupeesString(12_500_000)).toBe("125000");
    expect(toRupeesString(12_500_050)).toBe("125000.50");
    expect(toRupeesString(5)).toBe("0.05");
    expect(toRupeesString(-5)).toBe("-0.05");
    expect(toRupeesString(BigInt(12_500_050))).toBe("125000.50");
  });
});

describe("dates and times in IST", () => {
  const now = new Date("2027-01-10T06:00:00Z");

  it("moves to the next IST day across UTC midnight", () => {
    // 19:00 UTC on Mon 4 Jan is 00:30 IST on Tue 5 Jan.
    const value = "2027-01-04T19:00:00Z";
    expect(formatDate(value, { now })).toBe("Tue 5 Jan");
    expect(formatTime(value)).toBe("12:30 am");
    expect(formatDateTime(value, { now })).toBe("Tue 5 Jan, 12:30 am");
    expect(istDateKey(value)).toBe("2027-01-05");
    // 18:29 UTC is still the same IST day (23:59).
    expect(istDateKey("2027-01-04T18:29:59Z")).toBe("2027-01-04");
    expect(formatTime("2027-01-04T18:29:59Z")).toBe("11:59 pm");
  });

  it("changes year at IST midnight, not UTC midnight", () => {
    const value = "2026-12-31T18:30:00Z";
    expect(istDateKey(value)).toBe("2027-01-01");
    expect(formatDate(value, { now })).toBe("Fri 1 Jan");
    expect(formatDate("2026-12-31T18:29:00Z", { now })).toBe("Thu 31 Dec 2026");
  });

  it("reads Postgres timestamptz forms and Date objects", () => {
    expect(formatDateTime("2027-01-04T19:00:00+00:00", { now })).toBe(
      "Tue 5 Jan, 12:30 am",
    );
    expect(formatDateTime("2027-01-04 19:00:00.123456+00", { now })).toBe(
      "Tue 5 Jan, 12:30 am",
    );
    expect(formatDateTime("2027-01-05T00:30:00+05:30", { now })).toBe(
      "Tue 5 Jan, 12:30 am",
    );
    expect(formatDateTime(new Date(Date.UTC(2027, 0, 4, 19, 0)), { now })).toBe(
      "Tue 5 Jan, 12:30 am",
    );
  });

  it("formats times in 12-hour IST, with the zone when asked", () => {
    expect(formatTime("2026-12-24T12:30:00Z")).toBe("6:00 pm");
    expect(formatTime("2026-12-24T12:30:00Z", { zone: true })).toBe(
      "6:00 pm IST",
    );
    expect(formatTime("2026-12-24T06:30:00Z")).toBe("12:00 pm");
    expect(formatTime("2026-12-24T04:35:00Z")).toBe("10:05 am");
  });

  it("matches the docs example and shows the year only when it differs", () => {
    expect(
      formatDate("2026-12-24T12:30:00Z", {
        now: new Date("2026-12-22T00:00:00Z"),
      }),
    ).toBe("Thu 24 Dec");
    expect(formatDate("2026-12-24T12:30:00Z", { now })).toBe("Thu 24 Dec 2026");
    expect(formatDate("2027-01-05T12:00:00Z", { year: "always" })).toBe(
      "Tue 5 Jan 2027",
    );
    expect(formatDate("2026-12-24T12:30:00Z", { year: "never", now })).toBe(
      "Thu 24 Dec",
    );
    expect(formatDate("2027-09-15T12:00:00Z", { now })).toBe("Wed 15 Sep");
  });

  it("reads a date-only value as that calendar day in India", () => {
    expect(formatDate("2027-01-05", { now })).toBe("Tue 5 Jan");
    expect(istDateKey("2027-01-05")).toBe("2027-01-05");
    expect(formatDateTime("2027-01-05", { now })).toBe("Tue 5 Jan, 12:00 am");
  });

  it("shows missing times as missing", () => {
    expect(formatDate(null)).toBe(MISSING);
    expect(formatTime(undefined)).toBe(MISSING);
    expect(formatDateTime(null, { missing: MISSING_LABEL.notReviewed })).toBe(
      "not reviewed",
    );
    expect(formatRelative(undefined, { missing: MISSING_LABEL.update })).toBe(
      "Update not submitted",
    );
  });

  it("refuses timestamps without a zone and invalid dates", () => {
    for (const bad of [
      "2027-01-04T19:00:00",
      "2027-02-30",
      "2027-01-04T24:00:00Z",
      "2027-01-04T19:00:00+25:00",
      "04/01/2027",
      "yesterday",
      "",
    ]) {
      expect(() => formatDate(bad), bad).toThrow(RangeError);
    }
    expect(() => formatDate(new Date(Number.NaN))).toThrow(RangeError);
  });
});

describe("formatRelative", () => {
  const now = new Date("2027-01-10T06:00:00Z");
  const at = (ms: number) => new Date(now.getTime() + ms);
  const MIN = 60_000;
  const HOUR = 60 * MIN;
  const DAY = 24 * HOUR;

  it("says how long ago in full words", () => {
    expect(formatRelative(at(-30_000), { now })).toBe("just now");
    expect(formatRelative(at(-MIN), { now })).toBe("1 minute ago");
    expect(formatRelative(at(-2 * MIN), { now })).toBe("2 minutes ago");
    expect(formatRelative(at(-59 * MIN), { now })).toBe("59 minutes ago");
    expect(formatRelative(at(-HOUR), { now })).toBe("1 hour ago");
    expect(formatRelative(at(-3 * HOUR - 59 * MIN), { now })).toBe(
      "3 hours ago",
    );
    expect(formatRelative(at(-DAY + 1), { now })).toBe("23 hours ago");
    expect(formatRelative(at(-DAY), { now })).toBe("1 day ago");
    expect(formatRelative(at(-6 * DAY), { now })).toBe("6 days ago");
  });

  it("says how long until in full words", () => {
    expect(formatRelative(at(30_000), { now })).toBe("in under a minute");
    expect(formatRelative(at(MIN), { now })).toBe("in 1 minute");
    expect(formatRelative(at(5 * MIN), { now })).toBe("in 5 minutes");
    expect(formatRelative(at(HOUR), { now })).toBe("in 1 hour");
    expect(formatRelative(at(2 * HOUR), { now })).toBe("in 2 hours");
    expect(formatRelative(at(DAY), { now })).toBe("in 1 day");
    expect(formatRelative(at(2 * DAY + HOUR), { now })).toBe("in 2 days");
  });

  it("never uses the short forms min or h, and agrees singular and plural", () => {
    const amount =
      "(?:1 (?:minute|hour|day)|(?:[2-9]|[1-5]\\d) (?:minutes|hours|days))";
    for (let ms = MIN; ms < 7 * DAY; ms += 7 * MIN + 13_000) {
      expect(formatRelative(at(-ms), { now }), String(ms)).toMatch(
        new RegExp(`^${amount} ago$`),
      );
      expect(formatRelative(at(ms), { now }), String(ms)).toMatch(
        new RegExp(`^in ${amount}$`),
      );
    }
  });

  it("shows the date from a week away", () => {
    expect(formatRelative(at(-7 * DAY), { now })).toBe("Sun 3 Jan");
    expect(formatRelative("2026-12-24T12:30:00Z", { now })).toBe(
      "Thu 24 Dec 2026",
    );
  });

  it("accepts ISO strings", () => {
    expect(formatRelative("2027-01-10T03:00:00Z", { now })).toBe("3 hours ago");
  });
});

describe("oneStop", () => {
  it("leaves one full stop after a short name, and an ellipsis alone", () => {
    expect(oneStop("Account Manager Dev S.. High")).toBe(
      "Account Manager Dev S. High",
    );
    expect(oneStop("Wait... Then go.")).toBe("Wait... Then go.");
  });
});

describe("ruleText", () => {
  it("writes the times of the alert rules as the panel does", () => {
    expect(ruleText("Assigned to Kabir N., due 27 Dec 18:30.")).toBe(
      "Assigned to Kabir N., due 27 Dec 6:30 pm.",
    );
    expect(ruleText("was due Mon 28 Dec, 11:00.")).toBe(
      "was due Mon 28 Dec, 11:00 am.",
    );
    expect(ruleText("busy from 30 Dec 00:15 to 30 Dec 12:05")).toBe(
      "busy from 30 Dec 12:15 am to 30 Dec 12:05 pm",
    );
    expect(ruleText("for Sat 26 Dec (cut-off 18:30).")).toBe(
      "for Sat 26 Dec (cut-off 6:30 pm).",
    );
  });

  it("leaves everything else that looks like a time", () => {
    for (const text of [
      "Ratio 16:09 of the video",
      "28 Dec 6:30 pm",
      "KG-18:30",
    ])
      expect(ruleText(text)).toBe(text);
  });
});

describe("formatRupeesShort", () => {
  it.each([
    [null, "—"],
    [0, "₹0"],
    [99900, "₹999"],
    [5280000, "₹52.8K"],
    [6000000, "₹60K"],
    [9994900, "₹99.9K"],
    // Never "₹100K" beside "₹1L".
    [9999000, "₹1L"],
    [10600000, "₹1.06L"],
    [-5280000, "-₹52.8K"],
  ])("%s", (paise, text) => {
    expect(formatRupeesShort(paise)).toBe(text);
  });
});
