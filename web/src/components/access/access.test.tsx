import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaidArea } from "@/components/forms/SaidArea";
import {
  type AccessRequestRow,
  AccessRequestList,
  sectionOf,
} from "./AccessRequestList";
import { messageFor } from "./messages";
import { RequestAccessForm } from "./RequestAccessForm";
import { focusedRequest, noAccessHref, requestedScope } from "./scope";

const requestAccess = vi.fn();
const withdrawRequest = vi.fn();
const decideRequest = vi.fn();
const revokeGrant = vi.fn();
vi.mock("./actions", () => ({
  requestAccess: (input: unknown) => requestAccess(input),
  withdrawRequest: (id: unknown) => withdrawRequest(id),
  decideRequest: (input: unknown) => decideRequest(input),
  revokeGrant: (input: unknown) => revokeGrant(input),
}));
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

beforeEach(() => {
  for (const fn of [
    requestAccess,
    withdrawRequest,
    decideRequest,
    revokeGrant,
    refresh,
  ])
    fn.mockReset();
});
afterEach(cleanup);

describe("messageFor", () => {
  it("shows the database's own plain sentences", () => {
    expect(
      messageFor("request", {
        code: "22023",
        message: "You already have access to this",
      }),
    ).toBe("You already have access to this");
    expect(
      messageFor("decide", {
        code: "42501",
        message: "Nobody decides their own access request",
      }),
    ).toBe("Nobody decides their own access request");
  });

  it("never shows a policy, constraint or server text", () => {
    expect(
      messageFor("delegate", {
        code: "42501",
        message:
          'new row violates row-level security policy for table "delegations"',
      }),
    ).toMatch(/^You cannot set up this delegation/);
    expect(
      messageFor("request", {
        code: "XX000",
        message: "relation x does not exist",
      }),
    ).toBe("Your request could not be sent. Try again.");
    expect(
      messageFor("request", { code: "23505", message: "duplicate key value" }),
    ).toBe(
      "You already asked for access to this; it is waiting for a decision",
    );
  });
});

describe("focusedRequest", () => {
  it("takes one request id from ?request= and nothing else", () => {
    expect(focusedRequest("7E000000-0000-4000-8000-000000000001")).toBe(
      "7e000000-0000-4000-8000-000000000001",
    );
    expect(focusedRequest(["7e000000-0000-4000-8000-000000000001", "x"])).toBe(
      "7e000000-0000-4000-8000-000000000001",
    );
    expect(focusedRequest("javascript:alert(1)")).toBeNull();
    expect(focusedRequest(undefined)).toBeNull();
  });
});

describe("requestedScope", () => {
  it("takes one plain brand slug or project code", () => {
    expect(requestedScope({ brand: "mock-motors" })).toEqual({
      scopeType: "brand",
      reference: "mock-motors",
    });
    expect(requestedScope({ project: "PRJ-T17" })).toEqual({
      scopeType: "project",
      reference: "PRJ-T17",
    });
    expect(requestedScope({ brand: "../x" })).toBeNull();
    expect(requestedScope({ brand: ["a", "b"] })).toBeNull();
    expect(requestedScope({})).toBeNull();
    expect(noAccessHref("brand", "mock motors")).toBe(
      "/no-access?brand=mock%20motors",
    );
  });
});

