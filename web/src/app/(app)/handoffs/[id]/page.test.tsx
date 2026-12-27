import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import HandoffPage from "./page";

const ID = "e2e58000-0000-4000-8000-000000000009";
const loadHandoff = vi.hoisted(() => vi.fn());
vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
vi.mock("@/app/(app)/tasks/_components/HandoffData", () => ({
  loadHandoff,
  loadHandoffTaskStart: async () => null,
  handoffLabel: () => "Studio to Performance ads",
  handoffState: () => ({ nextOwner: "Performance ads" }),
}));
vi.mock("@/app/(app)/tasks/_components/HandoffForms", () => ({
  HandoffMoveForm: () => null,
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
