// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
  askedScope,
  breakdownGroups,
  countedText,
  earlierRole,
  footText,
  formatKpiValue,
  tileText,
  wholePercent,
  howOften,
  isIncomplete,
  kpiHref,
  linePath,
  NO_VALUE,
  openUntil,
  measuredText,
  parseWeight,
  periodOf,
  readScopeKey,
  reasonOf,
  scopeOfPath,
  scorecardHref,
  splitGroups,
  stateOf,
  targetText,
  tileState,
  trendText,
  verdictOf,
  weightText,
  weightTotal,
} from "./model";
import { kpiRow, UNMEASURED } from "./testing";

const ID = "a0000000-0000-4000-8000-000000000010";

describe("addresses", () => {
  it("name the scorecard, and are read back the same", () => {
    const scope = { type: "department", id: ID } as const;
    expect(kpiHref("OPS-04", scope)).toBe(`/kpis/OPS-04/department/${ID}`);
    expect(scopeOfPath(["department", ID])).toEqual(scope);
    expect(kpiHref("OPS-04", { type: "company", id: null })).toBe(
      "/kpis/OPS-04/company",
    );
    expect(scopeOfPath(["company"])).toEqual({ type: "company", id: null });
    expect(kpiHref("OPS-04", scope, { finished: true, records: 25 })).toBe(
      `/kpis/OPS-04/department/${ID}?period=finished&records=25`,
    );
    expect(scorecardHref(scope, true)).toBe(
      `/kpis?department=${ID}&period=finished`,
    );
  });

  it("read the picker, the older ?person= links and nothing at all", () => {
    expect(askedScope({ of: `person:${ID}` })).toEqual({
      type: "person",
      id: ID,
    });
    expect(askedScope({ person: ID })).toEqual({ type: "person", id: ID });
    expect(askedScope({ company: "1" })).toEqual({ type: "company", id: null });
    expect(askedScope({ thread: ID })).toBe("own");
  });

  it("take nothing that is no scorecard", () => {
    expect(askedScope({ person: "not-a-uuid" })).toBeNull();
    expect(askedScope({ of: "" })).toBeNull();
    expect(readScopeKey(`role:${ID}`)).toBeNull();
    expect(readScopeKey(`person:${ID}:x`)).toBeNull();
    expect(scopeOfPath(["person"])).toBeNull();
    expect(scopeOfPath(["company", ID])).toBeNull();
    expect(scopeOfPath(["person", ID, "x"])).toBeNull();
  });
});

it("knows the running period as kpi.period_of does", () => {
  expect(periodOf("day", "2026-12-26")).toEqual({
    start: "2026-12-26",
    end: "2026-12-26",
  });
  expect(periodOf("week", "2025-01-01")).toEqual({
    start: "2024-12-30",
    end: "2025-01-05",
  });
  expect(periodOf("week", "2025-03-09").start).toBe("2025-03-03");
  expect(periodOf("month", "2024-02-29")).toEqual({
    start: "2024-02-01",
    end: "2024-02-29",
  });
  expect(periodOf("month", "2025-12-31").end).toBe("2025-12-31");
  expect(periodOf("cycle", "2025-12-31")).toEqual({
    start: "2025-10-01",
    end: "2025-12-31",
  });
  expect(periodOf("quarter", "2025-05-15").end).toBe("2025-06-30");
});

