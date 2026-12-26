import { describe, expect, it } from "vitest";
import {
  cyclePeriod,
  cycleProgress,
  cycleText,
  isReplaced,
  kpiParts,
  kpiWords,
  missingBeforeSharing,
  newestPerPeriod,
  openUntil,
  overdueDays,
  periodsText,
  quarterChoices,
  type ReviewKpi,
  type ReviewRow,
  reviewState,
  type ReviewText,
  wholeGoals,
} from "./reviews";
import {
  isStaleReview,
  reviewErrorMessage,
  saveReviewSchema,
} from "./reviews-schema";

const row = (over: Partial<ReviewRow> = {}): ReviewRow => ({
  id: "r1",
  person: { id: "p1", name: "Jai" },
  reviewer: { id: "p2", name: "Isha" },
  cycle: "2026-Q4",
  version: 1,
  replaces_id: null,
  due_on: "2027-01-15",
  status: "draft",
  completed_at: null,
  acknowledged_at: null,
  facts: null,
  ...over,
});

describe("periods", () => {
  it("reads a quarter and a half year as the database does", () => {
    expect(cyclePeriod("2026-Q4")).toEqual({
      start: "2026-10-01",
      end: "2026-12-31",
    });
    expect(cyclePeriod("2028-Q1")?.end).toBe("2028-03-31");
    expect(cyclePeriod("2026-H2")).toEqual({
      start: "2026-07-01",
      end: "2026-12-31",
    });
    for (const odd of ["2026-Q5", "Q1", "2026", ""])
      expect(cyclePeriod(odd)).toBeNull();
    expect(cycleText("2026-Q4")).toBe("Q4 2026 (October to December)");
    expect(cycleText("T211")).toBe("T211");
  });

  it("offers the running quarter and the three before it", () => {
    expect(quarterChoices("2027-02-03")).toEqual([
      "2027-Q1",
      "2026-Q4",
      "2026-Q3",
      "2026-Q2",
    ]);
  });
});

describe("state", () => {
  it("a draft is overdue the day after its due day; a correction never is", () => {
    expect(overdueDays(row(), "2027-01-15")).toBe(0);
    expect(reviewState(row(), "2027-01-16")).toEqual({
      label: "Overdue by 1 day",
      tone: "critical",
    });
    expect(reviewState(row({ version: 2 }), "2027-06-01").label).toBe(
      "Correction, draft",
    );
    expect(overdueDays(row({ status: "submitted" }), "2027-06-01")).toBe(0);
  });

  it("the newest version counts, and an older shared one is replaced", () => {
    const first = row({ status: "acknowledged" });
    const second = row({ id: "r2", version: 2, status: "submitted" });
    const draft = row({ id: "r3", version: 3 });
    const all = [first, second, draft];
    expect(isReplaced(first, all)).toBe(true);
    expect(isReplaced(second, all)).toBe(false);
    expect(newestPerPeriod(all).map((r) => r.id)).toEqual(["r3"]);
    expect(
      newestPerPeriod([
        row({ id: "x", status: "cancelled" }),
        row({ id: "y" }),
      ]).map((r) => r.id),
    ).toEqual(["y"]);
  });

  it("a cancelled draft was never replaced (L-3)", () => {
    expect(
      reviewState(row({ status: "cancelled" }), "2027-01-01", true).label,
    ).toBe("Cancelled");
    expect(
      reviewState(row({ status: "acknowledged" }), "2027-01-01", true).label,
    ).toBe("Replaced");
  });

  it("progress counts people, not versions, and leaves cancelled ones out", () => {
    const other = { id: "p3", name: "Ravi" };
    expect(
      cycleProgress(
        [
          row({ status: "acknowledged" }),
          row({ id: "r2", version: 2 }),
          row({ id: "r3", person: other }),
          row({
            id: "r4",
            person: { id: "p4", name: "X" },
            status: "cancelled",
          }),
        ],
        "2027-02-01",
      ),
    ).toEqual([
      { cycle: "2026-Q4", total: 2, shared: 1, acknowledged: 1, overdue: 1 },
    ]);
  });
});

