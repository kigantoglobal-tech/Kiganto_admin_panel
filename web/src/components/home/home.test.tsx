import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

const requireMe = vi.fn();
const data = {
  loadMyTasks: vi.fn(),
  loadMyAlerts: vi.fn(),
  loadMyUpdateToday: vi.fn(),
  loadUnitGrid: vi.fn(),
};

vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("./data", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./data")>()),
  loadMyTasks: () => data.loadMyTasks(),
  loadMyAlerts: () => data.loadMyAlerts(),
  loadMyUpdateToday: () => data.loadMyUpdateToday(),
  loadUnitGrid: () => data.loadUnitGrid(),
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/app/(app)/tasks/_shared/alert-badges", () => ({
  loadAlertBadges: async () => new Map(),
}));
// The real badge needs the remarks layer (PopoverProvider); a marker with the same key here.
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: (props: {
    recordType: string;
    recordId: string | null;
    anchor?: string | null;
    label: string;
  }) => (
    <button
      type="button"
      aria-label={`Remarks on ${props.label}`}
      data-badge={`${props.recordType}:${props.recordId ?? ""}${props.anchor ? `:${props.anchor}` : ""}`}
    />
  ),
}));

const { MyAlertsSection, MyTasksSection, MyUpdateSection } =
  await import("./sections");
const { UnitGrid } = await import("./UnitGrid");

const now = new Date("2026-12-24T06:30:00Z");
const ctx = { me: meFor("employee"), now, today: "2026-12-24" };

beforeEach(() => {
  requireMe.mockReset();
  requireMe.mockResolvedValue(ctx.me);
  for (const fn of Object.values(data)) fn.mockReset();
});
afterEach(cleanup);

function count(key: string) {
  return document.querySelector(`[data-count="${key}"]`);
}

