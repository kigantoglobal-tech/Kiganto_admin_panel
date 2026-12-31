import { cleanup, render, screen, within } from "@testing-library/react";
import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { meFor } from "@/components/layout/testing";
import { formatDate } from "@/lib/format";
import { addDays, istToday } from "./_lib/dates";
import UpdatesPage from "./page";

// Fictional records (G-13).
const reads = vi.hoisted(() => ({
  hasReports: vi.fn(),
  updateRequired: vi.fn(),
  loadTimes: vi.fn(),
  loadMyUpdate: vi.fn(),
  loadBoard: vi.fn(),
  loadTaskList: vi.fn(),
}));
const who = vi.hoisted(() => ({
  role: "employee" as "employee" | "team_lead",
}));
vi.mock("./_lib/data", () => ({
  ...reads,
  loadDeptFields: async () => [],
  loadDepartments: async () => [],
  loadUpdate: vi.fn(),
}));
vi.mock("@/app/(app)/tasks/_lib/data", () => ({
  loadTaskList: reads.loadTaskList,
}));
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor(who.role, "social_media"),
}));
vi.mock("@/components/layout/PageBar", () => ({ PageBar: () => null }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("./_components/DailyUpdateForm", () => ({
  DailyUpdateForm: ({ workDate }: { workDate: string }) => (
    <form aria-label="My daily update" data-day={workDate} />
  ),
}));

const TODAY = istToday();
const cell = (
  person_id: string,
  person_name: string,
  day: string,
  status: string,
) => ({
  person_id,
  person_name,
  department_id: null,
  department_name: null,
  day,
  status,
  note: null,
  update_id: null,
  submitted_at: null,
  is_late: null,
});
const task = (n: number, due_at: string) => ({
  id: `t${n}`,
  key: `KG-${n}`,
  title: `Task ${n}`,
  status: "in_progress",
  due_at,
});
const written = (submitted_at: string | null) => ({
  ok: true,
  value: {
    update: submitted_at ? { id: "u1", submitted_at, is_late: false } : null,
    version: null,
    lines: [],
    choices: { tasks: [], brands: [] },
  },
});

beforeEach(() => {
  who.role = "employee";
  for (const read of Object.values(reads)) read.mockReset();
  reads.hasReports.mockResolvedValue(false);
  reads.updateRequired.mockResolvedValue(true);
  reads.loadTimes.mockResolvedValue({ reminder: "12:30 pm", due: "6:30 pm" });
  reads.loadMyUpdate.mockResolvedValue(written(null));
  reads.loadBoard.mockResolvedValue([]);
  reads.loadTaskList.mockResolvedValue([]);
});
afterEach(cleanup);
/** The view is an async server component: resolved before it is rendered. */
async function resolve(node: ReactNode): Promise<ReactNode> {
  if (Array.isArray(node)) return Promise.all(node.map(resolve));
  if (!isValidElement(node)) return node;
  const { type, props } = node as ReactElement<{ children?: ReactNode }>;
  if (typeof type === "function" && type.constructor.name === "AsyncFunction")
    return resolve(await (type as (p: unknown) => Promise<ReactNode>)(props));
  if (props.children === undefined) return node;
  const done = await resolve(props.children);
  return cloneElement(
    node,
    undefined,
    ...(Array.isArray(done) ? done : [done]),
  );
}
const show = async (params = {}) =>
  render(
    await resolve(await UpdatesPage({ searchParams: Promise.resolve(params) })),
  );

it("is one update with two times, both from the settings", async () => {
  await show();
  expect(
    screen.getByRole("heading", { level: 1, name: "Daily update" }),
  ).toBeVisible();
  expect(
    screen.getByText(/reminder comes at 12:30 pm; the update is due by 6:30/),
  ).toBeVisible();
  expect(screen.getAllByRole("form", { name: "My daily update" })).toHaveLength(
    1,
  );
  expect(screen.queryByText("Submitted today.")).toBeNull();
  expect(reads.loadMyUpdate).toHaveBeenCalledExactlyOnceWith(TODAY);
});

it("says nothing of times it could not read, or to who owes no update", async () => {
  reads.loadTimes.mockResolvedValue(null);
  await show();
  expect(screen.queryByText(/reminder comes/)).toBeNull();
  cleanup();
  reads.loadTimes.mockResolvedValue({ reminder: "12:30 pm", due: "6:30 pm" });
  reads.updateRequired.mockResolvedValue(false);
  await show();
  expect(screen.queryByText(/reminder comes/)).toBeNull();
});

it("says in green that today's is in, also while another day is open", async () => {
  const day = addDays(TODAY, -1);
  reads.loadMyUpdate.mockImplementation(async (asked: string) =>
    written(asked === TODAY ? `${TODAY}T08:00:00Z` : null),
  );
  await show({ date: day });
  expect(screen.getByText("Submitted today.")).toHaveClass("text-status-ok");
  expect(screen.getByRole("form")).toHaveAttribute("data-day", day);
});

it("shows my open tasks beside the form, eight and the way to the rest", async () => {
  reads.loadTaskList.mockResolvedValue([
    task(1, "2020-01-01T10:00:00Z"),
    ...Array.from({ length: 8 }, (_, i) => task(i + 2, "2099-01-01T10:00:00Z")),
  ]);
  await show();
  expect(reads.loadTaskList).toHaveBeenCalledWith("mine", "open");
  const tasks = screen.getByRole("region", { name: "Your open tasks" });
  expect(within(tasks).getAllByRole("listitem")).toHaveLength(8);
  expect(within(tasks).getByText(/KG-1 · was due/)).toHaveClass(
    "text-status-critical",
  );
  expect(
    within(tasks).getByRole("link", { name: "See all your open tasks" }),
  ).toHaveAttribute("href", "/tasks?view=mine");
  cleanup();
  reads.loadTaskList.mockResolvedValue(null);
  await show();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Your tasks could not be loaded.",
  );
});

it("a Team Lead sees who of the team is in today; an employee does not", async () => {
  const before = addDays(TODAY, -2);
  reads.loadBoard.mockResolvedValue([
    cell(meFor("team_lead").person.id, "Me", TODAY, "submitted"),
    cell("p1", "Asha T.", before, "late"),
    cell("p1", "Asha T.", TODAY, "missing"),
    cell("p2", "Bala T.", TODAY, "submitted"),
    cell("p3", "Chitra T.", TODAY, "due"),
    cell("p4", "Dev T.", TODAY, "leave"),
  ]);
  await show();
  expect(screen.queryByRole("region", { name: "Team freshness" })).toBeNull();
  cleanup();
  who.role = "team_lead";
  await show();
  expect(await axeFindings(document.body)).toEqual([]);
  const team = screen.getByRole("region", { name: "Team freshness" });
  expect(
    within(team)
      .getAllByRole("listitem")
      .map((line) => line.textContent),
  ).toEqual([
    `Asha T.Update not submitted · last ${formatDate(before)}`,
    "Bala T.Submitted",
    "Chitra T.Due today · none in the 6 days before",
    "Dev T.On leave",
  ]);
});
