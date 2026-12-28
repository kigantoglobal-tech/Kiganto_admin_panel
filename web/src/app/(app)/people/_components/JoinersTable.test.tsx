import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { JoinerRow } from "./JoinersTable.data";
import { joinerStatus } from "./JoinersTable.data";
import { countedItems } from "./JoinerSetupPanel.schema";
import { daysUntil, joiningSoon, JoinersTable } from "./JoinersTable";

vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <span data-badge="">{label}</span>
  ),
}));
afterEach(cleanup);

// Fictional (G-13).
const DEPT = "c1000000-0000-4000-8000-000000000001";
const DRAFT: JoinerRow = {
  id: "f9100000-0000-4000-8000-000000000001",
  name: "Soon Joiner",
  role: "employee",
  departmentId: DEPT,
  joiningOn: "2026-12-26",
  status: "draft",
  step: 3,
  personId: null,
  checklist: null,
  steps: null,
  approvals: null,
};
const CREATED: JoinerRow = {
  ...DRAFT,
  id: "f9100000-0000-4000-8000-000000000002",
  name: "New Lead",
  role: "team_lead",
  joiningOn: "2027-01-04",
  status: "created",
  personId: "p-new",
  checklist: {
    done: 1,
    total: 5,
    next: "Access: Laptop",
    nextOwner: "Admin T.",
  },
  steps: { done: 0, total: 9 },
  approvals: { pending: 1, approver: "Bharat T." },
};

describe("JoinersTable helpers", () => {
  it("counts days to joining and marks a draft that joins within 2 days", () => {
    expect(daysUntil("2026-12-26", "2026-12-24")).toBe(2);
    expect(daysUntil(null, "2026-12-24")).toBeNull();
    expect(joiningSoon(DRAFT, "2026-12-24")).toBe(true);
    expect(joiningSoon(DRAFT, "2026-12-23")).toBe(false);
    expect(joiningSoon({ ...DRAFT, status: "created" }, "2026-12-24")).toBe(
      false,
    );
    expect(joiningSoon({ ...DRAFT, status: "submitted" }, "2026-12-24")).toBe(
      true,
    );
  });

  it("leaves out the items a role change made unnecessary (R2-1)", () => {
    expect(
      countedItems([
        { item: "Access: Laptop" },
        { item: "Not needed after the role change: Set as department lead" },
      ]).map((i) => i.item),
    ).toEqual(["Access: Laptop"]);
  });

  it("reads the status from the sheet and the person", () => {
    expect(joinerStatus("draft", undefined)).toBe("draft");
    expect(joinerStatus("submitted", undefined)).toBe("submitted");
    const p = { first_sign_in_at: null, setup_completed_at: null };
    expect(joinerStatus("created", p)).toBe("created");
    expect(joinerStatus("created", { ...p, first_sign_in_at: "x" })).toBe(
      "signed_in",
    );
    expect(
      joinerStatus("created", {
        first_sign_in_at: "x",
        setup_completed_at: "y",
      }),
    ).toBe("set_up");
  });
});

describe("JoinersTable", () => {
  it("lists the joiners with their progress and opens the panel from a row", () => {
    render(
      <JoinersTable
        rows={[DRAFT, CREATED]}
        departments={[{ id: DEPT, name: "Social media" }]}
        today="2026-12-24"
        selectedId={CREATED.id}
      />,
    );
    expect(screen.getByRole("table", { name: "Joiners" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Soon Joiner" }).getAttribute("href"),
    ).toBe(`/people?joiner=${DRAFT.id}`);
    expect(screen.getByText("Still a draft")).toBeTruthy();
    expect(screen.getByText("Next: Access: Laptop (Admin T.)")).toBeTruthy();
    expect(screen.getByText("1 waiting on Bharat T.")).toBeTruthy();
    // Where the draft stands, instead of a checklist it does not have yet.
    expect(screen.getByText("Step 3 of 7")).toBeTruthy();
    expect(screen.getAllByText("After Create").length).toBe(2);
    // A sheet that was sent is no draft any more.
    cleanup();
    render(
      <JoinersTable
        rows={[{ ...DRAFT, status: "submitted" }]}
        departments={[]}
        today="2026-12-24"
        selectedId={null}
      />,
    );
    expect(screen.queryByText("Still a draft")).toBeNull();
    expect(screen.getByText("Not approved yet")).toBeTruthy();
    cleanup();
    render(
      <JoinersTable
        rows={[DRAFT, CREATED]}
        departments={[]}
        today="2026-12-24"
        selectedId={null}
      />,
    );
    // Panel only (P1-T25): no Google Sheet column.
    expect(screen.queryByText(/google sheet/i)).toBeNull();
    // A thread badge on the person once they exist (G-15).
    expect(document.querySelectorAll("[data-badge]").length).toBe(1);
  });

  it("says how many finished joiners are left out (P5-T01 L-6)", () => {
    const table = (rows: JoinerRow[], finished: number) => {
      cleanup();
      render(
        <JoinersTable
          rows={rows}
          finished={finished}
          departments={[]}
          today="2026-12-24"
          selectedId={null}
        />,
      );
    };
    table([DRAFT], 2);
    expect(
      screen.getByText(
        "2 joiners have finished everything and started over 30 days ago: they are in the Employee master.",
      ),
    ).toBeTruthy();
    table([DRAFT], 0);
    expect(screen.queryByText(/finished everything/)).toBeNull();
    table([], 1);
    expect(screen.getByText("No open joiners")).toBeTruthy();
    expect(screen.getByText(/1 joiner has finished everything/)).toBeTruthy();
  });

  it("says so when there are no joiners", () => {
    render(
      <JoinersTable
        rows={[]}
        departments={[]}
        today="2026-12-24"
        selectedId={null}
      />,
    );
    expect(screen.getByText("No joiners yet")).toBeTruthy();
  });
});
