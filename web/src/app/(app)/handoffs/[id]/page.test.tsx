import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HandoffPage from "./page";

const ID = "e2e58000-0000-4000-8000-000000000009";
const loadHandoff = vi.hoisted(() => vi.fn());
const mayEndRequest = vi.hoisted(() => vi.fn(async () => false));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
vi.mock("@/app/(app)/tasks/_components/HandoffData", async (original) => ({
  ...(await original<object>()),
  loadHandoff,
  mayEndRequest,
  loadHandoffTaskStart: async () => null,
  handoffLabel: () => "Studio to Performance ads",
  handoffState: () => ({ nextOwner: "Performance ads" }),
}));
vi.mock("@/app/(app)/tasks/_components/HandoffForms", () => ({
  EndRequestForm: () => <p>No longer needed?</p>,
  HandoffMoveForm: () => <p>Move it</p>,
  HandoffTaskForm: () => null,
}));
vi.mock("@/app/(app)/tasks/_components/HandoffList", () => ({
  HandoffBadges: () => null,
  HandoffDue: () => null,
}));
vi.mock("@/app/(app)/decisions/_lib/registers", async (original) => ({
  ...(await original<object>()),
  loadRecordAlerts: async () => new Map(),
}));

afterEach(cleanup);

// P3-T08 S-2: an old handoff must not carry changed files in silence.
it.each([
  ["delivered", true, "Snack box shoot"],
  ["changes", null, "Snack box shoot (opened again, so its files may change)"],
  [
    "delivered",
    null,
    "Snack box shoot (nobody has checked its files as they are now)",
  ],
])("a Studio item at %s, checked %s", async (stage, handover_ok, text) => {
  loadHandoff.mockResolvedValue({
    id: ID,
    status: "accepted",
    due_on: "2027-03-01",
    created_at: "2027-02-01T05:00:00Z",
    accepted_at: null,
    notes_complete: null,
    decline_reason: null,
    brand: null,
    task: null,
    requested_by: null,
    accepted_by: null,
    studio_item_id: ID,
    studio_item: { id: ID, title: "Snack box shoot", stage, handover_ok },
  });
  render(await HandoffPage({ params: Promise.resolve({ id: ID }) }));
  expect(
    screen.getByRole("link", { name: "Snack box shoot" }).closest("dd"),
  ).toHaveTextContent(new RegExp(`^${text.replace(/[()]/g, "\\$&")}$`));
});

it("a request for a new ad names it, and is closed at Studio with the ad", async () => {
  const show = async (status: string, name: string | null) => {
    cleanup();
    loadHandoff.mockResolvedValue({
      id: ID,
      status,
      due_on: "2027-03-01",
      created_at: "2027-02-01T05:00:00Z",
      ad: { id: "ad1", name },
      brand: null,
      task: null,
    });
    render(await HandoffPage({ params: Promise.resolve({ id: ID }) }));
  };
  await show("requested", "Soup reel");
  expect(screen.getByText(/^Replace the ad Soup reel\. Asked by/)).toBeTruthy();
  expect(screen.getByText("Soup reel")).toBeTruthy();
  expect(screen.getByText("Move it")).toBeTruthy();
  expect(screen.queryByText("No longer needed?")).toBeNull();
  mayEndRequest.mockResolvedValue(true);
  await show("accepted", null);
  // The way out when the ad was stopped, for who is on a side of it.
  expect(screen.getByText("No longer needed?")).toBeTruthy();
  expect(screen.getByText(/^Replace an ad\. Asked by/)).toBeTruthy();
  expect(screen.queryByText("Move it")).toBeNull();
  expect(
    screen.getByRole("link", { name: /replacement requests/ }),
  ).toHaveAttribute("href", "/studio#studio-replacements");
  // Closed: nothing more to do.
  await show("declined", "Soup reel");
  expect(screen.queryByText("No longer needed?")).toBeNull();
});
