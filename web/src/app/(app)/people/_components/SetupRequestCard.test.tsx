import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SetupRequestView } from "./SetupRequestCard.actions";
import { SetupRequestCard } from "./SetupRequestCard";

const loadSetupRequest = vi.fn();
const decideSetupRequest = vi.fn();
vi.mock("./SetupRequestCard.actions", () => ({
  loadSetupRequest: (input: unknown) => loadSetupRequest(input),
  decideSetupRequest: (input: unknown) => decideSetupRequest(input),
}));

// Fictional (G-13).
const ID = "f9200000-0000-4000-8000-000000000001";
const REQUEST: SetupRequestView = {
  id: ID,
  joinerName: "New Lead",
  joiningOn: "2027-01-04",
  role: "team_lead",
  ask: "Make them the department lead",
  scopeName: "Social media",
  current: "Lead T. is the Social media lead today",
  note: null,
  askedBy: null,
  approverName: "Bharat T.",
  onBehalfOfName: null,
  status: "pending",
  decidedAt: null,
  decisionNote: null,
  canDecide: true,
};

it("somebody becoming HR: what they are now, who asked and what it gives", async () => {
  await renderCard({
    ...REQUEST,
    joinerName: "Jai T.",
    role: "employee",
    ask: "New role",
    scopeName: "HR",
    current:
      "Their role is Employee until the Founder approves, and they sign in as jai@kigantoglobal.test",
    askedBy: "Bharat T.",
  });
  expect(await screen.findByText("New role: HR")).toBeInTheDocument();
  expect(
    screen.getByText(/they sign in as jai@kigantoglobal.test/),
  ).toBeVisible();
  expect(document.querySelector("[data-asked-by]")).toHaveTextContent(
    "Bharat T. asked for it. Approving gives them HR's rights at once",
  );
  expect(screen.getByRole("button", { name: "Approve" })).toBeVisible();
});

beforeEach(() => {
  loadSetupRequest.mockReset();
  decideSetupRequest.mockReset();
});
afterEach(cleanup);

async function renderCard(request: SetupRequestView | null, message = "") {
  loadSetupRequest.mockResolvedValue(
    request ? { ok: true, request } : { ok: false, message },
  );
  const onDecided = vi.fn();
  await act(async () => {
    render(<SetupRequestCard requestId={ID} onDecided={onDecided} />);
  });
  return onDecided;
}

describe("SetupRequestCard", () => {
  it("shows what is asked and what is true today", async () => {
    await renderCard(REQUEST);
    expect(loadSetupRequest).toHaveBeenCalledWith(ID);
    expect(
      screen.getByText("Make them the department lead: Social media"),
    ).toBeTruthy();
    expect(
      screen.getByText("Lead T. is the Social media lead today."),
    ).toBeTruthy();
  });

  it("approves at once", async () => {
    decideSetupRequest.mockResolvedValue({ ok: true, status: "approved" });
    const onDecided = await renderCard(REQUEST);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    });
    expect(decideSetupRequest).toHaveBeenCalledWith({ id: ID, approve: true });
    expect(onDecided).toHaveBeenCalledWith("approved");
    expect(screen.getByRole("status").textContent).toMatch(/^Approved/);
  });

  it("asks for a note before a decline", async () => {
    decideSetupRequest.mockResolvedValue({ ok: true, status: "declined" });
    await renderCard(REQUEST);
    fireEvent.click(screen.getByRole("button", { name: "Decline" }));
    const confirm = screen.getByRole("button", { name: "Decline" });
    expect((confirm as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Why are you declining?"), {
      target: { value: "Not this month" },
    });
    await act(async () => {
      fireEvent.click(confirm);
    });
    expect(decideSetupRequest).toHaveBeenCalledWith({
      id: ID,
      approve: false,
      note: "Not this month",
    });
  });

  it("shows the database's refusal and keeps the card", async () => {
    decideSetupRequest.mockResolvedValue({
      ok: false,
      message: "This request was already decided",
    });
    await renderCard(REQUEST);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    });
    expect(screen.getByRole("alert").textContent).toBe(
      "This request was already decided",
    );
  });

  it("tells a delegate whom they decide for (QA D-1)", async () => {
    await renderCard({ ...REQUEST, onBehalfOfName: "Harish T." });
    expect(screen.getByText("For Harish T., whom you cover.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("shows a withdrawn request as withdrawn (QA L-6)", async () => {
    await renderCard({ ...REQUEST, status: "withdrawn", canDecide: false });
    expect(screen.getByRole("status").textContent).toMatch(/^Withdrawn/);
  });

  it("only the approver gets the buttons", async () => {
    await renderCard({ ...REQUEST, canDecide: false });
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.getByText(/Waiting on Bharat T./)).toBeTruthy();
  });

  it("says when the request is not shared", async () => {
    await renderCard(
      null,
      "This request is not shared with you, or it does not exist.",
    );
    expect(screen.getByRole("status").textContent).toBe(
      "This request is not shared with you, or it does not exist.",
    );
  });
});
