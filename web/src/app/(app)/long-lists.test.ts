import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { fakeRest, type Row } from "@/lib/supabase/testing";
import {
  FINISHED_DAYS,
  loadJoiners,
} from "./people/_components/JoinersTable.data";
import { NOT_NEEDED_PREFIX } from "./people/_components/JoinerSetupPanel.schema";
import { loadProjects } from "./projects/_lib/data";
import { LIST_LIMIT, loadTaskList } from "./tasks/_lib/data";

// P5-T01 M-1 and L-6: the API gives at most 1,000 rows an answer and says nothing about the rest. What needs every
// row reads in parts; what shows only some shows the right ones. The stand-in cuts its answers as the API does.
let rest: ReturnType<typeof fakeRest>;
const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const client = { from: (table: string) => rest.from(table) };
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => client }));

const pad = (n: number) => String(n).padStart(5, "0");
const day = (n: number) =>
  new Date(Date.UTC(2026, 0, 1) + n * 86_400_000).toISOString().slice(0, 10);

beforeEach(() => requireMe.mockReset());

describe("the Joiners tab (L-6)", () => {
  const TODAY = day(400);
  const load = async () => {
    const answer = await loadJoiners(client as never, TODAY);
    if (!answer) throw new Error("not read");
    return answer;
  };
  /** Joiner n started on day n; the checklist has `items` lines, all but `open` of them done. */
  const joiners = (
    count: number,
    items: number,
    each: (n: number) => { open?: number; setUp?: boolean; waiting?: boolean },
  ) => {
    const tables: Record<string, Row[]> = {
      joiner_setups_public: [],
      people: [{ id: "boss", full_name: "Hema T.", display_name: null }],
      employee_onboarding_items: [],
      person_setup_steps: [],
      setup_requests: [],
    };
    for (let n = 0; n < count; n += 1) {
      const id = `p${pad(n)}`;
      const { open = 0, setUp = false, waiting = false } = each(n);
      tables.joiner_setups_public.push({
        id: `s${pad(n)}`,
        full_name: `Joiner ${n}`,
        role: "employee",
        status: "created",
        joining_on: day(n),
        person_id: id,
      });
      tables.people.push({
        id,
        full_name: `Joiner ${n}`,
        display_name: null,
        first_sign_in_at: null,
        setup_completed_at: setUp ? `${day(n)}T05:00:00Z` : null,
      });
      for (let i = 0; i < items; i += 1)
        tables.employee_onboarding_items.push({
          id: `${id}-${pad(i)}`,
          person_id: id,
          item: `Item ${i}`,
          owner_id: "boss",
          due_on: day(n + i),
          done_at: i < items - open ? `${day(n)}T05:00:00Z` : null,
        });
      tables.setup_requests.push({
        id: `r${pad(n)}`,
        person_id: id,
        status: waiting ? "pending" : "approved",
        approver_id: "boss",
      });
    }
    return tables;
  };

  it("counts every checklist item of every joiner, also above 1,000", async () => {
    rest = fakeRest(joiners(250, 15, () => ({ open: 4 })));
    const { rows, finished } = await load();
    // The newest is there too: it was only the 200 oldest.
    expect(rows).toHaveLength(250);
    expect(rows.at(-1)?.name).toBe("Joiner 249");
    expect(finished).toBe(0);
    for (const row of rows)
      expect(row.checklist).toEqual({
        done: 11,
        total: 15,
        next: "Item 11",
        nextOwner: "Hema T.",
      });
    expect(Math.max(...rest.asked.map((a) => a.ids))).toBeLessThanOrEqual(100);
  });

  it("leaves out who finished long ago, and only them", async () => {
    const edge = 400 - FINISHED_DAYS;
    const setUp = true;
    const cases: Record<number, Parameters<typeof joiners>[2]> = {};
    cases[1] = () => ({ setUp, open: 1 }); // one item open
    cases[2] = () => ({ setUp, waiting: true }); // an approval waits
    cases[3] = () => ({}); // not set up
    cases[edge] = () => ({ setUp }); // finished, but recent
    rest = fakeRest(
      joiners(edge + 1, 2, (n) => (cases[n] ?? (() => ({ setUp })))(n)),
    );
    const { rows, finished } = await load();
    expect(rows.map((r) => r.name)).toEqual(
      [1, 2, 3, edge].map((n) => `Joiner ${n}`),
    );
    expect(finished).toBe(edge + 1 - 4);
  });

  it("an item a role change made unnecessary keeps nobody on the tab", async () => {
    const tables = joiners(1, 2, () => ({ setUp: true }));
    tables.employee_onboarding_items.push({
      id: "x",
      person_id: "p00000",
      item: `${NOT_NEEDED_PREFIX}Set as department lead`,
      done_at: null,
    });
    rest = fakeRest(tables);
    expect(await load()).toEqual({ rows: [], finished: 1 });
  });
});

it("Projects shows every project: the newest code is the last one", async () => {
  requireMe.mockResolvedValue(meFor("employee"));
  rest = fakeRest({
    projects: Array.from({ length: 1200 }, (_, n) => ({
      id: pad(n),
      code: `PRJ-${pad(n)}`,
      name: `Project ${n}`,
    })),
  });
  const rows = await loadProjects();
  expect(rows).toHaveLength(1200);
  expect(rows?.at(-1)?.code).toBe("PRJ-01199");
});

it("Tasks shows the nearest due first, and with the finished ones not only the oldest", async () => {
  const me = meFor("employee");
  requireMe.mockResolvedValue(me);
  rest = fakeRest({
    tasks: Array.from({ length: 700 }, (_, n) => ({
      id: pad(n),
      key: `KG-${pad(n)}`,
      status: n < 400 ? "closed" : "in_progress",
      due_at: day(n),
      assignee_id: me.person.id,
    })),
  });
  const open = await loadTaskList("mine", "open");
  expect(open?.map((t) => t.key).slice(0, 2)).toEqual(["KG-00400", "KG-00401"]);
  const all = await loadTaskList("mine", "all");
  expect(all).toHaveLength(LIST_LIMIT);
  expect(all?.[0].key).toBe("KG-00500");
  expect(all?.at(-1)?.key).toBe("KG-00699");
});

it("no loader asks for more rows than one answer can hold", () => {
  const src = join(import.meta.dirname, "../..");
  const files = readdirSync(src, { recursive: true, encoding: "utf8" }).filter(
    (name) => /\.tsx?$/.test(name) && !/\.test\./.test(name),
  );
  expect(files.length).toBeGreaterThan(200);
  const over = files.filter((name) =>
    [...readFileSync(join(src, name), "utf8").matchAll(/\.limit\((\d+)/g)].some(
      ([, rows]) => Number(rows) > 1000,
    ),
  );
  expect(over).toEqual([]);
  // Reads every file of src: more than 5 seconds on a busy PC.
}, 60_000);
