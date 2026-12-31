import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { PageBar } from "@/components/layout/PageBar";
import { PageAlerts } from "./PageAlerts";

vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: () => null,
}));
vi.mock("@/components/threads/PageRemarksBar", () => ({
  PageRemarksBar: ({ pageKey }: { pageKey: string }) => (
    <button type="button">Remarks on {pageKey}</button>
  ),
}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: vi.fn() }));
const db = vi.hoisted(() => ({
  answers: {} as Record<string, { data: unknown; error: unknown }>,
  asked: [] as unknown[][],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: object = new Proxy(
        {},
        {
          get: (_, name) =>
            name === "then"
              ? (done: (answer: unknown) => void) => done(db.answers[table])
              : (...args: unknown[]) => {
                  db.asked.push([table, name, ...args]);
                  return query;
                },
        },
      );
      return query;
    },
  }),
}));

const alert = (id: string, link_path: string, more: object = {}) => ({
  id,
  title: `Alert ${id}`,
  detail: "Since two days.",
  severity: "high",
  state: "open",
  first_seen_at: "2026-12-20T05:00:00Z",
  link_path,
  record_type: "task",
  record_id: null,
  brand: null,
  ...more,
});
const alerts = (...rows: object[]) =>
  (db.answers.alerts = { data: rows, error: null });
const show = async (path: string) =>
  render(await PageAlerts({ path, pageKey: "x" }));
const shown = () =>
  screen.queryAllByRole("link").map((link) => link.getAttribute("href"));

beforeEach(() => {
  db.answers = {};
  db.asked = [];
});
afterEach(cleanup);

it("shows the open alerts of the page and of the records under it, with the brand, and opens each on its record", async () => {
  alerts(
    alert("1", "/brands/demo-foods", { brand: { name: "Demo Foods" } }),
    alert("2", "/brands"),
  );
  await show("/brands");
  expect(shown()).toEqual(["/brands/demo-foods?alert=1", "/brands?alert=2"]);
  expect(screen.getByRole("region")).toHaveTextContent("2 alerts on this page");
  expect(screen.getByText("Demo Foods: Alert 1")).toBeInTheDocument();
  expect(db.asked).toContainEqual(["alerts", "eq", "state", "open"]);
  expect(db.asked).toContainEqual([
    "alerts",
    "or",
    "link_path.eq./brands,link_path.like./brands/*",
  ]);
});

it("leaves an alert to the page that has an entry of its own", async () => {
  alerts(alert("1", "/updates"), alert("2", "/updates/weekly"));
  await show("/updates");
  expect(shown()).toEqual(["/updates?alert=1"]);
  // Not even read: a hundred of the other page would leave no room for this one's.
  expect(db.asked).toContainEqual([
    "alerts",
    "neq",
    "link_path",
    "/updates/weekly",
  ]);
  expect(db.asked).toContainEqual([
    "alerts",
    "not",
    "link_path",
    "like",
    "/updates/weekly/%",
  ]);
});

it("puts the projects of Kiganto AI on its page and those of Kiganto Tech on the other", async () => {
  alerts(
    alert("1", "/tech/projects/PRJ-1", {
      record_type: "project",
      record_id: "ai-1",
    }),
    alert("2", "/tech/projects/PRJ-2", {
      record_type: "project",
      record_id: "tech-1",
    }),
  );
  db.answers.projects = { data: [{ id: "ai-1" }], error: null };
  await show("/ai");
  expect(shown()).toEqual(["/tech/projects/PRJ-1?alert=1"]);
  cleanup();
  await show("/tech");
  expect(shown()).toEqual(["/tech/projects/PRJ-2?alert=2"]);
});

it("is not there without an alert, and says so when they could not be read (G-10)", async () => {
  alerts();
  const { container } = await show("/tasks");
  expect(container).toBeEmptyDOMElement();
  cleanup();
  db.answers.alerts = { data: null, error: { message: "down" } };
  await show("/tasks");
  expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
});

it("the page bar has the remarks of every page, and no alerts on the home", () => {
  const bar = PageBar({ pageKey: "reviews" });
  render(bar);
  expect(
    screen.getByRole("button", { name: "Remarks on reviews" }),
  ).toBeInTheDocument();
  expect(db.asked).toEqual([]);
});

it("says which task and which client, not only their numbers", async () => {
  alerts(
    alert("1", "/tasks/KG-1", { record_id: "t1" }),
    alert("2", "/tasks/KG-2", { record_type: "opportunity", record_id: "o1" }),
    alert("3", "/tasks/KG-3", { record_id: "t2" }),
  );
  db.answers.tasks = { data: [{ id: "t1", title: "Write it" }], error: null };
  db.answers.opportunities = {
    data: [{ id: "o1", company_name: "Demo Hotels" }],
    error: null,
  };
  await show("/tasks");
  const [task, deal, unread] = screen.getAllByRole("link");
  expect(task).toHaveTextContent("Alert 1 Write it. Since two days.");
  expect(deal).toHaveTextContent("Demo Hotels: Alert 2 Since two days.");
  expect(unread).toHaveTextContent("Alert 3 Since two days.");
});
