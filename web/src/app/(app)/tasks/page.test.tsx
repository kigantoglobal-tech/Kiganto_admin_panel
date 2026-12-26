import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { recurrenceText, taskTitles } from "./_lib/templates";
import TasksPage from "./page";
import ProjectsPage from "../projects/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadTaskList = vi.fn();
vi.mock("./_lib/data", () => ({
  loadTaskList: (...args: unknown[]) => loadTaskList(...args),
}));
const loadTemplates = vi.fn();
vi.mock("./_lib/templates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./_lib/templates")>()),
  loadTemplates: () => loadTemplates(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));
const loadProjects = vi.fn();
vi.mock("../projects/_lib/data", () => ({
  loadProjects: () => loadProjects(),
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
// P1-T10's ThreadBadge needs the signed-in shell's PopoverProvider; its own
// tests cover it. Here it is the same button with the same accessible name.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));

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
      expect(loadTaskList).toHaveBeenCalledWith("mine", false);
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

  it("lets the Founder read tasks without a New task link", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team" })));
    expect(screen.getByRole("link", { name: "KG-1001" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
  });

  it.each(["mine", "team", "review"] as const)(
    "gives the Founder a reader's empty hint on the %s view (D14)",
    async (view) => {
      requireMe.mockResolvedValue(meFor("founder"));
      loadTaskList.mockResolvedValue([]);
      render(await TasksPage(params({ view })));
      expect(screen.getByText("No tasks here.")).toBeInTheDocument();
      expect(screen.queryByText(/Use New task/)).toBeNull();
      expect(screen.queryByText(/assigned to you/)).toBeNull();
    },
  );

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
    expect(loadTaskList).toHaveBeenCalledWith("mine", false);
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
    expect(loadTaskList).toHaveBeenCalledWith("review", false);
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
    render(await ProjectsPage());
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
    render(await ProjectsPage());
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
    render(await ProjectsPage());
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
    render(await ProjectsPage());
    expect(
      screen.getByRole("columnheader", { name: "Value" }),
    ).toBeInTheDocument();
    expect(screen.getByText("₹1,25,000")).toBeInTheDocument();
    expect(screen.getByText("Not shown")).toBeInTheDocument();
  });

  it("says what will appear when there is no project", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadProjects.mockResolvedValue([]);
    render(await ProjectsPage());
    expect(
      screen.getByRole("heading", { name: "No projects you can see yet" }),
    ).toBeInTheDocument();
  });
});

describe("/tasks?tab=templates (Get started: recurring tasks)", () => {
  // The page holds one server component of its own here: resolve it.
  const open = async () => {
    const page = (await TasksPage(params({ tab: "templates" }))) as {
      type: () => Promise<React.ReactElement>;
    };
    render(await page.type());
  };
  const TEMPLATE = {
    id: "t1",
    name: "Monthly SEO report",
    department: "SEO",
    recurrence: "FREQ=MONTHLY;BYMONTHDAY=25",
    active: true,
    tasks: ["Draft the report", "Send it"],
  };

  it("shows what is created, when and for whom", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "seo"));
    loadTemplates.mockResolvedValue([
      TEMPLATE,
      { ...TEMPLATE, id: "t2", name: "Old", active: false, tasks: [] },
    ]);
    await open();
    expect(
      screen.getByRole("heading", { level: 1, name: "Recurring work" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Day 25 of every month · SEO")).toBeInTheDocument();
    expect(screen.getByText("Send it")).toBeInTheDocument();
    expect(screen.getByText("Switched off · SEO")).toBeInTheDocument();
    expect(
      screen.getByText("No tasks in it, so it creates nothing."),
    ).toBeInTheDocument();
    expect(loadTaskList).not.toHaveBeenCalled();
  });

  it("an empty list and one that did not load are not the same", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "seo"));
    loadTemplates.mockResolvedValue([]);
    await open();
    expect(screen.getByText("No recurring work yet")).toBeInTheDocument();
    cleanup();
    loadTemplates.mockResolvedValue(null);
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("could not be loaded");
  });

  it("who sees only their own tasks gets those", async () => {
    requireMe.mockResolvedValue(meFor("hr"));
    loadTaskList.mockResolvedValue([]);
    render(await TasksPage(params({ tab: "templates" })));
    expect(
      screen.getByRole("heading", { level: 1, name: "Tasks" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Recurring work" })).toBeNull();
  });

  it.each([
    [null, "Used by hand, not repeated"],
    ["FREQ=DAILY", "Every working day"],
    ["RRULE:FREQ=WEEKLY;BYDAY=MO", "Every Monday"],
    ["freq=weekly;byday=MO,WE,FR", "Every Monday, Wednesday and Friday"],
    ["FREQ=MONTHLY;BYMONTHDAY=1,15", "Days 1 and 15 of every month"],
    ["FREQ=MONTHLY;BYMONTHDAY=-1", "The last day of every month"],
    ["FREQ=YEARLY", 'Not repeated: the rule "FREQ=YEARLY" is not understood'],
    ["FREQ=WEEKLY", 'Not repeated: the rule "FREQ=WEEKLY" is not understood'],
    [
      "FREQ=DAILY;INTERVAL=2",
      'Not repeated: the rule "FREQ=DAILY;INTERVAL=2" is not understood',
    ],
  ])("%s reads as: %s (the job's own rules)", (rule, words) => {
    expect(recurrenceText(rule)).toBe(words);
  });

  it("reads titles only", () => {
    expect(taskTitles([{ title: " A " }, { title: 3 }, null, "b", {}])).toEqual(
      ["A"],
    );
    expect(taskTitles({})).toEqual([]);
  });
});
