import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { rowVersion } from "./_lib/model";
import * as actions from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));

type Result = {
  data: unknown;
  error: { code: string; message?: string } | null;
};
const calls: [string, ...unknown[]][] = [];
let results: Record<string, Result>;
/** Answers given first, in order: a details form reads its row, then saves. */
let queue: Result[] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: unknown) => {
      calls.push(["rpc", name, args]);
      return results[name];
    },
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) =>
          done(queue.shift() ?? results[table]),
      };
      for (const name of [
        "insert",
        "update",
        "eq",
        "limit",
        "select",
        "single",
        "maybeSingle",
      ])
        chain[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return chain;
        };
      return chain;
    },
  }),
}));

const ID = "d0000000-0000-4000-8000-000000000001";
const PERSON = "a0000000-0000-4000-8000-000000000004";
function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const sent = (name: string) =>
  calls.filter(([n]) => n === name).map(([, value]) => value);

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("team_lead", "tech"));
  results = {};
  queue = [];
});

describe("AI and Tech actions", () => {
  it("each check the session before anything else", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    for (const [name, action] of Object.entries(actions))
      await expect(action({}, form({ id: ID })), name).rejects.toThrow(
        "NEXT_REDIRECT /login",
      );
    expect(Object.keys(actions)).toHaveLength(19);
    expect(calls).toEqual([]);
  });

  const NEW = {
    page: "projects",
    team: "seo",
    name: "Store",
    kind: "website",
    brand_id: "",
    owner_id: PERSON,
    status: "planning",
    start_on: "2027-02-01",
    target_end_on: "2027-02-10",
    description: "",
  };
  const STEPS = [
    { name: "Research", due_on: "2027-02-02" },
    { name: "Strategy", due_on: "2027-02-02" },
  ];

  it("files a project with its steps in one call, and opens it where it was asked for", async () => {
    results.create_project = { data: "PRJ-0007", error: null };
    await expect(
      actions.createProject({}, form({ ...NEW, steps: JSON.stringify(STEPS) })),
    ).rejects.toThrow("NEXT_REDIRECT /projects/PRJ-0007");
    expect(calls).toEqual([
      [
        "rpc",
        "create_project",
        {
          p_project: expect.objectContaining({
            department: "seo",
            brand_id: null,
            description: null,
          }),
          p_steps: STEPS,
        },
      ],
    ]);
    await expect(
      actions.createProject({}, form({ ...NEW, page: "tech", team: "tech" })),
    ).rejects.toThrow("NEXT_REDIRECT /tech/projects/PRJ-0007");
    expect(calls[1][2]).toMatchObject({ p_steps: [] });
  });

  it.each([
    ["a step without a day", [{ name: "Research", due_on: "" }], /due day/],
    [
      "steps out of order",
      [...STEPS]
        .reverse()
        .map((s, i) => ({ ...s, due_on: `2027-02-0${5 - i}` })),
      /before it/,
    ],
    [
      "a step before the start",
      [{ name: "Research", due_on: "2027-01-31" }],
      /between/,
    ],
    [
      "a step after the target end",
      [{ name: "Research", due_on: "2027-02-11" }],
      /between/,
    ],
  ])("asks again for %s", async (_what, steps, words) => {
    const answer = await actions.createProject(
      {},
      form({ ...NEW, steps: JSON.stringify(steps) }),
    );
    expect(answer.fields?.steps).toMatch(words);
    expect(answer.values).toMatchObject({ name: "Store" });
    expect(calls).toEqual([]);
  });

  it("says what a refused department and brand mean", async () => {
    results.create_project = { data: null, error: { code: "42501" } };
    expect((await actions.createProject({}, form(NEW))).error).toMatch(
      /another department or brand/,
    );
  });

  describe("a milestone that is there already", () => {
    const ROW = { name: "Beta", due_on: "2027-01-15", updated_at: "v1" };
    const send = (values: Record<string, string>) =>
      actions.saveMilestone(
        {},
        form({
          id: ID,
          seen: JSON.stringify({ name: "Beta", due_on: "2027-01-15" }),
          name: "Beta",
          ...values,
        }),
      );

    it("gets a new day, over the row the form was filled from", async () => {
      queue = [
        { data: ROW, error: null },
        { data: [{ ...ROW, due_on: "2027-01-20" }], error: null },
      ];
      expect(await send({ due_on: "2027-01-20" })).toEqual({
        saved: true,
        version: JSON.stringify({ name: "Beta", due_on: "2027-01-20" }),
      });
      expect(sent("update")).toEqual([{ name: "Beta", due_on: "2027-01-20" }]);
      expect(calls).toContainEqual(["eq", "updated_at", "v1"]);
    });

    it("is not saved over somebody's newer day, and keeps what was typed", async () => {
      queue = [{ data: { ...ROW, due_on: "2027-01-30" }, error: null }];
      expect(await send({ due_on: "2027-01-20" })).toMatchObject({
        stale: true,
        values: { due_on: "2027-01-20" },
      });
      expect(sent("update")).toEqual([]);
    });

    it("changes only the name once it is accepted, and says why the day is refused", async () => {
      queue = [
        { data: ROW, error: null },
        { data: [{ ...ROW, name: "Beta 2" }], error: null },
      ];
      expect((await send({ name: "Beta 2" })).saved).toBe(true);
      expect(sent("update")).toEqual([{ name: "Beta 2" }]);
      queue = [
        { data: ROW, error: null },
        {
          data: null,
          error: {
            code: "42501",
            message:
              "milestones.due_on: the due day of an accepted milestone does not change",
          },
        },
      ];
      expect((await send({ due_on: "2027-01-20" })).error).toMatch(
        /accepted meanwhile/,
      );
      expect((await send({ due_on: "" })).fields?.due_on).toBe("Pick a date.");
    });
  });

  it("takes a step only from where the page showed the project", async () => {
    results.projects = { data: [], error: null };
    const moved = await actions.moveProject(
      {},
      form({ id: ID, to: "done", from: "active" }),
    );
    expect(moved.error).toMatch(/Someone moved this meanwhile/);
    expect(calls).toContainEqual(["eq", "status", "active"]);
    calls.length = 0;
    // The buttons of /tech send no such word: the database knows the steps.
    await actions.moveProject({}, form({ id: ID, to: "uat" }));
    expect(calls).not.toContainEqual(["eq", "status", "active"]);
  });

  it("asks for approval with the approver, and decides through the database", async () => {
    results.projects = { data: [{ id: ID }], error: null };
    expect(
      await actions.askApproval({}, form({ id: ID, approver_id: PERSON })),
    ).toEqual({ saved: true });
    expect(sent("update")[0]).toEqual({
      status: "awaiting_approval",
      approver_id: PERSON,
    });
    results.decide_project_proposal = { data: null, error: null };
    expect(
      await actions.decideProposal(
        {},
        form({
          id: ID,
          decision: "return",
          note: "Add the hosting cost",
          seen: '{"name":"Store","proposal_version":3}',
        }),
      ),
    ).toEqual({ saved: true });
    expect(calls.find(([n]) => n === "rpc")).toEqual([
      "rpc",
      "decide_project_proposal",
      {
        p_project_id: ID,
        p_approve: false,
        p_note: "Add the hosting cost",
        p_seen: { name: "Store", proposal_version: 3 },
      },
    ]);
  });

  it("gives back what was chosen when the database refuses", async () => {
    results.defects = {
      data: null,
      error: {
        code: "22023",
        message:
          "defects.title: looks like a password, key, login or account number; leave it out (G-06, G-07)",
      },
    };
    const values = {
      project_id: ID,
      title: "Cart total",
      severity: "critical",
      reported_on: "2026-12-24",
      owner_id: PERSON,
    };
    const state = await actions.createDefect({}, form(values));
    expect(state.values).toEqual(values);
    expect(state.error).toMatch(/password, key, login/);
  });

  it("treats a row nobody could change as a refusal, not a success", async () => {
    results.defects = { data: [], error: null };
    const state = await actions.moveDefect({}, form({ id: ID, to: "fixed" }));
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/You cannot make this change/);
  });

  it("does not write a column the form did not show", async () => {
    queue = [
      { data: { title: "Cart", updated_at: "t1" }, error: null },
      { data: [{ title: "Cart total", updated_at: "t2" }], error: null },
    ];
    await actions.saveDefect(
      {},
      form({ id: ID, seen: '{"title":"Cart"}', title: "Cart total" }),
    );
    expect(sent("update")[0]).toEqual({ title: "Cart total" });
  });

  const SAVES = [
    [
      "saveProject",
      "projects",
      {
        name: "Store",
        owner_id: PERSON,
        start_on: "",
        target_end_on: "",
        health: "green",
        health_reason: "",
        description: "",
      },
    ],
    ["saveDefect", "defects", { title: "Cart total" }],
    [
      "saveRelease",
      "releases",
      { version: "1.0", released_at: "2026-12-24T18:00", notes: "" },
    ],
    ["saveIncident", "incidents", { severity: "high" }],
    [
      "saveEvaluation",
      "evaluations",
      {
        metric: "accuracy",
        value: "0.9",
        target: "",
        run_at: "2026-12-24T18:00",
        release_id: "",
      },
    ],
  ] as const;
  it.each(SAVES)(
    "%s changes only what still holds what its fields were filled from",
    async (name, table, fields) => {
      const [column] = Object.keys(fields);
      const stored = { [column]: "was", updated_at: "t1" };
      const values = { id: ID, seen: rowVersion(table, stored), ...fields };

      // Someone else changed a column this form writes.
      queue = [{ data: { ...stored, [column]: "theirs" }, error: null }];
      const refused = await actions[name]({}, form(values));
      expect(refused).toMatchObject({ stale: true, values });
      expect(refused.saved).toBeUndefined();
      expect(refused.error).toMatch(/^Nothing was saved/);
      expect(sent("update")).toEqual([]);

      // Someone saved between the look and the change.
      queue = [
        { data: stored, error: null },
        { data: [], error: null },
      ];
      expect(await actions[name]({}, form(values))).toMatchObject({
        stale: true,
      });
      expect(calls).toContainEqual(["eq", "updated_at", "t1"]);

      // Only another form's columns changed: saved, with the new version.
      const saved = { [column]: "mine", updated_at: "t3" };
      queue = [
        { data: { ...stored, status: "live", updated_at: "t2" }, error: null },
        { data: [saved], error: null },
      ];
      expect(await actions[name]({}, form(values))).toEqual({
        saved: true,
        version: rowVersion(table, saved),
      });
      expect(sent("update").at(-1)).not.toHaveProperty("seen");
    },
  );

  it("says in plain words that a proposal changed before it was approved", async () => {
    results.decide_project_proposal = {
      data: null,
      error: {
        code: "22023",
        message:
          "proposal: it changed after this page was opened; read it again, then decide",
      },
    };
    const state = await actions.decideProposal(
      {},
      form({ id: ID, decision: "approve", note: "", seen: "{}" }),
    );
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/The proposal changed after you opened/);
  });

  it("adds a person to a project once", async () => {
    results.project_members = { data: [{ id: "m1" }], error: null };
    const state = await actions.addMember(
      {},
      form({ project_id: ID, person_id: PERSON, role: "" }),
    );
    expect(state.fields?.person_id).toMatch(/already on the project/);
    expect(sent("insert")).toEqual([]);
  });
});
