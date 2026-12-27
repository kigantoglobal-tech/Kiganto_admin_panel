import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import WeeklyPage from "./page";

const loadWeeklyBoard = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor("founder"),
}));
vi.mock("../_lib/data", () => ({
  loadWeeklyBoard: () => loadWeeklyBoard(),
  loadSummary: vi.fn(),
  loadSummaryFor: vi.fn(),
}));
vi.mock("../_components/WeeklySummaryForm", () => ({
  WeeklySummaryForm: () => null,
}));

afterEach(cleanup);

const row = (week_start: string, status: string) => ({
  department_id: "d1",
  department_name: "Studio",
  lead_id: "p1",
  lead_name: "Kabir",
  week_start,
  due_at: `${week_start}T05:30:00Z`,
  status,
  summary_id: null,
  submitted_at: null,
  is_late: null,
  can_write: false,
});

describe("the weekly summaries of the departments", () => {
  it("tells a week before the Team Lead opened the panel from a missing one", async () => {
    loadWeeklyBoard.mockResolvedValue([
      row("2026-01-19", "due"),
      row("2026-01-12", "missing"),
      row("2026-01-05", "not_due"),
      row("2025-12-29", "a status of tomorrow"),
    ]);
    render(await WeeklyPage({ searchParams: Promise.resolve({}) }));
    const words = [...document.querySelectorAll("td[data-status]")].map(
      (cell) => cell.textContent?.split(": ").pop(),
    );
    expect(words).toEqual([
      "Not due yet",
      "Summary not submitted",
      "Not due",
      "Summary not submitted",
    ]);
    expect(screen.getByRole("rowheader")).toHaveTextContent("Studio");
  });
});
