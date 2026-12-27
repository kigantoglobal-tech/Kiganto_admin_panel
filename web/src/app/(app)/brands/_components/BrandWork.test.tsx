import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import type { BrandWorkLoad } from "../_lib/work-data";
import { BrandWork, eventText, showsBrandWork } from "./BrandWork";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const loadBrandWork = vi.fn();
const loadBrandTasks = vi.fn();
vi.mock("../_lib/work-data", () => ({
  TASK_LIMIT: 100,
  loadBrandWork: (...args: unknown[]) => loadBrandWork(...args),
  loadBrandTasks: (...args: unknown[]) => loadBrandTasks(...args),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
}));
// ThreadBadge needs the signed-in shell's providers; its own tests cover it.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button" aria-label={`Remarks on ${label}`} />
  ),
}));

// Fictional brand, people and tasks (G-13).
const BRAND = {
  id: "b0000000-0000-4000-8000-000000000001",
  slug: "demo-foods",
  name: "Demo Foods",
};

const OK: BrandWorkLoad = {
  state: "ok",
  lines: [
    {
      person_id: "p1",
      person_name: "Jai T.",
      on_brand: true,
      day: "2026-03-01",
      status: "missing",
      line_id: null,
      task_id: null,
      task_key: null,
      task_title: null,
      task_hidden: false,
      hours: null,
    },
    {
      person_id: "p1",
      person_name: "Jai T.",
      on_brand: true,
      day: "2026-03-02",
      status: "submitted",
      line_id: "l1",
      task_id: "t1",
      task_key: "KG-1001",
      task_title: "Draft the January calendar",
      task_hidden: false,
      hours: 2.5,
    },
    {
      person_id: "p1",
      person_name: "Jai T.",
      on_brand: true,
      day: "2026-03-02",
      status: "submitted",
      line_id: "l2",
      task_id: null,
      task_key: null,
      task_title: null,
      task_hidden: true,
      hours: 1,
    },
  ],
  members: [
    {
      id: "m1",
      person: "Jai T.",
      role: "executor",
      department: "Social media",
      from_date: "2026-01-01",
      to_date: null,
    },
    {
      id: "m2",
      person: "Farhan T.",
      role: "observer",
      department: null,
      from_date: "2025-01-01",
      to_date: "2026-06-30",
    },
  ],
  tasks: [
    {
      id: "t1",
      key: "KG-1001",
      title: "Draft the January calendar",
      status: "in_progress",
      due_at: "2026-03-05T13:00:00Z",
      assignee: "Jai T.",
      assignee_id: "p1",
      events: [
        {
          id: "e1",
          kind: "status",
          from_value: "assigned",
          to_value: "in_progress",
          at: "2026-03-01T05:30:00Z",
          note: null,
          actor: "Jai T.",
        },
      ],
    },
  ],
  tasksCut: false,
  names: new Map([["p1", "Jai T."]]),
};

beforeEach(() => {
  requireMe.mockReset();
  loadBrandWork.mockReset();
  loadBrandTasks.mockReset();
  loadBrandTasks.mockResolvedValue({
    tasks: OK.state === "ok" ? OK.tasks : [],
    tasksCut: false,
    names: new Map(),
  });
});
afterEach(cleanup);

async function show(role: AppRole, load: BrandWorkLoad | null, query = {}) {
  requireMe.mockResolvedValue(meFor(role));
  if (load) loadBrandWork.mockResolvedValue(load);
  const node = await BrandWork({ brand: BRAND, ...query });
  return render(<>{node}</>);
}

