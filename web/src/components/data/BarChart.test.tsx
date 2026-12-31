import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { formatRupees, formatRupeesCompact } from "@/lib/format";
import {
  BarChart,
  type ChartBar,
  type ChartSeries,
  type StackedBar,
  StackedBarChart,
  steps,
} from "./BarChart";

afterEach(cleanup);

/** 14 days in paise: day 3 was not read, day 5 spent nothing, the last one is today. */
const DAYS: ChartBar[] = Array.from({ length: 14 }, (_, i) => ({
  key: `d${i + 1}`,
  label: `${i + 1} Dec`,
  value: i === 2 ? null : i === 4 ? 0 : (i + 1) * 100_000,
  missing: "Not read",
  now: i === 13,
  short: i === 13 ? "Today" : undefined,
}));
const spend = (bars: ChartBar[], limit?: { label: string; value: number }) => (
  <BarChart
    label="Spend, last 14 days"
    heads={["Day", "Spend"]}
    bars={bars}
    format={(v) => formatRupees(v)}
    short={(v) => formatRupeesCompact(v)}
    limit={limit}
  />
);
const CAP = { label: "Daily cap", value: 2_000_000 };

const slot = (key: string) =>
  document.querySelector<HTMLElement>(`[data-bar="${key}"]`)!;
const height = (key: string) =>
  slot(key).querySelector<HTMLElement>("[data-height]")?.style.height;
const row = (name: string | RegExp) =>
  within(screen.getByRole("row", { name, hidden: true }))
    .getAllByRole("cell", { hidden: true })
    .map((cell) => cell.textContent);

describe("steps of the axis", () => {
  it.each([
    [0, true, [0]],
    [1, true, [0, 1]],
    [3, true, [0, 1, 2, 3]],
    [7, true, [0, 2, 4, 6, 8]],
    [100, true, [0, 50, 100]],
    [3.1, false, [0, 1, 2, 3, 4]],
    [0.35, false, [0, 0.1, 0.2, 0.3, 0.4]],
  ])("up to %s", (highest, whole, expected) => {
    expect(steps(highest, whole)).toEqual(expected);
  });

  it("start at 0, end at or above the highest, and are at most six", () => {
    for (const highest of [2, 9, 11, 49, 51, 999, 1_234_567, 98_765_432]) {
      const all = steps(highest, true);
      expect(all[0]).toBe(0);
      expect(all.at(-1)).toBeGreaterThanOrEqual(highest);
      expect(all.length).toBeLessThanOrEqual(6);
      expect(all.every(Number.isInteger)).toBe(true);
    }
  });
});

describe("BarChart", () => {
  it("draws every bar from 0 to the same scale, the limit too", () => {
    render(spend(DAYS, CAP));
    // The axis ends at 20,000 rupees, the cap.
    expect(height("d14")).toBe("70%");
    expect(height("d7")).toBe("35%");
    expect(
      document.querySelector<HTMLElement>("[data-limit]")!.style.bottom,
    ).toBe("100%");
    expect(document.querySelector("[data-axis]")).toHaveTextContent(
      "₹20,000₹15,000₹10,000₹5,000₹0",
    );
  });

  it("shows a day without a number as a gap with its reason, and a real 0 as 0", () => {
    render(spend(DAYS, CAP));
    expect(slot("d3")).toHaveAttribute("data-value", "none");
    expect(height("d3")).toBeUndefined();
    expect(slot("d3")).toHaveTextContent("–");
    expect(slot("d3").title).toBe("3 Dec: Not read");
    expect(screen.getByText("Not read: 3 Dec")).toBeInTheDocument();
    expect(row("3 Dec Not read")).toEqual(["Not read"]);
    expect(height("d5")).toBe("0%");
    expect(row("5 Dec ₹0")).toEqual(["₹0"]);
  });

  it("counts the gaps when there are many", () => {
    render(
      spend(DAYS.map((d, i) => (i < 6 ? { ...d, value: null } : { ...d }))),
    );
    expect(screen.getByText("Not read: 6 of 14")).toBeInTheDocument();
  });

  it("marks what is still running", () => {
    render(spend(DAYS, CAP));
    expect(slot("d14").title).toBe("14 Dec, so far: ₹14,000");
    expect(slot("d14").querySelector(".bg-primary")).not.toBeNull();
    expect(slot("d13").querySelector(".bg-primary")).toBeNull();
    expect(row(/^14 Dec, so far/)).toEqual(["₹14,000"]);
  });

  it("says the picture in words and has every number in a table", () => {
    render(spend(DAYS, CAP));
    expect(
      screen.getByRole("img", {
        name: "Spend, last 14 days. 13 of 14 have a number. Highest: 14 Dec, so far, ₹14,000. Latest: 14 Dec, so far, ₹14,000. Daily cap: ₹20,000. The table has every number.",
      }),
    ).toBeInTheDocument();
    const table = screen.getByRole("table", {
      name: "Spend, last 14 days",
      hidden: true,
    });
    // The head, 14 days and the cap.
    expect(within(table).getAllByRole("row", { hidden: true })).toHaveLength(
      16,
    );
    expect(row("Daily cap ₹20,000")).toEqual(["₹20,000"]);
  });

  it("writes the number under each bar when there are few", () => {
    render(spend(DAYS.slice(0, 4)));
    expect(slot("d2")).toHaveTextContent("2 Dec₹2,000");
    expect(slot("d3")).toHaveTextContent("3 DecNot read");
    expect(document.querySelector("[data-axis]")).toBeNull();
  });

  it("draws nothing it cannot draw honestly", () => {
    const { rerender } = render(
      spend(DAYS.map((d) => ({ ...d, value: null }))),
    );
    expect(screen.getByText("There is no number to draw yet.")).toBeVisible();
    expect(screen.queryByRole("img")).toBeNull();
    expect(screen.getByText(/Show as a table/)).toBeInTheDocument();
    rerender(spend([{ key: "a", label: "1 Dec", value: -100 }]));
    expect(screen.getByText(/below zero/)).toBeVisible();
    expect(document.querySelector("details")!.open).toBe(true);
    rerender(spend([]));
    expect(document.querySelector("details")).toBeNull();
  });

  it("draws a chart of nothing but 0", () => {
    render(spend(DAYS.map((d) => ({ ...d, value: 0 }))));
    expect(height("d1")).toBe("0%");
    expect(document.querySelector("[data-axis]")).toHaveTextContent(/^₹0$/);
  });
});

