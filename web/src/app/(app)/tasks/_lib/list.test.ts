import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { filtersOf, viewHref } from "@/components/views/model";
import {
  dayWords,
  dueWords,
  readAddress,
  searchFilter,
  TASK_ORDERS,
  TASK_SORTS,
  taskAddress,
} from "./list";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

/** What each query asked for, in order; every answer is empty. */
let asked: { table: string; calls: unknown[][] }[] = [];
let count = 0;
let answers: Record<string, unknown[]> = {};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const one = { table, calls: [] as unknown[][] };
      asked.push(one);
      const query: object = new Proxy(
        {},
        {
          get: (_, name: string) =>
            name === "then"
              ? (done: (value: object) => unknown) =>
                  Promise.resolve({
                    data: answers[table] ?? [],
                    count: (count += 1),
                    error: null,
                  }).then(done)
              : (...args: unknown[]) => {
                  one.calls.push([name, ...args]);
                  return query;
                },
        },
      );
      return query;
    },
  }),
}));

import { loadTaskCounts, loadTaskList, loadTaskSearch } from "./data";

beforeEach(() => {
  asked = [];
  answers = {};
  count = 0;
  requireMe.mockResolvedValue(meFor("team_lead", "seo"));
});

const ID = "b0000000-0000-4000-8000-000000000001";
const read = (
  role: Parameters<typeof readAddress>[0],
  from: Record<string, string>,
) => readAddress(role, (name) => from[name]);

describe("the address of /tasks", () => {
  it("is read back as it was written", () => {
    const at = read("team_lead", {
      view: "team",
      show: "blocked",
      layout: "board",
      brand: ID,
      person: ID,
      q: "Veda & co",
      sort: "-priority",
      new: "1",
      open: "KG-1042",
    });
    const params = new URLSearchParams(taskAddress(at).split("?")[1]);
    expect(read("team_lead", Object.fromEntries(params))).toEqual(at);
  });

  it("keeps the old addresses working", () => {
    expect(read("employee", { view: "review" })).toMatchObject({
      view: "team",
      show: "review",
    });
    expect(read("founder", { view: "mine", finished: "1" })).toMatchObject({
      view: "mine",
      show: "all",
    });
  });

  it("gives who files no task their own tasks and no form, whatever is asked", () => {
    expect(
      read("talent", { view: "review", person: ID, new: "1", show: "done" }),
    ).toMatchObject({
      view: "mine",
      person: null,
      adding: false,
      show: "done",
    });
    // HR checks the work of Talent (Q-48), and files nothing either.
    expect(read("hr", { view: "review", new: "1" })).toMatchObject({
      view: "team",
      show: "review",
      adding: false,
    });
    expect(read("hr", {})).toMatchObject({ view: "mine" });
    // The Head of Sales files tasks since Q-50.
    expect(read("sales_head", { new: "1" })).toMatchObject({
      view: "team",
      adding: true,
    });
  });

  it("drops what is no id, no key and no column", () => {
    expect(
      read("founder", { brand: "x", open: "../x", sort: "owner", show: "x" }),
    ).toMatchObject({ brand: null, open: null, sort: null, show: "open" });
  });

  it("a saved view keeps the tab and the search, never the open row or the form", () => {
    const at = read("founder", {
      view: "team",
      show: "overdue",
      q: "veda",
      open: "KG-1",
      new: "1",
    });
    const kept = filtersOf(
      "tasks",
      new URLSearchParams(taskAddress(at).split("?")[1]),
    );
    expect(viewHref("tasks", kept)).toBe(
      "/tasks?view=team&show=overdue&q=veda",
    );
  });

  it("offers every order of the column heads, both ways", () => {
    expect(TASK_ORDERS.map((order) => order.id).toSorted()).toEqual(
      Object.keys(TASK_SORTS)
        .flatMap((key) => [key, `-${key}`])
        .toSorted(),
    );
  });
});

describe("due in words", () => {
  // 11 pm in India is still the 28th there.
  const now = new Date("2026-12-28T17:30:00Z");
  it.each([
    ["2026-12-28T12:30:00Z", "Today, 6:00 pm"],
    ["2026-12-28T18:31:00Z", "Tomorrow, 12:01 am"],
    ["2026-12-27T12:30:00Z", "Yesterday, 6:00 pm"],
    ["2026-12-25T12:30:00Z", "3 days ago"],
    ["2026-12-30T12:30:00Z", "Wed 30 Dec, 6:00 pm"],
    ["2026-08-03T12:30:00Z", "Mon 3 Aug, 6:00 pm"],
  ])("%s: %s", (at, words) => {
    expect(dueWords(at, now)).toBe(words);
  });

  it("has no word for a day further on", () => {
    expect(dayWords(2)).toBeNull();
  });
});

describe("the search", () => {
  it("takes the signs of LIKE and of the filter as text", () => {
    expect(
      searchFilter('50%_"a\\', { brands: [], people: [], departments: [] }),
    ).toBe(
      String.raw`title.ilike."%50\\%\\_\"a\\\\%",key.ilike."%50\\%\\_\"a\\\\%"`,
    );
  });

  it("finds the brands, people and departments first, and says when there are too many", async () => {
    answers = {
      brands: Array.from({ length: 60 }, (_, n) => ({ id: `b${n}` })),
      people: [{ id: "p1" }, { id: "p2" }],
    };
    const found = await loadTaskSearch("a,b");
    expect(found?.cut).toBe(true);
    expect(found?.filter).toContain('title.ilike."%a,b%"');
    expect(found?.filter).toContain("brand_id.in.(b0,b1,");
    expect(found?.filter).toContain("assignee_id.in.(p1,p2)");
    // An empty list would be a filter that is refused.
    expect(found?.filter).not.toContain("department_id");
  });
});

describe("what the lists ask for", () => {
  const me = "a0000000-0000-4000-8000-000000000001";
  const now = new Date("2026-12-28T06:00:00Z");
  const DONE = "(approved,closed,cancelled)";

  it("Overdue is open and past its time, for the team without my own", async () => {
    await loadTaskList(
      "team",
      "overdue",
      { brand: ID, person: null, search: "title.ilike.x" },
      null,
      now,
    );
    expect(asked[0].calls.slice(1)).toEqual([
      ["neq", "assignee_id", me],
      ["not", "status", "in", DONE],
      ["lt", "due_at", now.toISOString()],
      ["eq", "brand_id", ID],
      ["or", "title.ilike.x"],
      ["order", "due_at", { ascending: true }],
      ["order", "key", { ascending: true }],
      ["limit", 200],
    ]);
  });

  it("every tab counts what its list holds; All is Open and Done", async () => {
    const counts = await loadTaskCounts("mine", undefined, now);
    expect(counts).toEqual({
      open: 1,
      overdue: 2,
      blocked: 3,
      review: 4,
      done: 5,
      all: 6,
    });
    for (const query of asked)
      expect(query.calls).toContainEqual(["eq", "assignee_id", me]);
    expect(asked[2].calls).toContainEqual(["eq", "status", "blocked"]);
    expect(asked[3].calls).toContainEqual([
      "in",
      "status",
      ["submitted", "under_review"],
    ]);
  });
});
