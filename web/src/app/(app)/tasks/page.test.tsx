import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import TasksPage from "./page";
import ProjectsPage from "../projects/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadTaskList = vi.fn();
vi.mock("./_lib/data", () => ({
  LIST_LIMIT: 3,
  loadTaskList: (...args: unknown[]) => loadTaskList(...args),
  loadTaskFilterOptions: async (view: string) => ({
    brands: [
      { id: "b0000000-0000-4000-8000-000000000001", label: "Demo Foods" },
    ],
    people:
      view === "mine"
        ? []
        : [{ id: "a0000000-0000-4000-8000-000000000010", label: "Jai T." }],
  }),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const loadProjects = vi.fn();
vi.mock("../projects/_lib/data", () => ({
  loadProjects: () => loadProjects(),
}));
vi.mock("../tech/_lib/data", () => ({
  loadNewProjectDepartments: async () => [],
}));
vi.mock("./_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
    <p>Remarks on {pageKey}</p>
  ),
}));
// P1-T10's ThreadBadge needs the signed-in shell's PopoverProvider; its own
// tests cover it. Here it is the same button with the same accessible name.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));

const NO_FILTERS = { brand: null, person: null, sort: null };
const ROW = {
  id: "d0000000-0000-4000-8000-000000000001",
  key: "KG-1001",
  title: "Draft the January content calendar",
  status: "in_progress",
  priority: "high",
  effort: "m",
  due_at: "2020-01-05T13:00:00Z",
  assignee: { id: "a1", name: "Jai T." },
  reviewer: null,
  brand_id: "b0000000-0000-4000-8000-000000000001",
  brand: "Demo Foods",
  department: "Social media",
};

beforeEach(() => {
  requireMe.mockReset();
  loadTaskList.mockReset();
  loadProjects.mockReset();
});
afterEach(cleanup);

const params = (value: Record<string, string> = {}) => ({
  searchParams: Promise.resolve(value),
});

describe("/tasks", () => {
  it("sends the Get started step on blockers to the page that has them", async () => {
    requireMe.mockResolvedValue(meFor("operations_head"));
    await expect(TasksPage(params({ view: "blockers" }))).rejects.toThrow(
      "redirect /blockers",
    );
  });

  it.each([
    "hr",
    "talent",
    "finance",
    "sales_head",
    "sales_exec",
    "sales_ops",
    "portal_admin",
  ] as const)(
    "shows %s its own tasks only, with no New task (D9 (a))",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      loadTaskList.mockResolvedValue([ROW]);
      render(await TasksPage(params({ view: "team" })));
      expect(loadTaskList).toHaveBeenCalledWith("mine", false, NO_FILTERS);
      expect(screen.getByRole("link", { name: "KG-1001" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "My tasks" })).toHaveAttribute(
        "aria-current",
        "page",
      );
      expect(screen.queryByRole("link", { name: "Team tasks" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Review queue" })).toBeNull();
      expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
    },
  );

  it("tells a role that files no task where its tasks show, without a New task link", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params()));
    expect(
      screen.getByText("Tasks assigned to you show here, nearest due first."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
  });

  it("leads to the handoffs and blockers for who opens them, and has the page's remarks", async () => {
    requireMe.mockResolvedValue(meFor("employee", "studio"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params()));
    expect(screen.getByRole("link", { name: "Handoffs" })).toHaveAttribute(
      "href",
      "/handoffs",
    );
    expect(screen.getByRole("link", { name: "Blockers" })).toHaveAttribute(
      "href",
      "/blockers",
    );
    expect(screen.getByText("Remarks on tasks")).toBeInTheDocument();
    cleanup();
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    render(await TasksPage(params()));
    expect(screen.queryByRole("link", { name: "Handoffs" })).toBeNull();
  });

  it("gives the Founder every view and a New task link (P2-T11)", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team" })));
    expect(screen.getByRole("link", { name: "KG-1001" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New task" })).toBeInTheDocument();
  });

  it("says so when there are more tasks than it shows (P5-T01 M-1)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    const many = [1, 2, 3].map((n) => ({
      ...ROW,
      id: `d0000000-0000-4000-8000-00000000001${n}`,
      key: `KG-101${n}`,
    }));
    loadTaskList.mockResolvedValue(many);
    render(await TasksPage(params({ view: "team" })));
    expect(
      screen.getByText("Only the 3 tasks due first are shown."),
    ).toBeInTheDocument();
    cleanup();
    render(await TasksPage(params({ view: "team", finished: "1" })));
    expect(
      screen.getByText("Only the 3 tasks due last are shown."),
    ).toBeInTheDocument();
    cleanup();
    loadTaskList.mockResolvedValue(many.slice(1));
    render(await TasksPage(params({ view: "team" })));
    expect(screen.queryByText(/^Only the/)).toBeNull();
  });

  it("shows a brand the viewer cannot read as Brand hidden, no brand as Internal (G-10)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([
      { ...ROW, brand: null },
      {
        ...ROW,
        id: "d0000000-0000-4000-8000-000000000002",
        key: "KG-1002",
        brand_id: null,
        brand: null,
      },
    ]);
    render(await TasksPage(params({ view: "team" })));
    expect(screen.getByText("Brand hidden")).toBeInTheDocument();
    expect(screen.getByText("Internal")).toBeInTheDocument();
  });

  it("lists my tasks with the key, status, overdue word, badges and a New task link", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params()));
    expect(loadTaskList).toHaveBeenCalledWith("mine", false, NO_FILTERS);
    expect(screen.getByRole("link", { name: "KG-1001" })).toHaveAttribute(
      "href",
      "/tasks/KG-1001",
    );
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText(/overdue/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Remarks on KG-1001 · Draft the January content calendar",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New task" })).toHaveAttribute(
      "href",
      "/tasks/new",
    );
    expect(screen.getByRole("link", { name: "New task" })).toHaveAttribute(
      "aria-keyshortcuts",
      "N",
    );
    expect(screen.getByRole("link", { name: "My tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("says what will appear when the list is empty", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params({ view: "review" })));
    expect(loadTaskList).toHaveBeenCalledWith("review", false, NO_FILTERS);
    expect(
      screen.getByRole("heading", { name: "Nothing is waiting for review" }),
    ).toBeInTheDocument();
  });

  it("shows the error state when the database cannot answer", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue(null);
    render(await TasksPage(params({ view: "team", layout: "board" })));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The tasks could not be loaded",
    );
  });

  it("shows the board with one region per stage", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team", layout: "board" })));
    expect(
      screen.getByRole("region", { name: "In progress, 1" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Show as table" }),
    ).toBeInTheDocument();
  });
});

