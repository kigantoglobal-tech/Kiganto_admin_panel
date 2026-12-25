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
vi.mock("./IssuesActions", () => ({
  logIssue: vi.fn(),
  editIssue: vi.fn(),
  moveIssue: vi.fn(),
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
  owner: null,
  department: null,
};
const ok = (over: Partial<Extract<IssuesLoad, { state: "ok" }>> = {}) => ({
  state: "ok" as const,
  active: [],
  closed: [],
  activeCut: false,
  closedCut: false,
  canWrite: true,
  owners: [{ id: "p1", label: "Jai T." }],
  departments: [],
  accountManagerId: "p1",
  alerts: new Map(),
  ...over,
});
async function show(load: IssuesLoad, issueParam?: string) {
  loadIssues.mockResolvedValue(load);
  render(await IssuesSection({ brand: BRAND, issueParam }));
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
        .getByRole("button", { name: "Remarks on Demo Foods · client issue" })
        .getAttribute("data-a"),
    ).toBe(`client_issue:${ID}`);
  });

  it("gives readers no buttons", async () => {
    await show(ok({ active: [ISSUE], canWrite: false }));
    expect(screen.queryByRole("button", { name: "Log an issue" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Mark answered" })).toBeNull();
  });

  it("asks for the time of the first answer, and only once", async () => {
    await show(ok({ active: [ISSUE] }));
    fireEvent.click(screen.getByRole("button", { name: "Mark answered" }));
    screen.getByLabelText("When the client was answered (IST)");
    cleanup();
    await show(
      ok({ active: [{ ...ISSUE, responded_at: "2026-01-05T06:30:00Z" }] }),
    );
    screen.getByText(/in time\. Reopened/);
    fireEvent.click(screen.getByRole("button", { name: "Mark answered" }));
    expect(
      screen.queryByLabelText("When the client was answered (IST)"),
    ).toBeNull();
  });

  it("opens the closed list for a linked issue and brings it into view", async () => {
    const closed: IssueRow = { ...ISSUE, status: "cancelled" };
    await show(ok({ closed: [closed] }), ID.toUpperCase());
    expect(loadIssues).toHaveBeenLastCalledWith(BRAND.id, ID);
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
