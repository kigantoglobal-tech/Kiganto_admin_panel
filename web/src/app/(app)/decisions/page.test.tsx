import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { meFor } from "@/components/layout/testing";
import DecisionsPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
const reads = vi.hoisted(() => ({
  loadTaskList: vi.fn(),
  loadOpenedTask: vi.fn(),
  loadDecisions: vi.fn(),
  loadDecision: vi.fn(),
}));
vi.mock("@/app/(app)/tasks/_lib/data", () => ({
  LIST_LIMIT: 200,
  loadTaskList: reads.loadTaskList,
  loadFormOptions: async () => ({ departments: [], people: [], brands: [] }),
}));
vi.mock("@/app/(app)/tasks/_lib/opened", () => ({
  loadOpenedTask: reads.loadOpenedTask,
}));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("@/app/(app)/tasks/actions", () => ({ moveTask: vi.fn() }));
vi.mock("./actions", () => ({
  decideDecision: vi.fn(),
  raiseDecision: vi.fn(),
}));
vi.mock("@/app/(app)/blockers/actions", () => ({
  raiseBlocker: vi.fn(),
  editBlocker: vi.fn(),
}));
vi.mock("./_lib/registers", async (original) => ({
  ...(await original<object>()),
  istToday: () => "2026-12-28",
  loadRecordAlerts: async () => new Map(),
}));
vi.mock("./_lib/data", async (original) => ({
  ...(await original<object>()),
  loadDecisions: reads.loadDecisions,
  loadDecision: reads.loadDecision,
  loadDecisionRemarkKeys: async () => new Map(),
  loadDeciders: async () => [{ id: "bh", label: "Meera R. (Business Head)" }],
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => <p>Remarks on {pageKey}</p>,
}));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
  chatMeta: vi.fn(),
}));

const ME = "a0000000-0000-4000-8000-000000000001";
const ONE = "de900000-0000-4000-8000-000000000001";
const TWO = "de900000-0000-4000-8000-000000000002";
const decision = (more: object = {}) => ({
  id: ONE,
  title: "Extra creator budget",
  context: "The shortlist is over the budget by three creators.",
  options: null,
  recommendation: null,
  impact_if_delayed: "The launch date is at risk.",
  required_by: "2026-12-27",
  status: "open",
  decision: null,
  decided_at: null,
  created_at: "2026-12-20T05:00:00Z",
  updated_at: "v1",
  brand: { id: "b1", slug: "demo", name: "Demo Foods" },
  owner: { id: "o", name: "Kabir N." },
  decider: { id: ME, name: "Asha Test" },
  ...more,
});
const TASK = {
  id: "t1",
  key: "KG-1",
  title: "Launch campaign",
  status: "submitted",
  priority: "high",
  effort: "m",
  due_at: "2026-12-29T13:00:00Z",
  assignee: { id: "p", name: "Farhan A." },
  reviewer: null,
  brand_id: null,
  brand: null,
  department: "Performance ads",
};

const show = async (params: Record<string, string> = {}) =>
  render(
    <main>
      {await DecisionsPage({ searchParams: Promise.resolve(params) })}
    </main>,
  );

beforeEach(() => {
  for (const read of Object.values(reads)) read.mockReset();
  reads.loadTaskList.mockResolvedValue([TASK]);
  reads.loadDecisions.mockResolvedValue([
    decision(),
    decision({
      id: TWO,
      title: "Who covers Studio",
      required_by: "2027-01-20",
      decider: { id: "bh", name: "Meera R." },
    }),
  ]);
});
afterEach(cleanup);

describe("/decisions, Reviews and decisions (P:1466)", () => {
  it("has the work to review, then the register with its reasons, for who decides", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    const { container } = await show();
    expect(
      screen.getAllByRole("heading").map((heading) => heading.textContent),
    ).toEqual([
      "Reviews and decisions",
      "Waiting for review (1)",
      "Decisions register",
    ]);
    // Its own page for remarks, not the closed one of the Founder's home.
    expect(screen.getByText("Remarks on decisions")).toBeInTheDocument();
    expect(reads.loadTaskList.mock.calls[0].slice(0, 2)).toEqual([
      "team",
      "review",
    ]);
    const row = container.querySelector(
      `[data-decision-id="${ONE}"]`,
    ) as HTMLElement;
    expect(row).toHaveTextContent(
      "The shortlist is over the budget by three creators. If delayed: The launch date is at risk.",
    );
    expect(row).toHaveTextContent("Demo Foods");
    expect(row).toHaveTextContent("Yesterday · overdue");
    expect(
      within(row).getByRole("link", { name: /^Mark decided/ }),
    ).toHaveAttribute("href", `/decisions?decide=${ONE}`);
    // Asked of somebody else: its page has the form.
    const other = container.querySelector(
      `[data-decision-id="${TWO}"]`,
    ) as HTMLElement;
    expect(within(other).queryByRole("link", { name: /^Mark/ })).toBeNull();
    expect(other).toHaveTextContent("Wed, 20 Jan");
    expect(
      screen.getByRole("link", { name: "Raise decision" }),
    ).toHaveAttribute("href", "/decisions/new");
    expect(await axeFindings(container)).toEqual([]);
  });

  it("opens the short form in the row, and says what became of it afterwards", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    await show({ decide: ONE, who: "decider" });
    const form = screen.getByRole("form", { name: "Decide" });
    expect(screen.getByRole("table", { name: "Decisions" })).toContainElement(
      form,
    );
    expect(screen.getByRole("link", { name: /^Mark decided/ })).toHaveAttribute(
      "href",
      "/decisions?who=decider",
    );
    cleanup();

    reads.loadDecisions.mockResolvedValue([]);
    reads.loadDecision.mockResolvedValue(decision({ status: "decided" }));
    await show({ decide: ONE });
    expect(
      screen.getByText(/On its page you can change the answer/),
    ).toHaveTextContent(
      "Decided: Extra creator budget. On its page you can change the answer and add a follow-up task.",
    );
  });

  it("gives who raises them the form on the page, and never the answer", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "seo"));
    await show({ decide: ONE });
    expect(
      screen.getByRole("form", { name: "Raise a decision" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form", { name: "Decide" })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Mark decided/ })).toBeNull();
    expect(reads.loadDecision).not.toHaveBeenCalled();
  });

  it("reads no queue for a role without one, and keeps the others out", async () => {
    requireMe.mockResolvedValue(meFor("sales_head"));
    await show({ open: "KG-1" });
    expect(reads.loadTaskList).not.toHaveBeenCalled();
    expect(reads.loadOpenedTask).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Waiting for review/)).toBeNull();
    cleanup();
    reads.loadDecisions.mockClear();
    requireMe.mockResolvedValue(meFor("employee"));
    await show();
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeInTheDocument();
    expect(reads.loadDecisions).not.toHaveBeenCalled();
  });

  it("keeps the queue apart from the register when one cannot be read", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    reads.loadTaskList.mockResolvedValue(null);
    await show();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The work waiting for review could not be loaded",
    );
    expect(
      screen.getByRole("heading", { name: "Waiting for review" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Extra creator budget")).toBeInTheDocument();
  });
});
