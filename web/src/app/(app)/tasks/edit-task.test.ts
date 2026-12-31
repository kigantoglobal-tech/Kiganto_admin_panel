// P5 tasks: "Edit the task", and what a new task says about its project and its source.
import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { op: string; row: unknown; where: unknown[][] }[] = [];
let result: { data: unknown; error: unknown };
let row: unknown = null;
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ person: { id: "p1" } }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const call = {
        op: "select",
        row: null as unknown,
        where: [] as unknown[][],
      };
      const query = {
        select: () => query,
        insert: (row: unknown) => {
          Object.assign(call, { op: `insert ${table}`, row });
          calls.push(call);
          return query;
        },
        update: (row: unknown) => {
          Object.assign(call, { op: `update ${table}`, row });
          calls.push(call);
          return query;
        },
        eq: (...where: unknown[]) => {
          call.where.push(["eq", ...where]);
          return query;
        },
        is: (...where: unknown[]) => {
          call.where.push(["is", ...where]);
          return query;
        },
        maybeSingle: async () => ({
          data: table === "tasks" ? row : { unit_id: "u1" },
          error: null,
        }),
        single: async () => ({ data: { key: "KG-1" }, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(result).then(resolve),
      };
      return query;
    },
  }),
}));

import { createTask, editTask } from "./actions";
import { editFieldsOf } from "./_lib/schema";

const T = "d0000000-0000-4000-8000-000000000001";
const L1 = "75040000-0000-4000-8000-000000000001";
const L2 = "75040000-0000-4000-8000-000000000002";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
beforeEach(() => {
  calls.length = 0;
  result = { data: [], error: null };
});

it("a new task names its project, and the two sources a person may name", async () => {
  const values = {
    title: "Write the post",
    department_id: T,
    assignee_id: T,
    priority: "normal",
    effort: "s",
    due: "2027-01-04T18:30",
  };
  await createTask({}, form({ ...values, project_id: L2 }));
  await createTask({}, form({ ...values, improvement: "on" }));
  await createTask({}, form({ ...values, improvement: "on", decision_id: L1 }));
  expect(calls[0].row).toMatchObject({ project_id: L2 });
  expect(calls[0].row).not.toHaveProperty("source");
  expect(calls[1].row).toMatchObject({ source: "improvement" });
  expect(calls[2].row).toMatchObject({ source: "decision", source_ref: L1 });
  const own = await createTask({}, form({ ...values, reviewer_id: T }));
  expect(own.fields?.reviewer_id).toMatch(/other than the assignee/);
  expect(calls).toHaveLength(3);
});

describe("editTask", () => {
  const ROW = {
    title: "Write the post",
    description: "Line one\nLine two",
    brand_id: L1,
    project_id: L2,
    assignee_id: T,
    reviewer_id: null,
    due_at: "2027-01-04T13:00:42.5+00:00",
    priority: "normal",
    effort: "s",
    status: "in_progress",
    updated_at: "v7",
  };
  const seen = editFieldsOf(ROW);
  const send = (values: Record<string, string>) =>
    editTask(
      {},
      form({ task_id: T, seen: JSON.stringify(seen), ...seen, ...values }),
    );
  beforeEach(() => {
    row = ROW;
    result = { data: [{ ...ROW, priority: "high" }], error: null };
  });

  it("writes only what was changed, over the row it has just read", async () => {
    // A browser sends the line end as CR LF: that is no change.
    const state = await send({
      priority: "high",
      description: "Line one\r\nLine two",
    });
    expect(state).toEqual({ saved: true, stored: { priority: "high" } });
    expect(calls).toEqual([
      {
        op: "update tasks",
        row: { priority: "high" },
        where: [
          ["eq", "id", T],
          ["eq", "updated_at", "v7"],
        ],
      },
    ]);
    calls.length = 0;
    expect((await send({})).message).toBe("Nothing was changed.");
    expect(calls).toEqual([]);
  });

  it("does not save over what somebody else changed, but beside it", async () => {
    row = { ...ROW, priority: "urgent" };
    const state = await send({ priority: "high" });
    expect(state).toMatchObject({ stale: true, values: { priority: "high" } });
    expect(calls).toEqual([]);
    await send({ title: "New words" });
    expect(calls[0].row).toEqual({ title: "New words" });
  });

  it("with another person it also takes the checker the database named (Q-50)", async () => {
    result = {
      data: [{ ...ROW, assignee_id: L1, reviewer_id: L2 }],
      error: null,
    };
    const state = await send({ assignee_id: L1 });
    expect(calls[0].row).toEqual({ assignee_id: L1 });
    expect(state).toEqual({
      saved: true,
      stored: { assignee_id: L1, reviewer_id: L2 },
    });
  });

  it("says saved when the first press had arrived (P5, F-9)", async () => {
    row = { ...ROW, title: "New title" };
    const state = await send({ title: "New title " });
    expect(state).toEqual({ saved: true, stored: { title: "New title" } });
    expect(calls).toEqual([]);
  });

  it("another client takes the SOW line off, another project the milestone", async () => {
    await send({ brand_id: "", project_id: "" });
    expect(calls[0].row).toEqual({
      brand_id: null,
      sow_item_id: null,
      project_id: null,
      milestone_id: null,
    });
  });

  it("keeps the person and the due time during the review, and leaves a finished task alone", async () => {
    row = { ...ROW, status: "submitted" };
    expect((await send({ due: "2027-02-01T10:00" })).error).toMatch(
      /handed in/,
    );
    expect((await send({ assignee_id: L1 })).error).toMatch(/handed in/);
    row = { ...ROW, status: "closed" };
    expect((await send({ title: "x" })).error).toMatch(/is done/);
    expect(calls).toEqual([]);
  });
});
