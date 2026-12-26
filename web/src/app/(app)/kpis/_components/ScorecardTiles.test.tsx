import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ScorecardTile } from "./scorecard-data";
import { ScorecardTiles } from "./ScorecardTiles";

vi.mock("@/components/threads/KpiRemarkButton", () => ({
  KpiRemarkButton: () => null,
}));

const tile = (over: Partial<ScorecardTile>): ScorecardTile => ({
  code: "FND-04",
  name: "Commercial pipeline",
  formula: "Open deals",
  unit: "inr",
  cadence: "week",
  actual: 55_000_000,
  target: null,
  complete: true,
  ...over,
});
afterEach(cleanup);

const show = (over: Partial<ScorecardTile>) =>
  render(
    <ScorecardTiles
      scorecard={{
        person: { id: "p", name: "Asha Test", role: "founder" },
        tiles: [tile(over)],
      }}
      pageKey="performance"
    />,
  );

describe("KPI tile (P4-T01 review M-4)", () => {
  it("shows money in rupees, value and target, not in paise", () => {
    show({ target: 60_000_000 });
    expect(screen.getByText("₹5,50,000")).toBeInTheDocument();
    expect(screen.getByText(/target ₹6,00,000/)).toBeInTheDocument();
    expect(screen.queryByText(/5,50,00,000/)).not.toBeInTheDocument();
    expect(screen.queryByText("data incomplete")).not.toBeInTheDocument();
  });

  it("says when a value comes from incomplete data (G-10)", () => {
    show({ complete: false });
    expect(screen.getByText("₹5,50,000")).toBeInTheDocument();
    expect(screen.getByText("data incomplete")).toBeInTheDocument();
  });

  it("says when the last run failed, with and without an older value", () => {
    show({ complete: false, failed: true });
    expect(screen.getByText("could not be calculated")).toBeInTheDocument();
    show({ code: "OPS-06", complete: false, failed: true, actual: null });
    expect(screen.getAllByText("could not be calculated")).toHaveLength(2);
  });

  it("tells nothing due from missing data", () => {
    show({ unit: "pct", actual: null, complete: true });
    expect(screen.getByText("nothing due")).toBeInTheDocument();
    show({ code: "FND-02", unit: "pct", actual: null, complete: false });
    expect(screen.getByText("data incomplete")).toBeInTheDocument();
  });
});