describe("values", () => {
  it('shows a count out of a population as "4 of 6", and only that', () => {
    expect(measuredText(4, "count", 4, 6)).toBe("4 of 6");
    expect(measuredText(4, "count", 4, null)).toBe("4");
    expect(measuredText(66.67, "pct", 4, 6)).toBe("66.67%");
    expect(measuredText(55_000_000, "inr", 55_000_000, null)).toBe("₹5,50,000");
    expect(measuredText(1, "days", null, null)).toBe("1 day");
  });

  it("tells the ways apart in which a number can be missing (G-10)", () => {
    const none = { actual: null, numerator: null, denominator: null };
    expect(stateOf(kpiRow({ ...UNMEASURED, hidden: true }))).toBe("hidden");
    expect(stateOf(kpiRow(UNMEASURED))).toBe("not_measured");
    expect(stateOf(kpiRow({ ...none, data_complete: false }))).toBe(
      "incomplete",
    );
    expect(stateOf(kpiRow({ ...none, data_complete: true }))).toBe(
      "nothing_due",
    );
    expect(
      stateOf(
        kpiRow({
          data_complete: false,
          breakdown: [{ by: "status", key: "not_calculated", num: 1 }],
        }),
      ),
    ).toBe("failed");
    expect(stateOf(kpiRow({ actual: 0, numerator: 0 }))).toBe("measured");
  });

  it("says why, and whether the calculation exists at all", () => {
    expect(reasonOf(kpiRow({ data_complete: false }))).toMatch(
      /^Some records were left out/,
    );
    expect(reasonOf(kpiRow({ actual: null, data_complete: false }))).toMatch(
      /^Nothing could be counted/,
    );
    expect(reasonOf(kpiRow({ ...UNMEASURED, counted: null }))).toMatch(
      /not built yet/,
    );
    expect(reasonOf(kpiRow(UNMEASURED))).toMatch(/nightly run has not/);
    expect(reasonOf(kpiRow())).toBeNull();
  });
});

describe("target and trend", () => {
  it("judges only a KPI that counts (Q-18)", () => {
    expect(verdictOf(kpiRow({ target: 5 }))?.label).toBe("Tracking only");
    const on = { active: true, target: 5 };
    expect(verdictOf(kpiRow(on))?.label).toBe("Below target");
    expect(verdictOf(kpiRow({ ...on, target: 4 }))?.label).toBe("On target");
    expect(verdictOf(kpiRow({ ...on, running: true }))?.label).toBe(
      "Below target so far",
    );
    expect(verdictOf(kpiRow({ active: true }))?.label).toBe("No target set");
    expect(verdictOf(kpiRow({ ...on, actual: null }))).toBeNull();
  });

  it("knows that lower can be better", () => {
    const down = { active: true, target: 3, direction: "down" };
    expect(verdictOf(kpiRow(down))?.label).toBe("Above target");
    expect(verdictOf(kpiRow({ ...down, target: 4 }))?.label).toBe("On target");
    expect(targetText(kpiRow(down))).toBe("Target at most 3");
  });

  it("compares with the period before, and never with a missing number", () => {
    const at = (value: number | null, start = "2026-12-14") => ({
      start,
      end: periodOf("week", start).end,
      num: value,
      den: 6,
      value,
      target: null,
      complete: value !== null,
      failed: false,
    });
    const before = "2026-12-07";
    expect(trendText(kpiRow({ past: [at(3, before), at(4)] }))).toBe(
      "Up from 3 of 6",
    );
    expect(trendText(kpiRow({ past: [at(4, before), at(4)] }))).toBe(
      "Same as before: 4 of 6",
    );
    expect(trendText(kpiRow({ past: [at(null, before), at(4)] }))).toBeNull();
    expect(trendText(kpiRow({ past: [at(4)] }))).toBeNull();
    // Two months earlier is not the period before.
    expect(
      trendText(kpiRow({ past: [at(3, "2026-10-12"), at(4)] })),
    ).toBeNull();
  });
});

it("groups the breakdown, with money in rupees and without the failure mark", () => {
  expect(
    breakdownGroups([
      { by: "stage_value", key: "lead", num: 500_000, unit: "inr" },
      { by: "age", key: "days_0_2", num: 1, den: 3 },
      { by: "age", key: "days_8_more", num: 2, den: 3 },
      { by: "status", key: "not_calculated", num: 1 },
    ]).map((g) => [g.label, g.rows.map((r) => `${r.label} ${r.value}`)]),
  ).toEqual([
    ["Value by stage", ["Lead ₹5,000"]],
    ["Age", ["0 to 2 days 1", "8 days or more 2"]],
  ]);
});

