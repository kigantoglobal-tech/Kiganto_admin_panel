import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { meFor } from "@/components/layout/testing";
import TasksPage from "./page";
import ProjectsPage from "../projects/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadTaskList = vi.fn();
const loadTaskCounts = vi.fn();
const loadTaskSearch = vi.fn();
const loadOpenedTask = vi.fn();
vi.mock("./_lib/opened", () => ({
  loadOpenedTask: (key: string) => loadOpenedTask(key),
}));
vi.mock("./actions", () => ({ createTask: vi.fn(), moveTask: vi.fn() }));
vi.mock("./_lib/data", () => ({
  LIST_LIMIT: 3,
  loadTaskList: (view: string, show: string, filters: object, sort: object) =>
    loadTaskList(view, show, filters, sort),
  loadTaskCounts: (view: string, filters: object) =>
    loadTaskCounts(view, filters),
  loadTaskSearch: (text: string) => loadTaskSearch(text),
  loadFormOptions: async () => ({
    departments: [{ id: "c1", label: "Social media" }],
    people: [{ id: "a1", label: "Jai T." }],
    brands: [],
  }),
  loadSowLines: async () => [],
  loadProjectOptions: async () => [],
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
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => <p>Remarks on {pageKey}</p>,
}));
// P1-T10's ThreadBadge needs the signed-in shell's PopoverProvider; its own
// tests cover it. Here it is the same button with the same accessible name.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));

