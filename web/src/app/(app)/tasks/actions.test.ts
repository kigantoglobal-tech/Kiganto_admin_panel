import { beforeEach, describe, expect, it, vi } from "vitest";

const calls: { op: string; row: unknown; where: unknown[][] }[] = [];
let result: { data: unknown; error: unknown };
/** As in Next.js: redirect() ends the action. */
let movesPage = false;
const me = vi.hoisted(() => ({ id: "p1" }));
vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ person: me }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((to: string) => {
    if (movesPage) throw new Error(`redirect ${to}`);
  }),
}));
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
        gte: () => query,
        order: () => query,
        limit: () => query,
        is: (...where: unknown[]) => {
          call.where.push(["is", ...where]);
          return query;
        },
        maybeSingle: async () => ({ data: { unit_id: "u1" }, error: null }),
        single: async () => ({ data: { key: "KG-1" }, error: null }),
        then: (resolve: (value: unknown) => unknown) =>
          Promise.resolve(result).then(resolve),
      };
      return query;
    },
  }),
}));

import { REPEAT } from "@/lib/once";
import { FROM_LIST } from "./_lib/schema";
import { createTask, linkTaskToSowLine } from "./actions";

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
  result = { data: [{ id: T, sow_item_id: L2 }], error: null };
});

describe("linkTaskToSowLine", () => {
  it("saves over the line that was seen", async () => {
    expect(
      await linkTaskToSowLine(
        {},
        form({ task_id: T, seen: L1, sow_item_id: L2 }),
      ),
    ).toEqual({ saved: true, stored: { sow_item_id: L2 } });
    expect(calls[0]).toEqual({
      op: "update tasks",
      row: { sow_item_id: L2 },
      where: [
        ["eq", "id", T],
        ["eq", "sow_item_id", L1],
      ],
    });
  });
  it("compares with no line, takes the line off, and says when nothing matched", async () => {
    result = { data: [], error: null };
    const state = await linkTaskToSowLine(
      {},
      form({ task_id: T, seen: "", sow_item_id: "" }),
    );
    expect(state.stale).toBe(true);
    expect(calls[0].row).toEqual({ sow_item_id: null });
    expect(calls[0].where[1]).toEqual(["is", "sow_item_id", null]);
  });
  it("puts the database's refusal in plain words", async () => {
    result = {
      data: null,
      error: {
        code: "42501",
        message: "This SOW line cannot be used for this work. Choose a line",
      },
    };
    const state = await linkTaskToSowLine(
      {},
      form({ task_id: T, seen: "", sow_item_id: L1 }),
    );
    expect(state.error).toMatch(/^Choose a line of this brand's SOW/);
  });
});

it("a new task without a brand names no SOW line", async () => {
  const values = {
    title: "Write the post",
    department_id: T,
    assignee_id: T,
    priority: "normal",
    effort: "s",
    due: "2027-01-04T18:30",
    sow_item_id: L1,
  };
  await createTask({}, form({ ...values, brand_id: "" }));
  await createTask({}, form({ ...values, brand_id: T }));
  expect(
    calls.map((call) => (call.row as { sow_item_id: unknown }).sow_item_id),
  ).toEqual([null, L1]);
});

it("a task filed above the list opens in the list it belongs to", async () => {
  movesPage = true;
  const values = {
    title: "Write the post",
    department_id: T,
    priority: "normal",
    effort: "s",
    due: "2027-01-04T18:30",
    [FROM_LIST]: "1",
  };
  try {
    await expect(
      createTask({}, form({ ...values, assignee_id: T })),
    ).rejects.toThrow("redirect /tasks?view=team&open=KG-1");
    // p1 of the mock is no id, so the assignee is made the reader here.
    me.id = L1;
    await expect(
      createTask({}, form({ ...values, assignee_id: L1 })),
    ).rejects.toThrow("redirect /tasks?view=mine&open=KG-1");
  } finally {
    me.id = "p1";
    movesPage = false;
  }
});

describe("a new task after a press that got no answer (P5, S-1)", () => {
  const values = {
    title: "Write the post",
    description: "Nine captions",
    department_id: T,
    assignee_id: T,
    priority: "normal",
    effort: "s",
    due: "2027-01-04T18:30",
  };
  const made = {
    key: "KG-7",
    title: "Write the post",
    description: "Nine captions",
    department_id: T,
    assignee_id: T,
    reviewer_id: null,
    brand_id: null,
    project_id: null,
    sow_item_id: null,
    priority: "normal",
    effort: "s",
    due_at: "2027-01-04T13:00:00+00:00",
    source: "manual",
    source_ref: null,
  };
  const again = (change = {}) =>
    createTask({}, form({ ...values, [REPEAT]: "yes", ...change }));
  beforeEach(() => {
    movesPage = true;
    return () => {
      movesPage = false;
    };
  });

  it("opens the task of that press", async () => {
    result = { data: [made], error: null };
    await expect(again()).rejects.toThrow("redirect /tasks/KG-7");
    expect(calls).toEqual([]);
  });
  it("knows its own text again, with the line ends of a browser", async () => {
    result = { data: [{ ...made, description: "Nine\r\nten" }], error: null };
    await expect(again({ description: "Nine\nten " })).rejects.toThrow(
      "redirect /tasks/KG-7",
    );
  });
  // F-3: client A's "Monthly report" was opened as if it were client B's.
  it.each([
    ["client", { brand_id: L1 }],
    ["department", { department_id: L1 }],
    ["project", { project_id: L1 }],
    ["SOW line", { brand_id: L1, sow_item_id: L2 }],
    ["reviewer", { reviewer_id: L1 }],
    ["assignee", { assignee_id: L1 }],
    ["decision", { decision_id: L1 }],
    ["improvement", { improvement: "on" }],
    ["text", { description: "Ten captions" }],
    ["due time", { due: "2027-01-05T18:30" }],
    ["priority", { priority: "high" }],
    ["effort", { effort: "m" }],
  ])(
    "another %s: says what is there, saves nothing, and saves it on the next press",
    async (_what, change) => {
      result = { data: [made], error: null };
      const state = await again(change);
      expect(state.error).toMatch(/^Not saved yet\..*this title: KG-7\./);
      expect(state.error).not.toMatch(/already saved/);
      expect(state.values).toMatchObject(change);
      expect(calls).toEqual([]);
      await expect(createTask(state, form(state.values ?? {}))).rejects.toThrow(
        "redirect /tasks/KG-1",
      );
      expect(calls.map((call) => call.op)).toEqual(["insert tasks"]);
    },
  );
  it("finds the task of that press among others with the title", async () => {
    result = {
      data: [{ ...made, key: "KG-9", brand_id: L1 }, made],
      error: null,
    };
    await expect(again()).rejects.toThrow("redirect /tasks/KG-7");
  });
  it("adds it when that press never arrived", async () => {
    result = { data: [], error: null };
    await expect(again()).rejects.toThrow("redirect /tasks/KG-1");
    expect(calls.map((call) => call.op)).toEqual(["insert tasks"]);
  });
  it("adds nothing when it cannot look", async () => {
    result = { data: null, error: { code: "PGRST000", message: "down" } };
    expect((await again()).error).toBeTruthy();
    expect(calls).toEqual([]);
  });
  it("does not look on a first press: two tasks may have one title", async () => {
    result = { data: [made], error: null };
    await expect(createTask({}, form(values))).rejects.toThrow(
      "redirect /tasks/KG-1",
    );
    expect(calls).toHaveLength(1);
  });
});
