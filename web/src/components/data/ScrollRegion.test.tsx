import { cleanup, render, screen } from "@testing-library/react";
import type { ReactElement } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { axeFindings } from "@/app/(app)/admin/axe-testing";
import { ProblemsTable } from "@/app/(app)/admin/imports/_components/ProblemsTable";
import { RunsTable } from "@/app/(app)/admin/sync-runs/_components/RunsTable";
import type { Run } from "@/app/(app)/admin/sync-runs/_lib/runs";
import { BrandTabs } from "@/app/(app)/brands/_components/BrandParts";
import { TaskBoard, TaskTable } from "@/app/(app)/tasks/_components/TaskList";
import type { TaskListRow } from "@/app/(app)/tasks/_lib/data";
import { ScrollRegion } from "./ScrollRegion";

vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ label }: { label: string }) => (
    <button type="button">{`Remarks on ${label}`}</button>
  ),
}));
afterEach(cleanup);

/** What needs a layout is left to e2e/a11y.spec.ts. */
const faults = (node: ReactElement) =>
  axeFindings(render(<main>{node}</main>).container);

const TASK: TaskListRow = {
  id: "t1",
  key: "KG-1",
  title: "Draft the calendar",
  status: "in_progress",
  priority: "high",
  effort: "m",
  due_at: "2026-12-26T13:00:00Z",
  assignee: { id: "p", name: "Jai T." },
  reviewer: null,
  brand_id: null,
  brand: null,
  department: "Social media",
};
const RUN: Run = {
  id: "r1",
  provider: "google_ads",
  job: "google.insights",
  status: "partial",
  started_at: "2026-12-24T09:00:00Z",
  finished_at: null,
  rows_in: 1,
  rows_upserted: 1,
  rows_failed: 0,
  targets_total: 1,
  targets_failed: 0,
  operations: 5,
  error: "http_403",
  has_more: true,
};
const NOW = new Date("2026-12-26T09:00:00Z");
const list = { rows: [TASK], alerts: new Map(), now: NOW, caption: "My tasks" };

describe("ScrollRegion", () => {
  it("is a named place the keyboard can reach, and keeps hidden text inside", () => {
    render(
      <ScrollRegion label="Wide table" className="bg-card rounded-xl border">
        <p>In it</p>
      </ScrollRegion>,
    );
    const frame = screen.getByRole("region", { name: "Wide table" });
    expect(frame).toHaveAttribute("tabindex", "0");
    expect(frame).toHaveClass(
      "relative",
      "overflow-x-auto",
      "focus-visible:ring-3",
      "bg-card",
      "rounded-xl",
      "border",
    );
    expect(frame).toContainElement(screen.getByText("In it"));
  });

  it("the check does find a fault (it would pass by checking nothing)", async () => {
    expect(await faults(<button type="button" />)).toEqual([
      expect.stringMatching(/^button-name/),
    ]);
  });

  it.each<[string, ReactElement]>([
    [
      "a table of tasks",
      <TaskTable key="t" {...list} sort={null} sortHref={() => "/tasks"} />,
    ],
    ["the task board", <TaskBoard key="b" {...list} />],
    ["the sync runs", <RunsTable key="r" runs={[RUN]} now={NOW} />],
    [
      "the problems of an import",
      <ProblemsTable
        key="p"
        fileName="people.csv"
        problems={[{ row: 2, column: "email", message: "Not an address" }]}
      />,
    ],
    [
      "the tabs of a brand, a row that scrolls and is no region",
      <BrandTabs
        key="n"
        slug="demo"
        current="work"
        tabs={[
          { id: "overview", label: "Overview" },
          { id: "work", label: "Work" },
        ]}
      />,
    ],
  ])("%s passes axe", async (_, node) => {
    expect(await faults(node)).toEqual([]);
  });
});