describe("Work on this brand", () => {
  it.each<AppRole>([
    "employee",
    "team_lead",
    "sales_head",
    "sales_exec",
    "sales_ops",
    "hr",
    "talent",
    "finance",
    "portal_admin",
    "digital_marketing_head",
    "operations_head",
  ])(
    "is not offered to %s, who gets only the tasks they can read",
    async (role) => {
      await show(role, null);
      expect(loadBrandWork).not.toHaveBeenCalled();
      expect(
        screen.queryByRole("heading", { name: "Work on this brand" }),
      ).not.toBeInTheDocument();
      expect(screen.queryByRole("form")).not.toBeInTheDocument();
      expect(screen.queryByRole("table")).not.toBeInTheDocument();
      expect(
        screen.getByRole("list", { name: "Tasks on the brand" }),
      ).toBeInTheDocument();
    },
  );

  it.each<AppRole>(["founder", "business_head", "account_manager"])(
    "asks the database for %s",
    (role) => {
      expect(showsBrandWork(role)).toBe(true);
    },
  );

  it("shows each person's lines with date, task and hours, a total, and missing days as missing", async () => {
    await show("account_manager", OK, {
      fromParam: "2026-03-01",
      toParam: "2026-03-02",
    });
    expect(
      screen.getByRole("heading", { name: "Work on this brand" }),
    ).toBeInTheDocument();
    const [from, to] = loadBrandWork.mock.calls[0].slice(1);
    expect([from, to]).toEqual(["2026-03-01", "2026-03-02"]);

    const jai = screen.getByRole("table", {
      name: "Jai T.: lines for this brand by day",
    });
    expect(within(jai).getByText("Update not submitted")).toBeInTheDocument();
    expect(
      within(jai).getByRole("link", {
        name: "KG-1001 · Draft the January calendar",
      }),
    ).toHaveAttribute("href", "/tasks/KG-1001");
    expect(within(jai).getByText("2.5 h")).toBeInTheDocument();
    expect(
      within(jai).getByText("A task not shared with you"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("3.5 h in 2 lines · 1 day not submitted"),
    ).toBeInTheDocument();
    // Never zero for the missing day.
    expect(within(jai).queryByText("0 h")).not.toBeInTheDocument();
  });

  it("lists who is assigned, current and past, with role and dates", async () => {
    await show("account_manager", OK);
    const table = screen.getByRole("table", {
      name: "People assigned to the brand, current and past",
    });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(within(rows[1]).getByText("Executor")).toBeInTheDocument();
    expect(within(rows[1]).getByText("Current")).toBeInTheDocument();
    expect(within(rows[2]).getByText("Farhan T.")).toBeInTheDocument();
    expect(within(rows[2]).queryByText("Current")).not.toBeInTheDocument();
    // The sideways-scrolling wrapper is a named, focusable region (axe
    // scrollable-region-focusable at 375 px).
    expect(
      screen.getByRole("region", {
        name: "People assigned to the brand, scrolls sideways",
      }),
    ).toHaveAttribute("tabindex", "0");
  });

  it("lists every task with its status, a remark badge and its history", async () => {
    await show("account_manager", OK);
    const list = screen.getByRole("list", { name: "Tasks on the brand" });
    expect(
      within(list).getByRole("button", {
        name: "Remarks on KG-1001 · Draft the January calendar",
      }),
    ).toBeInTheDocument();
    expect(within(list).getByText("History (1 change)")).toBeInTheDocument();
    expect(
      within(list).getByRole("list", {
        name: "History of KG-1001, oldest first",
      }),
    ).toHaveTextContent("Status Assigned to In progress by Jai T.");
  });

  it("has a labelled date range form that keeps the brand page", async () => {
    await show("founder", OK);
    const form = screen.getByRole("form", {
      name: "Dates for the work on this brand",
    });
    expect(form).toHaveAttribute("action", "/brands/demo-foods");
    // The form keeps the Work tab.
    expect(form.querySelector('input[name="tab"]')).toHaveValue("work");
    expect(within(form).getByLabelText("From")).toHaveAttribute("name", "from");
    expect(within(form).getByLabelText("To")).toHaveAttribute("name", "to");
    expect(
      within(form).getByRole("button", { name: "Show dates" }),
    ).toBeInTheDocument();
  });

  it("says when a range was shortened to 31 days", async () => {
    await show("founder", OK, {
      fromParam: "2020-01-01",
      toParam: "2020-03-31",
    });
    expect(screen.getByRole("status")).toHaveTextContent("At most 31 days");
    const [from, to] = loadBrandWork.mock.calls[0].slice(1);
    expect([from, to]).toEqual(["2020-03-01", "2020-03-31"]);
  });

  it("shows empty states", async () => {
    await show("business_head", {
      ...OK,
      lines: [],
      members: [],
      tasks: [],
    });
    expect(
      screen.getByRole("heading", {
        name: "No one on this brand in these dates",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "No one is assigned yet" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "No tasks on this brand yet" }),
    ).toBeInTheDocument();
  });

  it("shows the no-access panel when the database refuses, without the form", async () => {
    await show("account_manager", { state: "no_access" });
    expect(
      screen.getByRole("heading", {
        name: "You do not have access to the work on this brand",
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("form")).not.toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows the error state with a retry", async () => {
    await show("account_manager", { state: "error" });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The work on this brand could not be loaded",
    );
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
  });
});

describe("eventText", () => {
  const names = new Map([["p9", "Isha T."]]);
  it("names people and words statuses", () => {
    expect(
      eventText(
        {
          id: "e",
          kind: "assignee",
          from_value: "p9",
          to_value: "px",
          at: "2026-03-01T05:30:00Z",
          note: null,
          actor: null,
        },
        names,
      ),
    ).toBe("Assignee Isha T. to Someone you cannot see by the system");
  });
});