describe("RequestAccessForm", () => {
  const base = {
    scopeType: "brand" as const,
    reference: "mock-motors",
    label: "this brand",
    approverName: "Tara T.",
    pendingRequestId: null,
    pendingSince: null,
    openRequests: 0,
  };

  it("asks for a reason before sending, then sends it trimmed, by the reference, without a refresh (L-3)", async () => {
    requestAccess.mockResolvedValue({ ok: true });
    render(<RequestAccessForm {...base} />);
    const form = screen.getByRole("form", {
      name: "Request access to this brand",
    });
    fireEvent.submit(form);
    expect(
      await screen.findByText("Say why you need access."),
    ).toBeInTheDocument();
    expect(requestAccess).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Why do you need it?"), {
      target: { value: "  For the audit  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Request access" }));
    expect(
      await screen.findByText("Request sent. Tara T. decides."),
    ).toBeInTheDocument();
    expect(requestAccess).toHaveBeenCalledWith({
      scopeType: "brand",
      reference: "mock-motors",
      reason: "For the audit",
    });
    expect(refresh).not.toHaveBeenCalled();
    expect(
      screen.getByRole("link", { name: "Access requests" }),
    ).toHaveAttribute("href", "/access-requests");
    expect(
      screen.queryByRole("form", { name: "Request access to this brand" }),
    ).not.toBeInTheDocument();
  });

  it("shows the database's refusal", async () => {
    requestAccess.mockResolvedValue({
      ok: false,
      message: "You already have access to this",
    });
    render(<RequestAccessForm {...base} />);
    fireEvent.change(screen.getByLabelText("Why do you need it?"), {
      target: { value: "x" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Request access" }));
    expect(
      await screen.findByText("You already have access to this"),
    ).toBeInTheDocument();
  });

  it("is closed at 10 waiting requests", () => {
    render(<RequestAccessForm {...base} openRequests={10} />);
    expect(
      screen.getByRole("button", { name: "Request access" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/You have 10 requests waiting/),
    ).toBeInTheDocument();
  });

  it("offers Withdraw for a waiting request", async () => {
    withdrawRequest.mockResolvedValue({ ok: true });
    render(
      <RequestAccessForm
        {...base}
        pendingRequestId="r0000000-0000-4000-8000-000000000001"
        pendingSince="2026-12-23T06:30:00Z"
      />,
    );
    expect(screen.getByText(/You asked for access on/)).toHaveTextContent(
      "Tara T. decides.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Withdraw request" }));
    expect(await screen.findByText("Request withdrawn.")).toBeInTheDocument();
    expect(withdrawRequest).toHaveBeenCalledWith(
      "r0000000-0000-4000-8000-000000000001",
    );
  });
});

function row(over: Partial<AccessRequestRow>): AccessRequestRow {
  return {
    id: "r0000000-0000-4000-8000-000000000001",
    person_name: "Uday T.",
    scope_type: "brand",
    scope_label: "Mock Motors",
    scope_path: "/brands/mock-motors",
    reason: "For the audit",
    status: "pending",
    shown_status: "pending",
    created_at: "2026-12-23T06:30:00Z",
    decider_name: null,
    decided_at: null,
    decision_note: null,
    grant_id: null,
    grant_ends_at: null,
    approver_name: "Tara T.",
    mine: false,
    routed_to_me: true,
    on_behalf_of_name: null,
    can_decide: true,
    can_revoke: false,
    ...over,
  };
}