const NO_FILTERS = { brand: null, person: null, search: null };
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
  loadTaskCounts.mockReset().mockResolvedValue({
    open: 12,
    overdue: 3,
    blocked: 1,
    review: 2,
    done: 40,
    all: 52,
  });
  loadTaskSearch.mockReset();
  loadOpenedTask.mockReset();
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

  it("gives the Head of Sales and HR the tasks they check too; only the first files any (Q-48, Q-50)", async () => {
    for (const role of ["sales_head", "hr"] as const) {
      loadTaskList.mockClear();
      requireMe.mockResolvedValue(meFor(role));
      loadTaskList.mockResolvedValue([
        { ...ROW, status: "submitted", due_at: "2099-01-05T13:00:00Z" },
        {
          ...ROW,
          id: "late",
          key: "KG-1002",
          status: "under_review",
          due_at: "2020-01-05T13:00:00Z",
        },
        { ...ROW, id: "open", key: "KG-1003", status: "in_progress" },
      ]);
      render(await TasksPage(params({ view: "review" })));
      expect(loadTaskList.mock.calls[0].slice(0, 2)).toEqual([
        "team",
        "review",
      ]);
      expect(
        screen.getByText(
          /^Counts as closed in time only if it is approved by Mon 5 Jan 2099/,
        ),
      ).toBeInTheDocument();
      expect(
        screen.getAllByText("Too late to count as closed in time."),
      ).toHaveLength(1);
      expect(screen.queryAllByRole("link", { name: "New task" })).toHaveLength(
        role === "sales_head" ? 1 : 0,
      );
      // Recurring work stays with who had it.
      expect(screen.queryByRole("link", { name: "Recurring work" })).toBeNull();
      cleanup();
      // Their own list says nothing about it.
      render(await TasksPage(params({ view: "mine" })));
      expect(loadTaskList).toHaveBeenLastCalledWith(
        "mine",
        "open",
        NO_FILTERS,
        null,
      );
      expect(screen.queryByText(/closed in time/)).toBeNull();
      cleanup();
    }
  });

  it.each([
    "talent",
    "finance",
    "sales_exec",
    "sales_ops",
    "portal_admin",
  ] as const)(
    "shows %s its own tasks only, with no New task (D9 (a))",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      loadTaskList.mockResolvedValue([ROW]);
      render(await TasksPage(params({ view: "team" })));
      expect(loadTaskList).toHaveBeenCalledWith(
        "mine",
        "open",
        NO_FILTERS,
        null,
      );
      expect(screen.getByRole("link", { name: "KG-1001" })).toBeInTheDocument();
      expect(
        screen.getByRole("table", { name: "My tasks" }),
      ).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: "Team tasks" })).toBeNull();
      expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
    },
  );

  it("keeps the lists of recurring work from the Head of Sales, whatever is asked (Q-50)", async () => {
    requireMe.mockResolvedValue(meFor("sales_head", "sales"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ tab: "templates" })));
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(
      "Tasks",
    );
    expect(screen.getByText(/^Your own tasks, those you gave/)).toBeVisible();
  });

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
    // The old address of "Show closed and cancelled".
    render(await TasksPage(params({ view: "team", finished: "1" })));
    expect(loadTaskList).toHaveBeenLastCalledWith(
      "team",
      "all",
      NO_FILTERS,
      null,
    );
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
    expect(
      screen.getByText("Social media · Brand hidden · High priority"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Social media · Internal · High priority"),
    ).toBeInTheDocument();
  });

  it("lists my tasks with the key, status, overdue word, badges and a New task link", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params()));
    expect(loadTaskList).toHaveBeenCalledWith("mine", "open", NO_FILTERS, null);
    expect(screen.getByRole("link", { name: "KG-1001" })).toHaveAttribute(
      "href",
      "/tasks/KG-1001",
    );
    expect(
      screen
        .getAllByRole("columnheader")
        .map((head) => head.textContent?.trim()),
    ).toEqual(["ID", "Task", "Owner", "Due", "Status"]);
    expect(screen.getByText("In progress")).toBeInTheDocument();
    expect(screen.getByText(/overdue/, { selector: "span" })).toHaveTextContent(
      "overdue",
    );
    expect(
      screen.getByRole("button", {
        name: "Remarks on KG-1001 · Draft the January content calendar",
      }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "New task" })).toHaveAttribute(
      "href",
      "/tasks?view=mine&new=1",
    );
    expect(screen.getByRole("link", { name: "My tasks" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("opens on the team's open work, for an employee on their own (P:1434)", async () => {
    loadTaskList.mockResolvedValue([ROW]);
    for (const [role, view] of [
      ["founder", "team"],
      ["team_lead", "team"],
      ["employee", "mine"],
      ["hr", "mine"],
    ] as const) {
      requireMe.mockResolvedValue(meFor(role));
      render(await TasksPage(params()));
      expect(loadTaskList, role).toHaveBeenLastCalledWith(
        view,
        "open",
        NO_FILTERS,
        null,
      );
      cleanup();
    }
  });

  it("has a tab for every state, with how many there are, and keeps the rest of the address", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team", show: "overdue" })));
    expect(loadTaskList).toHaveBeenCalledWith(
      "team",
      "overdue",
      NO_FILTERS,
      null,
    );
    const tabs = within(
      screen.getByRole("navigation", { name: "Task views" }),
    ).getAllByRole("link");
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      "Open 12",
      "Overdue 3",
      "Blocked 1",
      "In review 2",
      "Done 40",
      "All 52",
    ]);
    expect(tabs[1]).toHaveAttribute("aria-current", "page");
    expect(tabs[2]).toHaveAttribute("href", "/tasks?view=team&show=blocked");
    // Not counted: the tabs stay, without a number (G-10).
    cleanup();
    loadTaskCounts.mockResolvedValue(null);
    render(await TasksPage(params({ view: "team" })));
    expect(screen.getByRole("link", { name: "Overdue" })).toBeInTheDocument();
  });

  it("searches on the server, and says when it could not", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskSearch.mockResolvedValue({ filter: "title.ilike.x", cut: true });
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params({ view: "team", q: " demo " })));
    expect(loadTaskSearch).toHaveBeenCalledWith("demo");
    const searched = { ...NO_FILTERS, search: "title.ilike.x" };
    expect(loadTaskList).toHaveBeenCalledWith("team", "open", searched, null);
    expect(loadTaskCounts).toHaveBeenCalledWith("team", searched);
    expect(
      screen.getByRole("searchbox", { name: "Search task, brand or person" }),
    ).toHaveValue("demo");
    expect(screen.getByText(/Type more of the name/)).toBeInTheDocument();
    cleanup();
    loadTaskList.mockClear();
    loadTaskSearch.mockResolvedValue(null);
    render(await TasksPage(params({ view: "team", q: "demo" })));
    // Never the whole list as if it were the answer.
    expect(loadTaskList).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The tasks could not be loaded",
    );
  });

  const OPENED = {
    state: "found",
    task: {
      ...ROW,
      status: "blocked",
      blocked_reason: "No logo yet",
      blocked_needed_from: { id: "p2", name: "Isha T." },
      assigner: { id: "p3", name: "Kabir N." },
      created_at: "2020-01-01T04:30:00Z",
      description: null,
      deliverable_url: null,
      cancelled_reason: null,
    },
    events: [
      {
        id: "e1",
        kind: "status",
        from_value: "in_progress",
        to_value: "blocked",
        at: "2020-01-03T04:30:00Z",
        note: null,
        actor: { id: "a1", name: "Jai T." },
      },
    ],
    older: 0,
    names: new Map(),
    moves: [
      { to: "in_progress", label: "Resume work", need: "none", primary: true },
    ],
    people: [],
    links: [
      {
        id: "l1",
        kind: "instagram",
        label: null,
        url: "https://example.com/ig",
      },
    ],
  };

  it("opens a row in its place: facts, blocker, brand links, buttons, history (P:1235)", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team", brand: "x" })));
    const title = screen.getByRole("link", { name: ROW.title });
    expect(title).toHaveAttribute("href", "/tasks?view=team&open=KG-1001");
    expect(title).toHaveAttribute("aria-expanded", "false");
    // A click anywhere on the row presses that link; one on a button does not.
    const pressed = vi.fn((event: Event) => event.preventDefault());
    title.addEventListener("click", pressed);
    fireEvent.click(screen.getByText("Jai T.", { selector: "td" }));
    expect(pressed).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: /^Remarks on/ }));
    expect(pressed).toHaveBeenCalledTimes(1);
    cleanup();

    loadOpenedTask.mockResolvedValue(OPENED);
    render(
      <main>{await TasksPage(params({ view: "team", open: "KG-1001" }))}</main>,
    );
    expect(loadOpenedTask).toHaveBeenCalledWith("KG-1001");
    expect(screen.getByRole("link", { name: ROW.title })).toHaveAttribute(
      "href",
      "/tasks?view=team",
    );
    const box = screen
      .getByRole("heading", { name: ROW.title })
      .closest("[data-task-opened]") as HTMLElement;
    expect(screen.getByRole("table")).toContainElement(box);
    expect(box).toHaveTextContent(
      "Assigned by Kabir N. · Reviewer not named yet · Due Sun 5 Jan 2020, 6:30 pm",
    );
    expect(box).toHaveTextContent("Blocker: No logo yet. Needed from Isha T..");
    expect(
      within(box).getByRole("link", { name: /^Instagram/ }),
    ).toHaveAttribute("href", "https://example.com/ig");
    expect(
      within(box).getByRole("button", { name: "Resume work" }),
    ).toBeInTheDocument();
    expect(box).toHaveTextContent("Status: In progress to Blocked");
    expect(
      within(box).getByRole("link", { name: "Open the task" }),
    ).toHaveAttribute("href", "/tasks/KG-1001");
    expect(await axeFindings(document.body)).toEqual([]);
  });

  it("keeps an opened task in view when it left the list, and says so of one that is not there", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([]);
    loadOpenedTask.mockResolvedValue(OPENED);
    render(
      await TasksPage(params({ view: "team", show: "done", open: "KG-1001" })),
    );
    expect(
      screen.getByText("KG-1001 is not in the list below as it is now."),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Close" })).toHaveAttribute(
      "href",
      "/tasks?view=team&show=done",
    );
    cleanup();
    loadOpenedTask.mockResolvedValue({ state: "missing", key: "KG-9" });
    render(await TasksPage(params({ open: "KG-9" })));
    expect(
      screen.getByText("KG-9 is not a task that you can see."),
    ).toBeInTheDocument();
  });

  it("has the New task form above the list, for who files tasks", async () => {
    loadTaskList.mockResolvedValue([ROW]);
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    render(await TasksPage(params({ view: "team", new: "1" })));
    const card = screen.getByRole("region", { name: "New task" });
    expect(within(card).getByLabelText("Title (required)")).toBeVisible();
    expect(within(card).getByRole("link", { name: "Cancel" })).toHaveAttribute(
      "href",
      "/tasks?view=team",
    );
    cleanup();
    requireMe.mockResolvedValue(meFor("hr", "hr"));
    render(await TasksPage(params({ new: "1" })));
    expect(screen.queryByRole("region", { name: "New task" })).toBeNull();
  });

  it("says what will appear when the list is empty", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params({ view: "review" })));
    // The old address of the review queue.
    expect(loadTaskList).toHaveBeenCalledWith(
      "team",
      "review",
      NO_FILTERS,
      null,
    );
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
    expect(loadTaskList).toHaveBeenCalledWith(
      "team",
      "open",
      { brand: BRAND, person: PERSON, search: null },
      { key: "due", down: true },
    );
    const kept = `/tasks?view=team&brand=${BRAND}&person=${PERSON}`;
    expect(hrefOf("Due")).toBe(`${kept}&sort=due`);
    expect(hrefOf("Status")).toBe(`${kept}&sort=status`);
    expect(hrefOf("Clear filters")).toBe("/tasks?view=team");
    expect(screen.getByRole("columnheader", { name: "Due" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    // Behind "Filters (3)", so not in the tree of what is shown.
    const field = (name: string) =>
      screen.getByRole("combobox", { name, hidden: true });
    expect(field("Owner")).toHaveValue(PERSON);
    // The priority has no column: its order is chosen here.
    expect(field("Order")).toHaveValue("-due");
    expect(field("Order")).toHaveTextContent("Priority: urgent first");
  });

  it("drops what is no id and no column, and has no person on My tasks", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadTaskList.mockResolvedValue([]);
    render(
      await TasksPage(params({ brand: "x", person: PERSON, sort: "owner" })),
    );
    expect(loadTaskList).toHaveBeenCalledWith("mine", "open", NO_FILTERS, null);
    expect(
      screen.queryByRole("combobox", { name: "Owner", hidden: true }),
    ).toBeNull();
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
