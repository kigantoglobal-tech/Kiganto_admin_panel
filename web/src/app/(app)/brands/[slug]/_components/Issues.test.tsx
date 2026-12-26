import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IssuesLoad } from "./IssuesData";
import type { IssueRow } from "./IssuesModel";

vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
const loadIssues = vi.fn();
vi.mock("./IssuesData", () => ({
  ACTIVE_LIMIT: 100,
  CLOSED_LIMIT: 20,
  loadIssues: (...args: unknown[]) => loadIssues(...args),
}));
const moveIssue = vi.fn();
vi.mock("./IssuesActions", () => ({
  logIssue: vi.fn(),
  editIssue: vi.fn(),
  moveIssue: (...args: unknown[]) => moveIssue(...args),
}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label, anchor }: { label: string; anchor: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} data-a={anchor} />
  ),
}));

import { IssuesSection } from "./Issues";

// Fictional (G-13).
const BRAND = {
  id: "b0000000-0000-4000-8000-000000000001",
  slug: "demo-foods",
  name: "Demo Foods",
};
const ID = "77000000-0000-4000-8000-000000000001";
const ISSUE: IssueRow = {
  id: ID,
  summary: "Wrong price in the post",
  channel: null,
  severity: "high",
  status: "open",
  raised_on: "2026-01-05T04:30:00Z",
  due_at: "2026-01-05T08:30:00Z",
  responded_at: null,
  resolved_at: null,
  reopened_at: null,
  earlier_rounds: [],
  owner: null,
  department: null,
  updated_at: "2026-01-05T04:30:00.123456+00:00",
};
const ok = (over: Partial<Extract<IssuesLoad, { state: "ok" }>> = {}) => ({
  state: "ok" as const,
  active: [],
  closed: [],
  activeCut: false,
  closedCut: false,
  canWrite: true,
  owners: [{ id: "p1", label: "Jai T.", hasLogin: true }],
  departments: [],
  meId: "p1",
  accountManager: { id: "p1", name: "Harish T." },
  alerts: new Map(),
  ...over,
});
async function show(load: IssuesLoad, issueParam?: string) {
  loadIssues.mockResolvedValue(load);
  render(await IssuesSection({ brand: BRAND, mayEdit: true, issueParam }));
}

beforeEach(() => {
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(cleanup);

describe("IssuesSection", () => {
  it("shows the no-access, error and empty states", async () => {
    await show({ state: "no_access" });
    screen.getByText("You do not have access to these issues");
    cleanup();
    await show({ state: "error" });
    screen.getByRole("alert");
    cleanup();
    await show(ok());
    screen.getByRole("heading", { name: "No open client issues" });
  });

  it("shows missing data as missing, the late answer, the alert and the remarks", async () => {
    await show(
      ok({
        active: [ISSUE],
        alerts: new Map([[ID, { recordId: ID, open: 1, severity: "high" }]]),
      }),
    );
    const item = within(
      screen.getByRole("list", { name: "Open client issues" }),
    );
    item.getByText("Not assigned");
    item.getByText("No department");
    item.getByText(/^Not answered, was due/);
    item.getByRole("img", { name: "1 open alert on this issue, highest high" });
    expect(
      item
        .getByRole("button", {
          name: "Remarks on Demo Foods · client issue: Wrong price in the post",
        })
        .getAttribute("data-a"),
    ).toBe(`client_issue:${ID}`);
  });

  it("gives readers no buttons and says who closes an issue", async () => {
    await show(ok({ active: [ISSUE], canWrite: false, meId: "p9" }));
    screen.getByText(/^Only the Account Manager \(Harish T\.\), the Head of/);
    expect(document.querySelector("[data-owner-note]")).toBeNull();
    expect(screen.queryByRole("button", { name: "Log an issue" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark answered" })).toBeNull();
  });

  it("tells an owner who only reads whom to tell", async () => {
    const mine = { ...ISSUE, owner: { id: "p9", name: "Jai T." } };
    await show(ok({ active: [mine], canWrite: false, meId: "p9" }));
    expect(document.querySelector("[data-owner-note]")).toHaveTextContent(
      "Tell Harish T. when the client has an answer",
    );
  });

  it("asks for the time of the answer, also after a reopening, and shows the earlier times", async () => {
    await show(
      ok({
        active: [
          {
            ...ISSUE,
            reopened_at: "2026-01-07T04:30:00Z",
            due_at: "2026-01-07T08:30:00Z",
            earlier_rounds: [
              {
                opened_at: ISSUE.raised_on,
                due_at: ISSUE.due_at,
                responded_at: "2026-01-05T06:30:00Z",
                resolved_at: "2026-01-05T07:30:00Z",
                status: "resolved",
              },
            ],
          },
        ],
      }),
    );
    screen.getByText(/^Not answered, was due Wed 7 Jan/);
    expect(
      screen.getByText("Before it was reopened").parentElement,
    ).toHaveTextContent(/Raised Mon 5 Jan.*Answered .* in time.*Resolved/);
    fireEvent.click(screen.getByRole("button", { name: "Mark answered" }));
    screen.getByLabelText("When the client was answered (IST)");
  });

  it("says when the person named has not signed in yet", async () => {
    const mine = { ...ISSUE, owner: { id: "p1", name: "Jai T." } };
    await show(ok({ active: [mine] }));
    expect(document.querySelector("dl")).not.toHaveTextContent("signed in");
    cleanup();
    const owners = [{ id: "p1", label: "Jai T.", hasLogin: false }];
    await show(ok({ active: [mine], owners }));
    expect(document.querySelector("dl")).toHaveTextContent(
      "Who answers:Jai T., has not signed in yet",
    );
    fireEvent.click(screen.getByRole("button", { name: "Assign or edit" }));
    screen.getByRole("option", { name: "Jai T. (has not signed in yet)" });
  });

  it("says that a move was saved, with the focus, when the issue goes to the other list", async () => {
    const responded: IssueRow = { ...ISSUE, status: "responded" };
    moveIssue.mockResolvedValue({ saved: true });
    loadIssues.mockResolvedValue(ok({ active: [responded] }));
    const section = () => IssuesSection({ brand: BRAND, mayEdit: true });
    const { rerender } = render(await section());
    fireEvent.click(screen.getByRole("button", { name: "Resolve" }));
    fireEvent.click(screen.getByRole("button", { name: "Confirm: resolve" }));
    const said = await screen.findByText(
      "Saved. “Wrong price in the post” is resolved. It is with the closed issues below.",
    );
    loadIssues.mockResolvedValue(
      ok({ closed: [{ ...ISSUE, status: "resolved" }] }),
    );
    rerender(await section());
    expect(screen.queryByRole("button", { name: "Resolve" })).toBeNull();
    expect(said).toBeInTheDocument();
    expect(said).toHaveAttribute("role", "status");
    expect(said).toHaveFocus();
  });

  it("opens the closed list for a linked issue and brings it into view", async () => {
    const closed: IssueRow = { ...ISSUE, status: "cancelled" };
    await show(ok({ closed: [closed] }), ID.toUpperCase());
    expect(loadIssues).toHaveBeenLastCalledWith(BRAND.id, true, ID);
    expect(document.querySelector("details")?.open).toBe(true);
    expect(Element.prototype.scrollIntoView).toHaveBeenCalled();
    screen.getByRole("button", { name: "Reopen" });
    expect(screen.queryByRole("button", { name: "Assign or edit" })).toBeNull();
  });

  it("says when the linked issue is not here", async () => {
    await show(ok(), ID);
    screen.getByText("The issue in the link is not on this brand.");
  });
});
