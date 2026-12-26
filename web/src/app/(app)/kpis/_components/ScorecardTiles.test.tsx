import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { KpiRow, Scope } from "../_lib/model";
import { kpiRow, UNMEASURED } from "../_lib/testing";
import { ScorecardTiles } from "./ScorecardTiles";

vi.mock("@/components/threads/KpiRemarkButton", () => ({
  KpiRemarkButton: ({ ownerId, label }: { ownerId: string; label: string }) => (
    <span data-testid="remark">{`${ownerId} ${label}`}</span>
  ),
}));
afterEach(cleanup);

const PERSON: Scope = { type: "person", id: "p" };
const MONEY: Partial<KpiRow> = {
  code: "FND-04",
  name: "Commercial pipeline",
  unit: "inr",
  actual: 55_000_000,
  numerator: 55_000_000,
  denominator: null,
};
const show = (over: Partial<KpiRow>, scope = PERSON, finished = false) =>
  render(
    <ScorecardTiles
      scorecard={{
        scope,
        name: "Asha Test",
        finished,
        tiles: [kpiRow(over)],
      }}
      pageKey="performance"
    />,
  );

describe("KPI tile", () => {
  it("shows money in rupees, value and target, not in paise", () => {
    show({ ...MONEY, target: 60_000_000 });
    expect(screen.getByText("₹5,50,000")).toBeInTheDocument();
    expect(screen.getByText(/Target at least ₹6,00,000/)).toBeInTheDocument();
    expect(screen.queryByText(/5,50,00,000/)).not.toBeInTheDocument();
    expect(screen.queryByText("Data incomplete")).not.toBeInTheDocument();
  });

  it("shows the period, the weight, 4 of 6, and tracking only", () => {
    show({ weight: 20, running: true });
    expect(screen.getByText("4 of 6")).toBeInTheDocument();
    expect(
      screen.getByText(/14 Dec.* to .*20 Dec.*still running/),
    ).toBeInTheDocument();
    expect(screen.getByText(/No target · weight 20/)).toBeInTheDocument();
    expect(screen.getByText("Tracking only")).toBeInTheDocument();
  });

  it("says when a value comes from incomplete data, and why", () => {
    show({ data_complete: false });
    expect(screen.getByText("4 of 6")).toBeInTheDocument();
    expect(screen.getByText("Data incomplete")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("How it is measured")).toBeInTheDocument();
    expect(screen.getByText(/Some records were left out/)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /What Company project health/ }),
    ).toHaveAttribute("href", "/kpis/FND-01/person/p");
  });

  it("says when the last run failed, with and without an older value", () => {
    const failed = {
      data_complete: false,
      breakdown: [{ by: "status", key: "not_calculated", num: 1 }],
    };
    show(failed);
    expect(screen.getByText("Could not be calculated")).toBeInTheDocument();
    show({ ...failed, actual: null });
    expect(screen.getAllByText("Could not be calculated")).toHaveLength(2);
  });

  it("tells nothing due, missing data and not measured yet apart", () => {
    const none = { actual: null, numerator: 0, denominator: 0 };
    show(none);
    expect(screen.getByText("Nothing due")).toBeInTheDocument();
    show({ ...none, data_complete: false });
    expect(screen.getByText("Data incomplete")).toBeInTheDocument();
    show(UNMEASURED);
    expect(screen.getByText("Not measured yet")).toBeInTheDocument();
    expect(screen.queryByText("0")).not.toBeInTheDocument();
  });

  it("of the last finished period leads to that period's page", () => {
    show({}, PERSON, true);
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/kpis/FND-01/person/p?period=finished",
    );
  });

  it("shows several numbers side by side, without a target, and says what can still change", () => {
    show({
      actual: null,
      numerator: null,
      denominator: 0,
      target: 5,
      breakdown: [
        { by: "status", key: "split_only", num: 1 },
        { by: "roas", key: "google", num: 1.5 },
        { by: "roas", key: "meta", num: 4 },
      ],
    });
    const tile = screen.getByRole("button", { expanded: false });
    expect(tile).toHaveTextContent(
      /Several numbers.*Google: roas 1\.5.*Meta: roas 4/,
    );
    expect(tile).toHaveTextContent("Not compared with a target");
    expect(tile).not.toHaveTextContent(/Nothing due|Target at least/);
    cleanup();
    show({
      cadence: "month",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      source: "earlier",
      role: "employee",
      breakdown: [{ by: "status", key: "still_open", num: 1 }],
    });
    expect(
      screen.getByText(/Can still change until .*31 Dec/),
    ).toBeInTheDocument();
    expect(screen.getByText("As Employee")).toBeInTheDocument();
  });

  it("says that a KPI is not shown to the viewer, and offers no remark or page", () => {
    show({ ...MONEY, ...UNMEASURED, hidden: true, active: null });
    expect(screen.getByText("Not shown to you")).toBeInTheDocument();
    expect(screen.queryByTestId("remark")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button"));
    expect(screen.getByText(/made of money/)).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("hangs the remark on the scorecard's owner; the company has none", () => {
    show({}, { type: "department", id: "d" });
    expect(screen.getByTestId("remark")).toHaveTextContent(
      "d Company project health · Asha Test",
    );
    cleanup();
    show({}, { type: "company", id: null });
    expect(screen.queryByTestId("remark")).not.toBeInTheDocument();
    expect(within(screen.getByRole("list")).getByText("4 of 6")).toBeVisible();
  });
});
