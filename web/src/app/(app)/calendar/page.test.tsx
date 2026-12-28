import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { addDays, istToday, mondayOf } from "@/app/(app)/updates/_lib/dates";
import { meFor } from "@/components/layout/testing";
import CalendarPage from "./page";

const loadTeamAway = vi.hoisted(() => vi.fn());
const loadWeek = vi.hoisted(() => vi.fn());
const who = vi.hoisted(() => ({ role: "employee" as "employee" | "founder" }));
vi.mock("./_lib/data", async (original) => ({
  ...(await original<typeof import("./_lib/data")>()),
  loadWeek,
  loadCalendarStatus: async () => null,
  loadTeamAway,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => (
    <p data-page-remarks={pageKey} />
  ),
}));
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor(who.role, "social_media"),
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));

beforeEach(() => {
  who.role = "employee";
  loadTeamAway.mockReset();
  loadWeek.mockReset().mockResolvedValue([]);
});
afterEach(cleanup);

const open = async (week: string) =>
  render(await CalendarPage({ searchParams: Promise.resolve({ week }) }));
const NOTE = "Who was away is shown for about the last month only.";
const OLDEST = mondayOf(addDays(istToday(), -31));

it("shows who is away in a week the database still answers for", async () => {
  loadTeamAway.mockResolvedValue([
    {
      person_id: "p1",
      person_name: "Isha T.",
      from_date: OLDEST,
      to_date: OLDEST,
    },
  ]);
  const { container } = await open(OLDEST);
  expect(
    container.querySelector("[data-page-remarks=calendar]"),
  ).not.toBeNull();
  expect(loadTeamAway).toHaveBeenCalledWith(OLDEST);
  expect(screen.getByText("Isha T.", { exact: false })).toBeVisible();
  expect(screen.queryByText(NOTE)).toBeNull();
});

it("an older week says so instead of looking as if everyone was there", async () => {
  await open(addDays(OLDEST, -7));
  expect(loadTeamAway).not.toHaveBeenCalled();
  expect(screen.getByText(NOTE)).toBeVisible();
});

it("a failed read is said", async () => {
  loadTeamAway.mockResolvedValue(null);
  await open(mondayOf(istToday()));
  expect(
    screen.getByText("Who is away this week could not be loaded."),
  ).toBeVisible();
});

it("the Founder starts on every meeting and can go to their own; an employee has only their own", async () => {
  loadTeamAway.mockResolvedValue([]);
  const week = mondayOf(istToday());
  await open(week);
  expect(loadWeek).toHaveBeenLastCalledWith("mine", week);
  expect(
    screen.queryByRole("navigation", { name: "Which meetings" }),
  ).toBeNull();
  cleanup();
  who.role = "founder";
  await open(week);
  expect(loadWeek).toHaveBeenLastCalledWith("team", week);
  expect(screen.getByRole("link", { name: "Every meeting" })).toHaveAttribute(
    "href",
    "/calendar",
  );
  expect(screen.getByRole("link", { name: "My meetings" })).toHaveAttribute(
    "href",
    "/calendar?view=mine",
  );
});
