import { describe, expect, it } from "vitest";
import {
  correctionText,
  deliveredText,
  deliveredTotal,
  type DeliverableRow,
  deliverablesErrorMessage,
  lineStatus,
  monthName,
  noPlanText,
  periodText,
  type SowPeriod,
  undatedText,
} from "./DeliverablesModel";

const row = (part: Partial<DeliverableRow> = {}): DeliverableRow => ({
  id: "m1",
  sow_item_id: "l1",
  month: "2026-12-01",
  service: "Social media management",
  deliverable: "Reels",
  unit: null,
  department: "Social media",
  from_day: "2026-10-01",
  to_day: null,
  in_force: true,
  planned_qty: 12,
  delivered_qty: 5,
  correction_qty: null,
  correction_note: null,
  corrected_by_name: null,
  corrected_at: null,
  note: null,
  expected_qty: 6.5,
  behind: false,
  can_correct: false,
  was_paused: false,
  undated: 0,
  ...part,
});

describe("texts", () => {
  it("adds the correction to the count, and never shows less than nothing", () => {
    expect(deliveredText(row())).toBe("5 of 12 delivered");
    expect(deliveredText(row({ correction_qty: 1.5 }))).toBe(
      "6.5 of 12 delivered",
    );
    expect(deliveredTotal(row({ delivered_qty: 0, correction_qty: -2 }))).toBe(
      0,
    );
  });
  it("says when nothing was planned, and when the SOW names no quantity (G-10)", () => {
    expect(deliveredText(row({ planned_qty: 0 }))).toBe(
      "5 delivered, not planned this month",
    );
    expect(deliveredText(row({ planned_qty: null }))).toBe(
      "5 delivered, no quantity in the SOW",
    );
  });
  it("a count that is not there is not shown as nothing (G-10)", () => {
    expect(deliveredText(row({ delivered_qty: null }))).toBe("Not counted yet");
    expect(lineStatus(row({ delivered_qty: null }), false)).toBeNull();
  });
  it("says that finished work without a date is not counted", () => {
    expect(undatedText(0)).toBeNull();
    expect(undatedText(1)).toMatch(/^1 finished piece .* has no date/);
    expect(undatedText(3)).toMatch(/^3 finished pieces .* have no date/);
  });
  it("signs a correction and names the month", () => {
    expect(correctionText(2)).toBe("+2");
    expect(correctionText(-1)).toBe("−1");
    expect(monthName("2026-12-01")).toBe("December 2026");
  });
});

describe("lineStatus", () => {
  it("follows the database for behind, and only then", () => {
    expect(lineStatus(row({ behind: true }), true)?.text).toBe("Behind");
    expect(lineStatus(row(), true)).toBeNull();
    expect(lineStatus(row({ delivered_qty: 12 }), true)?.text).toBe("Done");
  });
  it("a month that is over is short against the days the SOW ran", () => {
    expect(lineStatus(row({ expected_qty: 12 }), false)?.text).toBe("7 short");
    expect(lineStatus(row({ expected_qty: 4.2 }), false)?.text).toBe(
      "Done for its days",
    );
    expect(lineStatus(row({ planned_qty: null }), false)).toBeNull();
    expect(lineStatus(row({ planned_qty: 0 }), false)).toBeNull();
    expect(lineStatus(row({ expected_qty: 0 }), false)).toBeNull();
  });
});

describe("periodText", () => {
  const today = "2026-12-20";
  it.each([
    [{}, null],
    [{ from_day: "2026-12-25" }, "This SOW starts on Fri 25 Dec."],
    [{ from_day: "2026-12-10" }, "This SOW runs since Thu 10 Dec."],
    [
      { to_day: "2026-12-12" },
      "This SOW ran until Sat 12 Dec; it ended or a newer one replaced it.",
    ],
    [{ to_day: "2026-12-28" }, "This SOW runs until Mon 28 Dec."],
    [{ to_day: "2027-03-31" }, null],
    [
      { from_day: "2026-12-02", to_day: "2026-12-12" },
      "This SOW ran from Wed 2 Dec to Sat 12 Dec.",
    ],
    [
      { from_day: "2026-12-02", to_day: "2026-12-28" },
      "This SOW runs from Wed 2 Dec to Mon 28 Dec.",
    ],
  ] as const)("%o", (part, text) => {
    expect(
      periodText(row(part), today)?.replaceAll(/ 2026(?=[.; ])/g, "") ?? null,
    ).toBe(text);
  });
});

describe("noPlanText", () => {
  const sow = (part: Partial<SowPeriod>): SowPeriod => ({
    status: "signed",
    start_on: "2026-01-01",
    end_on: null,
    signed_on: "2026-01-01",
    ...part,
  });
  const say = (
    sows: SowPeriod[],
    brand: Partial<Parameters<typeof noPlanText>[0]> = {},
  ) =>
    noPlanText(
      { kind: "client", status: "active", ...brand },
      sows,
      "2026-12-20",
    );
  it("says that there is no signed SOW, also while one is a draft", () => {
    expect(say([]).title).toBe("No signed SOW yet");
    expect(say([sow({ status: "sent" })]).title).toBe("No signed SOW yet");
    expect(say([], { kind: "internal" }).title).toBe("No SOW");
  });
  it("says why a signed one plans nothing", () => {
    expect(say([sow({})], { status: "paused" }).text).toContain("paused");
    expect(say([sow({ end_on: "2026-11-30" })]).text).toContain("ended on");
    expect(say([sow({ start_on: "2027-01-04" })]).text).toContain("starts on");
    expect(say([sow({})]).title).toBe("This month is not open yet");
  });
  it("a brand on notice has months until its last day", () => {
    const said = say([sow({})], { status: "notice" });
    expect(said.text).toContain("after its last day");
    expect(said.text).not.toContain("marked");
  });
});

it("a refused correction is said in plain words", () => {
  expect(
    deliverablesErrorMessage({
      code: "P0001",
      details: "correction_below_zero",
    }),
  ).toBe("The correction takes away more than was counted.");
  expect(deliverablesErrorMessage({ code: "42501" })).toContain("Team Lead");
  expect(deliverablesErrorMessage({ code: "XX000" })).toContain("Try again");
});
