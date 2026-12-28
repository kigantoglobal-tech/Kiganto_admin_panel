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

const tile = () => screen.getByRole("button", { name: /Company project/ });
/** What the window of the one tile says. */
const opened = (name: RegExp = /Company project/) => {
  fireEvent.click(screen.getByRole("button", { name }));
  return screen.getByRole("dialog");
};

describe("KPI tile", () => {
  it("shows money in rupees, value and target, not in paise", () => {
    show({ ...MONEY, target: 60_000_000 });
    expect(screen.getByText("₹5,50,000")).toBeInTheDocument();
    expect(screen.queryByText(/5,50,00,000/)).not.toBeInTheDocument();
    expect(screen.queryByText("Data incomplete")).not.toBeInTheDocument();
    expect(opened(/Commercial/)).toHaveTextContent(/Target at least ₹6,00,000/);
  });

  it("has the name, how often it is looked at, the number and what it is made of; the rest is in the window", () => {
    show({
      weight: 20,
      running: true,
      cadence_text: "Weekly / monthly",
      breakdown: [
        { by: "health", key: "green", num: 4 },
        { by: "health", key: "amber", num: 0 },
        { by: "health", key: "red", num: 2 },
      ],
    });
    expect(tile()).toHaveTextContent(
      "Company project healthWeekly4 of 64 green · 2 redLive",
    );
    expect(tile()).not.toHaveTextContent(/FND-01|Tracking only|weight/);
    const window = opened();
    expect(window).toHaveTextContent(/14 Dec.* to .*20 Dec.*still running/);
    expect(window).toHaveTextContent(/No target · weight 20 · FND-01/);
    expect(window).toHaveTextContent("Tracking only");
    expect(window).toHaveTextContent("Weekly / monthly");
    expect(window).toHaveTextContent("Project and milestone records");
  });

  it("draws a bar for a percentage only, with the parts of it below", () => {
    const { container } = show({
      unit: "pct",
      actual: 75,
      numerator: 3,
      denominator: 4,
    });
    expect(tile()).toHaveTextContent("75%3 of 4Final");
    expect(container.querySelector("[style]")).toHaveStyle({ width: "75%" });
    cleanup();
    const count = show({}).container;
    expect(count.querySelector("[style]")?.parentElement).toHaveClass(
      "invisible",
    );
  });

  it("marks a KPI that counts and misses its target, and not one that reaches it", () => {
    show({ active: true, target: 5 });
    expect(screen.getByText("Below target")).toBeInTheDocument();
    cleanup();
    show({ active: true, target: 3 });
    expect(screen.queryByText("On target")).not.toBeInTheDocument();
    expect(opened()).toHaveTextContent("On target");
  });

  it("says when a value comes from incomplete data, and why", () => {
    show({ data_complete: false });
    expect(screen.getByText("4 of 6")).toBeInTheDocument();
    expect(screen.getByText("Data incomplete")).toBeInTheDocument();
    const window = opened();
    expect(window).toHaveTextContent("How it is measured");
    expect(window).toHaveTextContent(/Some records were left out/);
    expect(
      within(window).getByRole("link", { name: /What Company project health/ }),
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
    expect(within(opened()).getByRole("link")).toHaveAttribute(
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
    expect(tile()).toHaveTextContent(/Google: roas 1\.5.*Meta: roas 4/);
    expect(tile()).not.toHaveTextContent(/Nothing due|Target at least/);
    expect(opened()).toHaveTextContent("Not compared with a target");
    cleanup();
    show({
      cadence: "month",
      period_start: "2026-11-01",
      period_end: "2026-11-30",
      source: "earlier",
      role: "employee",
      breakdown: [{ by: "status", key: "still_open", num: 1 }],
    });
    expect(screen.getByText("As Employee")).toBeInTheDocument();
    expect(opened()).toHaveTextContent(/Can still change until .*31 Dec/);
  });

  it("says that a KPI is not shown to the viewer, and offers no remark or page", () => {
    show({ ...MONEY, ...UNMEASURED, hidden: true, active: null });
    expect(screen.getByText("Not shown to you")).toBeInTheDocument();
    expect(screen.queryByTestId("remark")).not.toBeInTheDocument();
    const window = opened(/Commercial/);
    expect(window).toHaveTextContent(/made of money/);
    expect(within(window).queryByRole("link")).not.toBeInTheDocument();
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

describe("the tiles of a scorecard", () => {
  const card = (tiles: KpiRow[], groups = false) =>
    render(
      <ScorecardTiles
        scorecard={{ scope: PERSON, name: "Asha Test", finished: false, tiles }}
        pageKey="performance"
        groups={groups}
      />,
    );

  it("end with how many targets are agreed, of those shown to the viewer", () => {
    card([
      kpiRow({ code: "A", target: 5 }),
      kpiRow({ code: "B" }),
      kpiRow({ code: "C", ...UNMEASURED, hidden: true }),
    ]);
    const last = screen.getAllByRole("listitem").at(-1)!;
    expect(last).toHaveTextContent(
      "Targets agreedSetup1 of 2Set once baselines are confirmed",
    );
    expect(document.querySelectorAll("[data-kpi-tile]")).toHaveLength(3);
  });

  it("stand under the role and the department when asked", () => {
    card(
      [
        kpiRow({ code: "TL-01", role: "team_lead" }),
        kpiRow({
          code: "SEO-01",
          role: "team_lead",
          department_code: "seo",
          source: "department",
        }),
        kpiRow({ code: "EMP-01", role: "employee", source: "earlier" }),
      ],
      true,
    );
    expect(
      screen.getAllByRole("heading").map((heading) => heading.textContent),
    ).toEqual([
      "Team Lead scorecard",
      "SEO department KPIs",
      "From an earlier role",
    ]);
  });
});