describe("My tasks", () => {
  it("shows the counts as links named by their visible text, and a remark badge on every row", async () => {
    data.loadMyTasks.mockResolvedValue({
      truncated: false,
      rows: [
        {
          id: "11111111-1111-4111-8111-111111111111",
          key: "KG-1001",
          title: "Write the captions",
          status: "assigned",
          due_at: "2026-12-23T13:00:00Z",
          assignee: null,
          brand: null,
        },
        {
          id: "22222222-2222-4222-8222-222222222222",
          key: "KG-1002",
          title: "Post the reel",
          status: "submitted",
          due_at: "2026-12-24T13:00:00Z",
          assignee: null,
          brand: null,
        },
      ],
    });
    render(await MyTasksSection({ ctx }));
    expect(
      screen.getByRole("heading", { level: 2, name: "My tasks" }),
    ).toBeInTheDocument();
    expect(count("my-overdue")).toHaveAttribute("data-value", "1");
    expect(count("my-due-today")).toHaveAttribute("data-value", "1");
    expect(count("my-waiting-approval")).toHaveAttribute("data-value", "1");
    expect(count("my-open")).toHaveAttribute("data-value", "2");
    expect(screen.getByRole("link", { name: "1 Overdue" })).toHaveAttribute(
      "href",
      "/tasks?view=mine",
    );
    const list = screen.getByRole("list", {
      name: "My tasks, nearest due first",
    });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(
      within(list).getByRole("button", {
        name: "Remarks on KG-1001 · Write the captions",
      }),
    ).toHaveAttribute(
      "data-badge",
      "task:11111111-1111-4111-8111-111111111111",
    );
    expect(within(list).getByText(/Overdue, was due/)).toBeInTheDocument();
  });

  it("says the tasks could not be loaded instead of showing 0 (G-10)", async () => {
    data.loadMyTasks.mockResolvedValue(null);
    render(await MyTasksSection({ ctx }));
    expect(
      screen.getByText(
        "Your tasks could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
    expect(count("my-overdue")).toBeNull();
  });

  it("has an empty state", async () => {
    data.loadMyTasks.mockResolvedValue({ truncated: false, rows: [] });
    render(await MyTasksSection({ ctx }));
    expect(screen.getByText(/No open tasks for you/)).toBeInTheDocument();
    expect(count("my-open")).toHaveAttribute("data-value", "0");
  });
});

describe("Today's update", () => {
  it.each([
    [
      { required: true, status: "due", update: null },
      "Not submitted yet. It is due today.",
    ],
    [
      { required: true, status: "missing", update: null },
      "Update not submitted.",
    ],
    [{ required: true, status: "leave", update: null }, "On leave."],
    [
      { required: false, status: null, update: null },
      "You do not need to submit daily updates. You can still write one.",
    ],
    [{ required: true, status: null, update: null }, "Not due today."],
  ])("%o reads %s", async (loaded, text) => {
    data.loadMyUpdateToday.mockResolvedValue(loaded);
    render(await MyUpdateSection({ ctx }));
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Write today's update" }),
    ).toHaveAttribute("href", "/updates?view=mine");
  });

  it("shows a submitted update with its remark badge", async () => {
    data.loadMyUpdateToday.mockResolvedValue({
      required: true,
      status: "submitted",
      update: {
        id: "33333333-3333-4333-8333-333333333333",
        submitted_at: "2026-12-24T05:00:00Z",
        is_late: false,
      },
    });
    render(await MyUpdateSection({ ctx }));
    expect(
      screen.getByText(/^Submitted Thu 24 Dec, 10:30 am\.$/),
    ).toBeInTheDocument();
    expect(
      document.querySelector(
        '[data-badge="daily_update:33333333-3333-4333-8333-333333333333"]',
      ),
    ).not.toBeNull();
  });
});

describe("My open alerts", () => {
  it("counts by severity (plain tiles, no page yet) and lists the highest first with remark badges", async () => {
    data.loadMyAlerts.mockResolvedValue({
      truncated: false,
      rows: [
        {
          id: "44444444-4444-4444-8444-444444444444",
          rule_code: "task_overdue",
          severity: "medium",
          state: "open",
          title: "KG-1001 is overdue",
          detail: "Assigned to Jai T., due Tue 23 Dec.",
          link_path: "/tasks/KG-1001",
          link_query: null,
          first_seen_at: "2026-12-23T14:00:00Z",
          escalation_level: 0,
        },
        {
          id: "55555555-5555-4555-8555-555555555555",
          rule_code: "x",
          severity: "high",
          state: "acknowledged",
          title: "Something else",
          detail: "Detail",
          link_path: "//evil.example",
          link_query: null,
          first_seen_at: "2026-12-24T01:00:00Z",
          escalation_level: 1,
        },
      ],
    });
    render(await MyAlertsSection({ ctx }));
    expect(count("my-alerts-high")).toHaveAttribute("data-value", "1");
    expect(count("my-alerts-medium")).toHaveAttribute("data-value", "1");
    expect(count("my-alerts-critical")?.tagName).toBe("DIV");
    const items = within(
      screen.getByRole("list", { name: "My open alerts, highest first" }),
    ).getAllByRole("listitem");
    expect(items[0]).toHaveAttribute(
      "data-alert",
      "55555555-5555-4555-8555-555555555555",
    );
    expect(within(items[0]).getByRole("link")).toHaveAttribute("href", "/");
    expect(within(items[1]).getByRole("link")).toHaveAttribute(
      "href",
      "/tasks/KG-1001",
    );
    expect(
      document.querySelector(
        '[data-badge="alert:44444444-4444-4444-8444-444444444444"]',
      ),
    ).not.toBeNull();
  });
});

describe("Founder and Business Head unit grid", () => {
  it("shows the four units with real work counts and placeholders, never invented numbers", async () => {
    const unit = (code: string, name: string, overdue: number) => ({
      code,
      name,
      tagline: null,
      overdueTasks: overdue,
      alerts: { critical: 0, high: 1, medium: 2, low: 0 },
    });
    data.loadUnitGrid.mockResolvedValue({
      units: [
        unit("agency", "Kiganto Agency", 4),
        unit("studio", "Kiganto Studio", 0),
        unit("ai_studio", "Kiganto AI Studio", 1),
        unit("tech", "Kiganto Tech", 2),
      ],
      alertsOutsideUnits: 3,
      truncated: false,
    });
    render(await UnitGrid({ ctx: { ...ctx, me: meFor("founder") } }));
    const cards = within(
      screen.getByRole("list", { name: "Business units" }),
    ).getAllByRole("listitem");
    expect(cards.map((c) => c.getAttribute("data-unit"))).toEqual([
      "agency",
      "studio",
      "ai_studio",
      "tech",
    ]);
    expect(count("unit-agency-overdue")).toHaveAttribute("data-value", "4");
    // No unit filter on /tasks yet: the unit's number is not a link to every unit's tasks (I-3).
    expect(count("unit-agency-overdue")?.tagName).toBe("DIV");
    expect(count("unit-agency-alerts")).toHaveAttribute("data-value", "3");
    for (const card of cards) {
      expect(within(card).getAllByText("Not available yet")).toHaveLength(3);
      expect(within(card).getByText("Revenue booked")).toBeInTheDocument();
      expect(card.querySelector("[data-badge^='page::unit:']")).not.toBeNull();
    }
    expect(
      screen.getByText(/3 open alerts belong to shared/),
    ).toBeInTheDocument();
  });

  it("says when the unit counts could not be read", async () => {
    data.loadUnitGrid.mockResolvedValue(null);
    render(await UnitGrid({ ctx }));
    expect(
      screen.getByText(
        "The unit counts could not be loaded. Try again in a moment.",
      ),
    ).toBeInTheDocument();
  });
});

/**
 * Every exported loader in components/home calls requireMe() first (P1-T08:
 * data loaders under (app) do; require-me.test.ts scans pages and Server
 * Functions, this scans the home's own loader and section modules).
 */
describe("home loaders and sections call requireMe()", () => {
  const dir = dirname(fileURLToPath(import.meta.url));
  const modules = readdirSync(dir).filter(
    (f) =>
      /\.tsx?$/.test(f) &&
      !f.includes(".test.") &&
      f !== "model.ts" &&
      f !== "parts.tsx",
  );

  it("finds the modules", () => {
    expect(modules).toEqual(
      expect.arrayContaining(["data.ts", "sections.tsx", "UnitGrid.tsx"]),
    );
  });

  it.each(modules)(
    "%s: every exported async function starts with await requireMe()",
    (file) => {
      const lines = readFileSync(join(dir, file), "utf8").split("\n");
      const bodies: [string, string][] = [];
      lines.forEach((line, i) => {
        const name = /^export async function (\w+)/.exec(line)?.[1];
        if (!name) return;
        // The signature ends on the first column-0 line ending in ") {" or "> {".
        let j = i;
        while (j < lines.length && !/^\S.*[)>] \{$/.test(lines[j])) j += 1;
        let k = j + 1;
        while (k < lines.length && lines[k].trim() === "") k += 1;
        bodies.push([name, lines[k] ?? ""]);
      });
      for (const [name, first] of bodies) {
        expect(
          /^ {2}(const me = )?await requireMe\(\);$/.test(first),
          `${file} ${name}: ${first}`,
        ).toBe(true);
      }
      if (bodies.length > 0) {
        expect(lines.join("\n")).toContain('from "@/lib/auth/require-me"');
      }
    },
  );
});
