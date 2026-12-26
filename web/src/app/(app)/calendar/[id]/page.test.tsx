import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { meetingErrorMessage } from "../_lib/schema";
import MeetingPage from "./page";

const ID = "40700000-0000-4000-8000-000000000030";
const CANDIDATE = "40700000-0000-4000-8000-000000000010";
const candidate = vi.hoisted(() => vi.fn());
const meeting = vi.hoisted(() => vi.fn());
vi.mock("@/app/(app)/hiring/_lib/data", () => ({
  loadInterviewCandidate: candidate,
}));
vi.mock("../_lib/data", async (original) => ({
  ...(await original<typeof import("../_lib/data")>()),
  loadMeeting: meeting,
  loadCalendarStatus: async () => ({ connected: false, lastOkAt: null }),
  loadOpportunityOptions: async () => [],
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor("talent"),
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/app/(app)/tasks/_lib/data", () => ({
  loadFormOptions: async () => ({ people: [], brands: [] }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const row = {
  id: ID,
  kind: "interview",
  title: "Interview: Editor",
  starts_at: "2027-01-08T05:30:00Z",
  ends_at: "2027-01-08T06:00:00Z",
  status: "scheduled",
  location: null,
  meet_url: null,
  gcal_synced_at: null,
  gcal_error: null,
  organizer: { id: meFor("talent").person.id, name: "Asha Test" },
  brand: null,
  brand_id: null,
  participants: [],
  agenda: null,
  outcome: null,
  conflict_reason: null,
  opportunity: null,
  opportunity_id: null,
  project_id: null,
  guests: [],
};
afterEach(cleanup);
const show = async () =>
  render(await MeetingPage({ params: Promise.resolve({ id: ID }) }));

it("an interview leads to the candidate, and says who reads its place", async () => {
  meeting.mockResolvedValue(row);
  candidate.mockResolvedValue(CANDIDATE);
  await show();
  const link = screen.getByRole("link", {
    name: "Open the candidate and feedback",
  });
  expect(link).toHaveAttribute("href", `/hiring/candidates/${CANDIDATE}`);
  expect(link.parentElement?.textContent).toBe(
    "Interview · Open the candidate and feedback",
  );
  expect(screen.getByText(/do not name the candidate there/)).toBeVisible();
});

it("whoever may not see the candidate gets neither", async () => {
  meeting.mockResolvedValue(row);
  candidate.mockResolvedValue(null);
  await show();
  expect(screen.queryByText(/candidate/)).toBeNull();
});

it("a refused place says why, without repeating it", () => {
  expect(
    meetingErrorMessage({
      code: "22023",
      message:
        "Place: do not name the candidate here; people who may not see them read it",
    }),
  ).toBe(
    "Do not name the candidate in the place or the reason: people who may not see them read it.",
  );
});