describe("/projects", () => {
  it("is not for HR (docs/04 §3)", async () => {
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    render(await ProjectsPage(params()));
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeInTheDocument();
    expect(loadProjects).not.toHaveBeenCalled();
  });

  it("shows value in rupees with Indian grouping to the Business Head", async () => {
    requireMe.mockResolvedValue(meFor("business_head"));
    loadProjects.mockResolvedValue([
      {
        id: "p1",
        code: "PRJ-0001",
        name: "Snack launch",
        kind: "campaign",
        status: "build",
        health: "amber",
        health_reason: "Late assets",
        start_on: "2027-01-04",
        target_end_on: null,
        value: 12500000,
        valueVisible: true,
        brand_id: "b0000000-0000-4000-8000-000000000001",
        brand: "Demo Foods",
        owner: "Isha T.",
        unit: "Agency",
        department: "Social media",
      },
    ]);
    render(await ProjectsPage(params()));
    expect(screen.getByText("₹1,25,000")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "PRJ-0001" })).toHaveAttribute(
      "href",
      "/projects/PRJ-0001",
    );
    expect(
      screen.getByRole("button", {
        name: "Remarks on PRJ-0001 · Snack launch",
      }),
    ).toBeInTheDocument();
  });

  it("hides the value column from the Team Lead, and names a hidden brand (docs/04 §6)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadProjects.mockResolvedValue([
      {
        id: "p1",
        code: "PRJ-0001",
        name: "Snack launch",
        kind: "campaign",
        status: "build",
        health: "green",
        health_reason: null,
        start_on: null,
        target_end_on: null,
        value: null,
        valueVisible: false,
        brand_id: "b0000000-0000-4000-8000-000000000005",
        brand: null,
        owner: "Isha T.",
        unit: "Agency",
        department: "Social media",
      },
    ]);
    render(await ProjectsPage(params()));
    expect(screen.queryByRole("columnheader", { name: "Value" })).toBeNull();
    expect(screen.getByText("Brand hidden")).toBeInTheDocument();
  });

  it("shows the Account Manager the value of its brand's project only", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
    const base = {
      kind: "campaign",
      status: "build",
      health: "green",
      health_reason: null,
      start_on: null,
      target_end_on: null,
      owner: "Isha T.",
      unit: "Agency",
      department: "Social media",
    };
    loadProjects.mockResolvedValue([
      {
        ...base,
        id: "p1",
        code: "PRJ-0001",
        name: "Snack launch",
        value: 12500000,
        valueVisible: true,
        brand_id: "b0000000-0000-4000-8000-000000000001",
        brand: "Demo Foods",
      },
      {
        ...base,
        id: "p2",
        code: "PRJ-0002",
        name: "Other brand launch",
        value: null,
        valueVisible: false,
        brand_id: "b0000000-0000-4000-8000-000000000002",
        brand: "Other Brand",
      },
    ]);
    render(await ProjectsPage(params()));
    expect(
      screen.getByRole("columnheader", { name: "Value" }),
    ).toBeInTheDocument();
    expect(screen.getByText("₹1,25,000")).toBeInTheDocument();
    expect(screen.getByText("Not shown")).toBeInTheDocument();
  });

  it("says what will appear when there is no project", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadProjects.mockResolvedValue([]);
    render(await ProjectsPage(params()));
    expect(
      screen.getByRole("heading", { name: "No projects you can see yet" }),
    ).toBeInTheDocument();
  });
});

