import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import type { PastPeriod } from "../_lib/model";
import { KpiTrend } from "./KpiTrend";

afterEach(cleanup);
const period = (
  start: string,
  end: string,
  value: number | null,
  target: number | null = null,
): PastPeriod => ({
  start,
  end,
  num: null,
  den: null,
  value,
  target,
  complete: value !== null,
  failed: false,
});

it("keeps the number inside the picture when only the first period has one", () => {
  const { container } = render(
    <KpiTrend
      name="Rate"
      unit="pct"
      past={[
        period("2026-12-07", "2026-12-13", 75),
        period("2026-12-14", "2026-12-20", null),
      ]}
    />,
  );
  const number = [...container.querySelectorAll("text")].find(
    (t) => t.textContent === "75%",
  );
  expect(number).toHaveAttribute("text-anchor", "start");
});

it("draws the target of one period alone, and names the period it is from", () => {
  const { container } = render(
    <KpiTrend
      name="Rate"
      unit="pct"
      past={[
        period("2026-12-14", "2026-12-20", 75),
        period("2026-12-21", "2026-12-27", 50, 80),
      ]}
    />,
  );
  expect(container.querySelectorAll("svg line")).toHaveLength(2);
  expect(
    screen.getByText(/dashed line is the target, 80% in the period .*21 Dec/),
  ).toBeInTheDocument();
  expect(container.querySelectorAll("text")[0]).toHaveAttribute(
    "text-anchor",
    "end",
  );
});