describe("AccessRequestList", () => {
  it("sorts rows into the approver queue, my requests and the rest", () => {
    expect(sectionOf(row({}))).toBe("decide");
    expect(sectionOf(row({ mine: true, can_decide: false }))).toBe("mine");
    expect(sectionOf(row({ status: "approved", can_decide: false }))).toBe(
      "others",
    );
  });

  it("while a Team Lead is away, the person who asked reads who decides (Q-19)", () => {
    render(
      <AccessRequestList
        rows={[
          row({
            mine: true,
            can_decide: false,
            routed_to_me: false,
            approver_name: "The Business Head or HR",
          }),
        ]}
        section="mine"
      />,
    );
    expect(
      screen.getByText(/· The Business Head or HR decides$/),
    ).toBeInTheDocument();
  });

  it("HR whose own change left the person without a Team Lead reads why there is no button (Q-19)", () => {
    const held = row({
      scope_label: "a brand",
      reason: "",
      routed_to_me: false,
      can_decide: false,
      approver_name: "The Business Head",
      why_not:
        "You made the change that leaves Uday T. without a Team Lead today, so you do not decide this. The Business Head does.",
    });
    expect(sectionOf(held)).toBe("others");
    render(<AccessRequestList rows={[held]} section="others" />);
    expect(
      screen.getByText(/so you do not decide this\. The Business Head does\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText(/decides$/)).toBeNull();
  });

  it("approves for the picked length with the note", async () => {
    decideRequest.mockResolvedValue({ ok: true });
    render(<AccessRequestList rows={[row({})]} section="decide" />);
    const form = screen.getByRole("form", {
      name: "Decide on Uday T.'s request for Mock Motors",
    });
    fireEvent.change(screen.getByLabelText("Access for"), {
      target: { value: "7" },
    });
    fireEvent.change(screen.getByLabelText("Note (optional)"), {
      target: { value: "Audit week" },
    });
    fireEvent.submit(form);
    expect(
      await screen.findByText("Approved. Uday T. can open Mock Motors now."),
    ).toBeInTheDocument();
    expect(decideRequest).toHaveBeenCalledWith({
      requestId: row({}).id,
      approve: true,
      days: 7,
      note: "Audit week",
    });
  });

  it("says it above the lists when the row goes to another one", async () => {
    decideRequest.mockResolvedValue({ ok: true });
    const page = (rows: AccessRequestRow[]) => (
      <SaidArea place="access-requests">
        <AccessRequestList rows={rows} section="decide" />
      </SaidArea>
    );
    const { rerender } = render(page([row({})]));
    fireEvent.click(
      screen.getByRole("button", {
        name: "Approve Uday T.'s request for Mock Motors",
      }),
    );
    const said = await screen.findByText(
      "Approved. Uday T. can open Mock Motors now.",
    );
    rerender(page([]));
    expect(said).toBeVisible();
    expect(said).toHaveFocus();
  });

  it("declines without a note", async () => {
    decideRequest.mockResolvedValue({ ok: true });
    render(<AccessRequestList rows={[row({})]} section="decide" />);
    fireEvent.click(
      screen.getByRole("button", {
        name: "Decline Uday T.'s request for Mock Motors",
      }),
    );
    expect(
      await screen.findByText("Declined: Mock Motors. Uday T. has been told."),
    ).toBeInTheDocument();
    expect(decideRequest).toHaveBeenCalledWith({
      requestId: row({}).id,
      approve: false,
      note: undefined,
    });
  });

  it("shows a delegate whom they cover, and an expired grant as expired", () => {
    render(
      <AccessRequestList
        rows={[
          row({ on_behalf_of_name: "Tara T." }),
          row({
            id: "r0000000-0000-4000-8000-000000000002",
            mine: true,
            status: "approved",
            shown_status: "expired",
            can_decide: false,
          }),
        ]}
        section="decide"
      />,
    );
    expect(screen.getByText("For Tara T., whom you cover")).toBeInTheDocument();
    cleanup();
    render(
      <AccessRequestList
        rows={[
          row({
            mine: true,
            status: "approved",
            shown_status: "expired",
            can_decide: false,
          }),
        ]}
        section="mine"
      />,
    );
    expect(screen.getByText("Expired")).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open Mock Motors" })).toBeNull();
  });

  it("names Approve and Decline after the requester and the record (QA L-e)", () => {
    render(<AccessRequestList rows={[row({})]} section="decide" />);
    expect(
      screen.getByRole("button", {
        name: "Approve Uday T.'s request for Mock Motors",
      }),
    ).toBeInTheDocument();
  });

  it("outlines and focuses the request a link opened (?request=, QA L-b)", () => {
    const other = row({ id: "r0000000-0000-4000-8000-000000000009" });
    render(
      <AccessRequestList
        rows={[other, row({})]}
        section="decide"
        focusId={row({}).id}
      />,
    );
    const cards = screen.getAllByRole("article");
    expect(cards[1]).toHaveAttribute("data-outlined", "true");
    expect(cards[1]).toHaveAttribute("id", `request-${row({}).id}`);
    expect(cards[1]).toHaveFocus();
    expect(cards[0]).not.toHaveAttribute("data-outlined");
  });

  it("has an empty state per list", () => {
    render(<AccessRequestList rows={[]} section="decide" />);
    expect(
      screen.getByRole("heading", { name: "Nothing waiting for you" }),
    ).toBeInTheDocument();
  });
});