describe("KPI numbers", () => {
  const kpi = (over: Partial<ReviewKpi> = {}): ReviewKpi => ({
    code: "EMP-02",
    name: "On time",
    hidden: false,
    unit: "pct",
    direction: "up",
    cadence: "month",
    active: true,
    weight: 100,
    target: 90,
    measured: true,
    running: false,
    num: 7,
    den: 10,
    value: 70,
    complete: true,
    breakdown: null,
    periods: [],
    ...over,
  });

  it("says why there is no number, and never shows 0 for it (G-10)", () => {
    expect(kpiWords(kpi()).value).toBe("70%");
    expect(kpiWords(kpi()).verdict?.label).toBe("Below target");
    expect(kpiWords(kpi({ measured: false, value: null })).value).toBe(
      "Not measured yet",
    );
    expect(kpiWords(kpi({ value: null, complete: false })).value).toBe(
      "Data incomplete",
    );
    expect(kpiWords(kpi({ value: null })).value).toBe("Nothing due");
    expect(
      kpiWords({ code: "ADS-03", name: "CPL", hidden: true }),
    ).toMatchObject({ value: "Not shown to you", verdict: null });
    expect(kpiWords(kpi({ complete: false })).note).toBe("Data incomplete");
    expect(kpiWords(kpi({ active: false })).verdict?.label).toBe(
      "Tracking only",
    );
  });

  it("several unlike numbers stay apart (G-11)", () => {
    const split = kpi({
      value: null,
      breakdown: [
        { by: "status", key: "split_only", num: 1 },
        { by: "platform", key: "meta", num: 3 },
        { by: "platform", key: "google", num: 2 },
        { by: "left_out", key: "no_budget", num: 1 },
        { by: "open_until", key: "yyyymmdd", num: 20270131 },
      ],
    });
    expect(kpiWords(split)).toMatchObject({
      value: "Several numbers",
      verdict: null,
    });
    expect(kpiParts(split)?.map((p) => p.key)).toEqual(["meta", "google"]);
  });

  it("says until when the last of them can change, never of a hidden one (L-4)", () => {
    expect(openUntil(null)).toBeNull();
    expect(openUntil([kpi()])).toBeNull();
    expect(
      openUntil([
        kpi({ open_until: "2027-01-10" }),
        kpi({ open_until: "2027-01-31" }),
        kpi({ open_until: "2027-03-31", hidden: true }),
      ]),
    ).toBe("2027-01-31");
  });

  it("counts the periods on target instead of averaging them", () => {
    const period = (value: number | null, complete = true) => ({
      end: "2026-10-31",
      num: null,
      den: null,
      value,
      target: 90,
      complete,
    });
    const periods = [period(95), period(80), period(null, false)];
    expect(periodsText(kpi({ periods }))).toBe(
      "On target in 1 of 2 months, 1 with incomplete data",
    );
    expect(periodsText(kpi({ periods, direction: "down" }))).toMatch(
      /^On target in 1 of 2 months/,
    );
    expect(periodsText(kpi({ periods, active: false }))).toBe(
      "3 months measured, 1 with incomplete data",
    );
    expect(periodsText(kpi({ periods: [period(95)] }))).toBeNull();
  });
});

describe("writing", () => {
  const text = (over: Partial<ReviewText> = {}): ReviewText => ({
    score: 4,
    strengths: "Good",
    improvements: "",
    goals: [],
    reason: "",
    ...over,
  });

  it("lists what is missing before sharing", () => {
    expect(missingBeforeSharing(text(), false)).toEqual([]);
    expect(missingBeforeSharing(text(), true)).toEqual([
      "Say why the review is corrected.",
    ]);
    expect(
      missingBeforeSharing(
        text({
          score: null,
          strengths: "  ",
          goals: [{ goal: "Two launches", due_on: null }],
        }),
        false,
      ),
    ).toEqual([
      "Choose a score.",
      "Write what went well or what to improve.",
      "Give every goal a text and a date.",
    ]);
  });

  it("a line nothing was written in is no goal", () => {
    const empty = { goal: " ", due_on: null };
    expect(wholeGoals([empty, { goal: "a", due_on: null }])).toHaveLength(1);
    expect(missingBeforeSharing(text({ goals: [empty] }), false)).toEqual([]);
  });

  it("checks the save like the database", () => {
    const input = {
      id: "a0000000-0000-4000-8000-000000000010",
      seen: "v",
      text: text(),
    };
    expect(saveReviewSchema.safeParse(input).success).toBe(true);
    for (const bad of [
      { score: 3.3 },
      { score: 6 },
      { strengths: "x".repeat(5001) },
      { goals: Array(11).fill({ goal: "a", due_on: null }) },
      { goals: [{ goal: "a", due_on: "2027-02-30" }] },
    ])
      expect(
        saveReviewSchema.safeParse({
          ...input,
          text: { ...input.text, ...bad },
        }).success,
      ).toBe(false);
  });

  it("turns only the database's own messages into words", () => {
    const stale = {
      code: "22023",
      message:
        "performance_reviews: the text was changed after this page was opened",
    };
    expect(isStaleReview(stale)).toBe(true);
    expect(reviewErrorMessage(stale)).toMatch(/Nothing was saved over it/);
    expect(
      reviewErrorMessage({ code: "XX000", message: "relation secret_x" }),
    ).not.toContain("secret_x");
    expect(
      reviewErrorMessage({
        code: "22023",
        message:
          "What went well: this looks like a card, account, PAN or Aadhaar number; leave it out",
      }),
    ).toMatch(/Leave it out/);
  });
});