const SERIES: ChartSeries[] = [
  { key: "agency", label: "Kiganto Agency", colour: "agency" },
  { key: "studio", label: "Kiganto Studio", colour: "studio" },
  {
    key: "ai_studio",
    label: "Kiganto AI",
    colour: "ai_studio",
    note: "₹1,000 a month",
  },
];
const MONTHS: StackedBar[] = [
  { key: "10", label: "October 2026", short: "Oct", parts: null },
  {
    key: "11",
    label: "November 2026",
    short: "Nov",
    parts: { agency: 300_000, studio: 100_000, ai_studio: null },
  },
  {
    key: "12",
    label: "December 2026",
    short: "Dec",
    parts: { agency: 600_000, studio: 0, ai_studio: 200_000 },
    now: true,
  },
];
const fees = (
  <StackedBarChart
    label="Monthly fees by branch"
    heads={["Month", "Total"]}
    series={SERIES}
    bars={MONTHS}
    format={(v) => formatRupees(v)}
  />
);

describe("StackedBarChart", () => {
  it("stacks the parts to their sum; a 0 takes no room", () => {
    render(fees);
    expect(height("12")).toBe("100%");
    expect(height("11")).toBe("50%");
    const parts = [
      ...slot("12").querySelectorAll<HTMLElement>("[data-part]"),
    ].map((p) => [p.dataset.part, p.style.flexGrow]);
    expect(parts).toEqual([
      ["agency", "75"],
      ["ai_studio", "25"],
    ]);
  });

  it("says when a part is not known, and never adds it as 0 in silence", () => {
    render(fees);
    expect(slot("10")).toHaveTextContent("OctNo data");
    expect(slot("11")).toHaveTextContent("Nov₹4,000*");
    expect(
      screen.getByText(/leave out a part that is not known/),
    ).toBeVisible();
    expect(slot("11").title).toBe(
      "November 2026: ₹4,000\nKiganto Agency: ₹3,000\nKiganto Studio: ₹1,000\nKiganto AI: No data",
    );
    expect(row(/^November/)).toEqual([
      "₹3,000",
      "₹1,000",
      "No data",
      "₹4,000, without Kiganto AI",
    ]);
    expect(row(/^December/)).toEqual(["₹6,000", "₹0", "₹2,000", "₹8,000"]);
  });

  it("names every colour", () => {
    render(fees);
    const caption = document.querySelector("figcaption")!;
    for (const s of SERIES) expect(caption).toHaveTextContent(s.label);
    expect(caption).toHaveTextContent("Kiganto AI ₹1,000 a month");
  });
});

it("both charts have names for everything, the table open", async () => {
  const { container } = render(
    <main>
      {spend(DAYS, CAP)}
      {fees}
    </main>,
  );
  for (const box of container.querySelectorAll("details")) box.open = true;
  expect(await axeFindings(container)).toEqual([]);
});
