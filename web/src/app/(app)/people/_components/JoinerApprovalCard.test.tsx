import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { JoinerReview } from "./JoinerApproval.actions";
import { JoinerApprovalCard, reviewRows } from "./JoinerApprovalCard";

const loadJoinerReview = vi.fn();
const decideJoinerSetup = vi.fn();
vi.mock("./JoinerApproval.actions", () => ({
  loadJoinerReview: (input: unknown) => loadJoinerReview(input),
  decideJoinerSetup: (input: unknown) => decideJoinerSetup(input),
}));

// Fictional (G-13).
const ID = "f9100000-0000-4000-8000-000000000001";
const REVIEW: JoinerReview = {
  id: ID,
  version: "2026-12-24T05:00:00.123456+00:00",
  status: "submitted",
  fullName: "New Lead",
  displayName: "New L.",
  workEmail: "new.lead@kigantoglobal.test",
  role: "team_lead",
  department: "Social media",
  unit: "Agency",
  manager: "Chitra T.",
  joiningOn: "2027-01-04",
  designation: "Social media lead",
  employeeCode: null,
  employmentType: "full_time",
  location: "Pune",
  workPhone: null,
  probationEndsOn: null,
  workingDays: [1, 2, 3, 4, 5],
  dailyUpdateRequired: true,
  capacityPointsPerWeek: 12,
  tools: ["Laptop"],
  policies: ["Code of conduct"],
  introMeetingAt: null,
  buddy: null,
  welcomeNote: null,
  requests: [
    {
      label: "Lead of Social media",
      approverName: "Bharat T.",
      withSheet: true,
    },
  ],
  problems: [],
  warnings: [],
  submittedAt: "2026-12-24T05:00:00Z",
  submittedBy: "Kavya T.",
  approverName: "Bharat T.",
  onBehalfOfName: null,
  decidedAt: null,
  decisionNote: null,
  personId: null,
  canDecide: true,
};

beforeEach(() => {
  loadJoinerReview.mockReset();
  decideJoinerSetup.mockReset();
});
afterEach(cleanup);

async function renderCard(review: JoinerReview | null, message = "") {
  loadJoinerReview.mockResolvedValue(
    review ? { ok: true, review } : { ok: false, message },
  );
  const onDecided = vi.fn();
  await act(async () => {
    render(<JoinerApprovalCard setupId={ID} onDecided={onDecided} />);
  });
  return onDecided;
}

describe("JoinerApprovalCard (H-1, approval first)", () => {
  it("shows the whole sheet, but never the private step", async () => {
    await renderCard(REVIEW);
    expect(loadJoinerReview).toHaveBeenCalledWith(ID);
    expect(screen.getByText("New Lead, Team Lead")).toBeTruthy();
    expect(screen.getByText("Chitra T.")).toBeTruthy();
    expect(
      screen.getByText("Lead of Social media (approved with this sheet)"),
    ).toBeTruthy();
    expect(screen.getByText("HR adds them after your approval")).toBeTruthy();
    const terms = reviewRows(REVIEW).map(([t]) => t);
    expect(terms).toContain("Working days");
    expect(terms).not.toContain("Personal phone");
  });

  it("approves, which creates the person", async () => {
    decideJoinerSetup.mockResolvedValue({ ok: true, outcome: "created" });
    const onDecided = await renderCard(REVIEW);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Approve and create" }),
      );
    });
    expect(decideJoinerSetup).toHaveBeenCalledWith({
      id: ID,
      seen: REVIEW.version,
      approve: true,
    });
    expect(onDecided).toHaveBeenCalledWith("created");
    expect(screen.getByRole("status").textContent).toMatch(
      /^Approved: New Lead is in Kiganto OS/,
    );
  });

  it("asks for a note before a decline", async () => {
    decideJoinerSetup.mockResolvedValue({ ok: true, outcome: "declined" });
    await renderCard(REVIEW);
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    const confirm = screen.getByRole("button", { name: "Decline" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Why are you declining/), {
      target: { value: "Check the joining date" },
    });
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(decideJoinerSetup).toHaveBeenCalledWith({
      id: ID,
      seen: REVIEW.version,
      approve: false,
      note: "Check the joining date",
    });
  });

  it("keeps Approve off while a check is red, and shows it", async () => {
    await renderCard({ ...REVIEW, problems: ["Pick a manager"] });
    expect(
      (
        screen.getByRole("button", {
          name: "Approve and create",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      screen.getByText("Blocks the approval: Pick a manager"),
    ).toBeTruthy();
  });

  it("gives no buttons to someone who is not its approver", async () => {
    await renderCard({ ...REVIEW, canDecide: false });
    expect(
      screen.queryByRole("button", { name: "Approve and create" }),
    ).toBeNull();
    expect(screen.getByText(/^Waiting on Bharat T\./)).toBeTruthy();
  });

  it("tells a delegate whom they cover", async () => {
    await renderCard({ ...REVIEW, onBehalfOfName: "Bharat T." });
    expect(screen.getByText(/You cover Bharat T\./)).toBeTruthy();
  });

  it("says when the sheet is not shared", async () => {
    await renderCard(
      null,
      "This joiner sheet is not shared with you, or it does not exist.",
    );
    expect(screen.getByRole("status").textContent).toBe(
      "This joiner sheet is not shared with you, or it does not exist.",
    );
  });

  it("a sheet sent again meanwhile takes the place of the one that was read, and only that is decided then", async () => {
    await renderCard(REVIEW);
    const newer = {
      ...REVIEW,
      version: "2026-12-24T07:00:00.654321+00:00",
      manager: "Omar T.",
    };
    decideJoinerSetup.mockResolvedValueOnce({
      ok: false,
      message: "This sheet was changed after you opened it.",
      review: newer,
    });
    const approve = () =>
      act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Approve and create" }),
        );
      });
    await approve();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This sheet was changed after you opened it.",
    );
    expect(screen.getByRole("alert")).toHaveFocus();
    expect(screen.getByText("Omar T.")).toBeTruthy();
    expect(screen.queryByText("Chitra T.")).toBeNull();
    decideJoinerSetup.mockResolvedValue({ ok: true, outcome: "created" });
    await approve();
    expect(decideJoinerSetup).toHaveBeenLastCalledWith({
      id: ID,
      seen: newer.version,
      approve: true,
    });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("one that no longer waits is shown without a decision", async () => {
    await renderCard(REVIEW);
    decideJoinerSetup.mockResolvedValue({
      ok: false,
      message: "This sheet was changed after you opened it.",
      review: {
        ...REVIEW,
        version: "v2",
        status: "cancelled",
        canDecide: false,
      },
    });
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Approve and create" }),
      );
    });
    expect(screen.getByText("HR cancelled this joiner sheet.")).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });
});