it("adds weights exactly", () => {
  expect(weightTotal(["33.33", "33.33", "33.34", ""])).toEqual({
    hundredths: 10_000,
    any: true,
  });
  expect(weightTotal(["", null])).toEqual({ hundredths: 0, any: false });
  expect(weightText(9050)).toBe("90.5");
  expect(["0", "101", "1.234", "-5", "x"].map(parseWeight)).toEqual(
    Array(5).fill(null),
  );
});

it("draws a missing value, and a period that is not there, as a gap", () => {
  const at = (start: string, value: number | null) => ({
    start,
    end: start,
    num: null,
    den: null,
    value,
    target: null,
    complete: true,
    failed: false,
  });
  const draw = (...past: ReturnType<typeof at>[]) =>
    linePath(
      past,
      (p) => p.value,
      (i) => i,
      (v) => v,
    );
  expect(
    draw(
      at("2026-12-01", 1),
      at("2026-12-02", null),
      at("2026-12-03", 2),
      at("2026-12-04", 3),
    ),
  ).toBe("M0.0 1.0M2.0 2.0L3.0 3.0");
  expect(draw(at("2026-11-30", 1), at("2026-12-01", 2))).toContain("L");
  expect(draw(at("2026-11-29", 1), at("2026-12-01", 2))).toBe(
    "M0.0 1.0M1.0 2.0",
  );
});

describe("a KPI of several numbers (split_only)", () => {
  const row = kpiRow({
    code: "ADS-05",
    unit: "ratio",
    active: true,
    target: 3,
    actual: null,
    numerator: null,
    denominator: 0,
    data_complete: false,
    breakdown: [
      { by: "status", key: "split_only", num: 1 },
      { by: "roas", key: "google", num: 0.9964 },
      { by: "revenue", key: "google", num: 900_000, unit: "inr" },
      { by: "roas", key: "meta", num: 4 },
      { by: "reach", key: "meta", num: 1550, den: 1600 },
      { by: "left_out", key: "no_budget", num: 2 },
    ],
  });

  it("shows its parts side by side, never nothing due, and is not judged by a target", () => {
    expect(stateOf(row)).toBe("split");
    expect(NO_VALUE[stateOf(row)]).toBe("Several numbers");
    expect(verdictOf(row)).toBeNull();
    expect(
      splitGroups(row).map((g) => [
        g.label,
        g.parts.map((p) => `${p.label} ${p.value}`),
      ]),
    ).toEqual([
      ["Google", ["Roas 0.9964", "Revenue ₹9,000"]],
      ["Meta", ["Roas 4", "Reach 1,550 against 1,600"]],
    ]);
  });

  it("says when something was left out, and what", () => {
    expect(isIncomplete(row)).toBe(true);
    expect(reasonOf(row)).toMatch(
      /never added up to one.*left out.*Left out: 2 no budget\.$/,
    );
    expect(isIncomplete({ ...row, data_complete: true })).toBe(false);
  });
});

it("knows until when a cohort number can still change", () => {
  const month = kpiRow({
    cadence: "month",
    period_start: "2026-11-01",
    period_end: "2026-11-30",
    breakdown: [{ by: "status", key: "still_open", num: 1 }],
  });
  expect(openUntil(month)).toBe("2026-12-31");
  expect(stateOf(month)).toBe("measured");
  expect(breakdownGroups(month.breakdown)).toEqual([]);
  expect(openUntil({ ...month, breakdown: null })).toBeNull();
  // P4-T03 names the day itself: ads can change for 32 days.
  const ads = kpiRow({
    ...month,
    breakdown: [
      { by: "status", key: "still_open", num: 1 },
      { by: "open_until", key: "yyyymmdd", num: 20270101 },
    ],
  });
  expect(openUntil(ads)).toBe("2027-01-01");
  expect(breakdownGroups(ads.breakdown)).toEqual([]);
});

it("names the role a KPI of an earlier role belongs to", () => {
  expect(earlierRole(kpiRow())).toBeNull();
  expect(earlierRole(kpiRow({ source: "earlier", role: "employee" }))).toBe(
    "As Employee",
  );
  expect(
    earlierRole(
      kpiRow({
        source: "earlier",
        role: "team_lead",
        department_code: "social_media",
      }),
    ),
  ).toMatch(/^As Team Lead, Social media$/i);
});