describe("the filters and the order of /tasks and /projects", () => {
  const BRAND = "b0000000-0000-4000-8000-000000000001";
  const PERSON = "a0000000-0000-4000-8000-000000000010";
  const hrefOf = (name: string) =>
    screen.getByRole("link", { name }).getAttribute("href");

  it("asks the database for a brand, a person and an order, and keeps them in every link", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(
      await TasksPage(
        params({ view: "team", brand: BRAND, person: PERSON, sort: "-due" }),
      ),
    );
    expect(loadTaskList).toHaveBeenCalledWith("team", false, {
      brand: BRAND,
      person: PERSON,
      sort: { key: "due", down: true },
    });
    const kept = `/tasks?view=team&brand=${BRAND}&person=${PERSON}`;
    expect(hrefOf("Due (IST)")).toBe(`${kept}&sort=due`);
    expect(hrefOf("Priority")).toBe(`${kept}&sort=priority`);
    expect(hrefOf("Clear filters")).toBe("/tasks?view=team&sort=-due");
    expect(
      screen.getByRole("columnheader", { name: "Due (IST)" }),
    ).toHaveAttribute("aria-sort", "descending");
    expect(screen.getByRole("combobox", { name: "Assignee" })).toHaveValue(
      PERSON,
    );
  });

  it("drops what is no id and no column, and has no person on My tasks", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadTaskList.mockResolvedValue([]);
    render(
      await TasksPage(params({ brand: "x", person: PERSON, sort: "owner" })),
    );
    expect(loadTaskList).toHaveBeenCalledWith("mine", false, NO_FILTERS);
    expect(screen.queryByRole("combobox", { name: "Assignee" })).toBeNull();
  });

  it("narrows and sorts the projects it has read", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    const project = (n: number, end: string | null, brand: string) => ({
      id: `p${n}`,
      code: `PRJ-000${n}`,
      name: `Project ${n}`,
      kind: "internal",
      status: "active",
      health: null,
      target_end_on: end,
      value: null,
      valueVisible: false,
      brand_id: brand,
      brand: `Brand ${brand}`,
      owner: "Jai T.",
      owner_id: "o1",
    });
    loadProjects.mockResolvedValue([
      project(1, null, "b1"),
      project(2, "2027-02-01", "b1"),
      project(3, "2027-01-01", "b1"),
      project(4, "2026-01-01", "b2"),
    ]);
    render(await ProjectsPage(params({ brand: "b1", sort: "end" })));
    const codes = [...document.querySelectorAll("[data-project-code]")].map(
      (row) => row.getAttribute("data-project-code"),
    );
    expect(codes).toEqual(["PRJ-0003", "PRJ-0002", "PRJ-0001"]);
    expect(hrefOf("Target end")).toBe("/projects?brand=b1&sort=-end");
  });
});

describe("/tasks?tab=templates (Get started: recurring tasks)", () => {
  it("opens the recurring work, and not for who sees only their own tasks", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "seo"));
    const page = await TasksPage(params({ tab: "templates", open: "new" }));
    expect((page.type as { name: string }).name).toBe("RecurringWork");
    expect(page.props).toMatchObject({ open: "new" });
    expect(loadTaskList).not.toHaveBeenCalled();

    requireMe.mockResolvedValue(meFor("hr"));
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params({ tab: "templates" })));
    expect(
      screen.getByRole("heading", { level: 1, name: "Tasks" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Recurring work" })).toBeNull();
  });
});
