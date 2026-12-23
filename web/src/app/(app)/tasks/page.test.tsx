import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import TasksPage from "./page";
import ProjectsPage from "../projects/page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadTaskList = vi.fn();
vi.mock("./_lib/data", () => ({
  loadTaskList: (...args: unknown[]) => loadTaskList(...args),
}));
const loadProjects = vi.fn();
vi.mock("../projects/_lib/data", () => ({
  loadProjects: () => loadProjects(),
}));
vi.mock("./_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
vi.mock("next/navigation", () => ({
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
  it("shows the no-access panel to the Portal Admin and reads nothing", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    render(await TasksPage(params()));
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeInTheDocument();
    expect(loadTaskList).not.toHaveBeenCalled();
  });

  it.each(["hr", "talent", "finance"] as const)(
    "shows the no-access panel to %s (docs/04 §3: no task access)",
    async (role) => {
      requireMe.mockResolvedValue(meFor(role));
      render(await TasksPage(params()));
      expect(
        screen.getByRole("heading", { name: "You do not have access to this" }),
      ).toBeInTheDocument();
      expect(loadTaskList).not.toHaveBeenCalled();
    },
  );

  it("lets the Founder read tasks without a New task link", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    loadTaskList.mockResolvedValue([ROW]);
    render(await TasksPage(params({ view: "team" })));
    expect(screen.getByRole("link", { name: "KG-1001" })).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "New task" })).toBeNull();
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

  it("shows value in rupees with Indian grouping to the Team Lead", async () => {
    requireMe.mockResolvedValue(meFor("team_lead", "social_media"));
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

  it("hides the value column from the Account Manager, and names a hidden brand", async () => {
    requireMe.mockResolvedValue(meFor("account_manager"));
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

  it("says what will appear when there is no project", async () => {
    requireMe.mockResolvedValue(meFor("employee", "social_media"));
    loadProjects.mockResolvedValue([]);
    render(await ProjectsPage());
    expect(
      screen.getByRole("heading", { name: "No projects you can see yet" }),
    ).toBeInTheDocument();
  });
});