it("keeps the decimals that tell a ratio from its target, and paise out of the words", () => {
  expect(formatKpiValue(0.996, "ratio")).toBe("0.996");
  expect(countedText("Expected monthly value of open deals, in paise.")).toBe(
    "Expected monthly value of open deals.",
  );
});

describe("a tile", () => {
  it("says how often in the prototype's words, the first of two", () => {
    expect(howOften(kpiRow({ cadence_text: "Per new client" }))).toBe(
      "Per new client",
    );
    expect(howOften(kpiRow({ cadence_text: "Daily / weekly" }))).toBe("Daily");
    expect(howOften(kpiRow({ cadence_text: null }))).toBe("Weekly");
  });

  it("shows the last day against the daily caps under the budget pacing", () => {
    expect(
      footText(
        kpiRow({
          unit: "ratio",
          actual: 0.9,
          breakdown: [
            { by: "day_spend", key: "total", num: 1_800_000, unit: "inr" },
            { by: "day_caps", key: "total", num: 2_500_000, unit: "inr" },
            { by: "spend", key: "meta", num: 900, unit: "inr" },
          ],
        }),
      ),
    ).toBe("Last day: ₹18,000 of ₹25,000 in daily caps");
  });

  it("says how many a median of days is of, and nothing without a number", () => {
    const days = { unit: "days", numerator: null, denominator: 6 };
    expect(footText(kpiRow({ ...days, actual: 3.5 }))).toBe("6 counted");
    expect(footText(kpiRow({ ...days, actual: null }))).toBeNull();
    expect(footText(kpiRow({ hidden: true }))).toBeNull();
  });

  it("tells a running period from one that is over and one that is not to be trusted", () => {
    const label = (over: Parameters<typeof kpiRow>[0]) =>
      tileState(kpiRow(over))?.label;
    expect([
      label({ running: true }),
      label({}),
      label({ data_complete: false }),
      label({ data_complete: false, actual: null }),
      label(UNMEASURED),
    ]).toEqual(["Live", "Final", "Data incomplete", undefined, undefined]);
  });
});

describe("whole percents on a tile", () => {
  it.each([
    [89.62, null, "up", 90],
    [71.43, null, "up", 71],
    [100, 100, "up", 100],
    [99.6, 100, "up", 99],
    [99.6, null, "up", 99],
    [0.4, null, "up", 1],
    [0, null, "up", 0],
    // More than nothing is never 0, also below a target of 1.
    [0.6, 1, "up", 1],
    [0.7, 1, "up", 1],
    // Below a target it never looks reached, on either side.
    [84.6, 85, "up", 84],
    [85.4, 85, "up", 85],
    [5.4, 5, "down", 6],
    [4.6, 5, "down", 5],
  ])("%s with a target of %s (%s) is %s", (value, target, way, want) => {
    expect(wholePercent(value, target, way)).toBe(want);
  });

  it("only for percentages; the exact value stays with formatKpiValue", () => {
    expect(tileText(kpiRow({ unit: "pct", actual: 89.62 }))).toBe("90%");
    expect(tileText(kpiRow({ unit: "ratio", actual: 3.41 }))).toBe("3.41");
    expect(tileText(kpiRow({ actual: null }))).toBeNull();
    expect(formatKpiValue(89.62, "pct")).toBe("89.62%");
  });

  it("says what it was before without decimals, unless both would look the same", () => {
    const row = (before: number) =>
      kpiRow({
        unit: "pct",
        actual: 89.62,
        numerator: null,
        denominator: null,
        past: [
          { start: "2026-12-07", end: "2026-12-13", value: before },
          { start: "2026-12-14", end: "2026-12-20", value: 89.62 },
        ] as never,
      });
    expect(trendText(row(71.43), true)).toBe("Up from 71%");
    expect(trendText(row(89.51), true)).toBe("Up from 89.51%");
    expect(trendText(row(71.43))).toBe("Up from 71.43%");
  });
});
