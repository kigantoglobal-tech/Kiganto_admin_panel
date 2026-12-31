import { beforeEach, describe, expect, it, vi } from "vitest";
import { startOf, type TemplateInput } from "./_lib/template-schema";

const requireMe = vi.fn(async () => ({}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT ${to}`);
  },
}));
const db = vi.hoisted(() => ({
  answers: [] as { data: unknown; error: unknown }[],
  calls: [] as unknown[][],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (v: unknown) => unknown) =>
          Promise.resolve(db.answers.shift()).then(done),
      };
      for (const step of [
        "select",
        "insert",
        "update",
        "eq",
        "or",
        "maybeSingle",
      ])
        chain[step] = (...args: unknown[]) => {
          db.calls.push([step, ...args]);
          return chain;
        };
      db.calls.push(["from", table]);
      return chain;
    },
  }),
}));
const { saveTemplate, switchTemplate } = await import("./template-actions");

const ID = "e0000000-0000-4000-8000-000000000001";
const DEPT = "c0000000-0000-4000-8000-000000000001";
const ROW = {
  id: ID,
  name: "Report",
  department_id: DEPT,
  service_id: null,
  recurrence: "FREQ=MONTHLY;BYMONTHDAY=1,15",
  items: [{ title: "Draft it", note: "kept" }],
  brand_id: null as string | null,
  instructions: null as string | null,
  due_time: null as string | null,
  starts_on: null as string | null,
  gives_to: "lead" as const,
  person_id: null as string | null,
  for_role: null as string | null,
};
const NONE = {
  gives_to: "lead",
  person_id: null,
  for_role: null,
  brand_id: null,
  instructions: null,
  due_time: null,
  starts_on: null,
};
const read = (row: object | null, updated_at = "v1") => ({
  data: row && { ...row, updated_at },
  error: null,
});
const input = (over: Partial<TemplateInput> = {}): TemplateInput => ({
  id: ID,
  seen: startOf(ROW).version,
  name: "Report",
  gives: "lead",
  department: DEPT,
  person: "",
  role: "",
  service: "",
  when: "kept",
  days: [],
  date: "",
  brand: "",
  instructions: "",
  time: "",
  start: "",
  tasks: [
    { from: 0, title: "Draft it", effort: "m", offset: "1", reviewer: "" },
  ],
  ...over,
});
const sent = (step: string) =>
  db.calls.filter(([name]) => name === step).map(([, value]) => value);

beforeEach(() => {
  db.answers = [];
  db.calls = [];
  requireMe.mockClear();
});

describe("adding recurring work", () => {
  const fresh = input({
    id: null,
    seen: null,
    when: "week",
    days: ["FR", "MO"],
  });

  it("stores the rule the job reads, and leaves the form", async () => {
    db.answers = [{ data: [{ id: ID }], error: null }];
    await expect(saveTemplate(fresh)).rejects.toThrow(
      `REDIRECT /tasks?tab=templates&added=${ID}`,
    );
    expect(sent("insert")).toEqual([
      {
        name: "Report",
        department_id: DEPT,
        service_id: null,
        ...NONE,
        recurrence: "FREQ=WEEKLY;BYDAY=MO,FR",
        items: [{ title: "Draft it", effort: "m", offset_days: 1 }],
        active: true,
      },
    ]);
  });

  it("stores who gets it, and nothing another choice left in the form", async () => {
    const left = { person: ID, role: "finance" as const, brand: ID };
    for (const [gives, want] of [
      ["lead", { person_id: null, for_role: null, brand_id: ID }],
      ["person", { person_id: ID, for_role: null, brand_id: ID }],
      ["role", { person_id: null, for_role: "finance", brand_id: null }],
      ["brand_managers", { person_id: null, for_role: null, brand_id: null }],
    ] as const) {
      db.calls = [];
      db.answers = [{ data: [{ id: ID }], error: null }];
      await expect(saveTemplate({ ...fresh, ...left, gives })).rejects.toThrow(
        "REDIRECT",
      );
      expect(sent("insert")[0]).toMatchObject({ gives_to: gives, ...want });
    }
  });

  it("puts a refusal about who gets it beside its field", async () => {
    db.answers = [
      {
        data: null,
        error: {
          code: "22023",
          details: "person_id",
          message: "Choose somebody of this department",
        },
      },
    ];
    expect(
      (await saveTemplate({ ...fresh, gives: "person", person: ID })).fields,
    ).toEqual({ person: "Choose somebody of this department." });
  });

  it("a refusal of the database is said in plain words, never in its own", async () => {
    db.answers = [
      { data: null, error: { code: "42501", message: "violates policy x" } },
      { data: null, error: { code: "XX000", message: "boom" } },
    ];
    expect((await saveTemplate(fresh)).error).toMatch(
      /^You cannot set up recurring work for this department/,
    );
    expect((await saveTemplate(fresh)).error).toBe(
      "This could not be saved. Try again in a moment.",
    );
  });

  it("what the database says about the client or the time stands beside that field", async () => {
    const says = (details: string, message: string) => ({
      data: null,
      error: { code: "22023", details, message },
    });
    db.answers = [
      says("brand_id", "Choose a client you work for"),
      says("due_time", "Choose a time in the working day"),
      says("other", "internal words"),
    ];
    expect((await saveTemplate(fresh)).fields).toEqual({
      brand: "Choose a client you work for.",
    });
    expect((await saveTemplate(fresh)).fields).toEqual({
      time: "Choose a time in the working day.",
    });
    expect(JSON.stringify(await saveTemplate(fresh))).not.toMatch(/internal/);
  });

  it("nothing is sent while something is missing", async () => {
    const state = await saveTemplate({ ...fresh, days: [], name: "" });
    expect(state.fields).toEqual({
      name: "Give it a name.",
      days: "Choose at least one day.",
    });
    expect(db.calls).toEqual([]);
  });
});

describe("changing it", () => {
  it("keeps a rule the form cannot show, and what else an entry holds", async () => {
    const stored = {
      ...ROW,
      items: [{ title: "Draft it", effort: "m", offset_days: 1, note: "kept" }],
    };
    db.answers = [read(ROW), { data: [stored], error: null }];
    const state = await saveTemplate(input());
    expect(sent("update")).toEqual([
      {
        name: "Report",
        department_id: DEPT,
        service_id: null,
        ...NONE,
        recurrence: ROW.recurrence,
        items: stored.items,
      },
    ]);
    expect(db.calls).toContainEqual(["eq", "updated_at", "v1"]);
    // The next save of the same form goes over what this one stored.
    expect(state.saved).toBe(true);
    expect(state.stored?.version).toBe(startOf(stored).version);
  });

  it("refuses to save over somebody else's change, and writes nothing", async () => {
    db.answers = [read({ ...ROW, name: "Renamed" })];
    const state = await saveTemplate(input());
    expect(state).toMatchObject({ stale: true });
    expect(state.error).toMatch(/What you typed is still here/);
    expect(sent("update")).toEqual([]);
    db.answers = [read(null)];
    expect((await saveTemplate(input())).stale).toBe(true);
  });

  it("sends the client, the instructions, the time and the first day", async () => {
    const more = {
      brand_id: DEPT,
      instructions: "Open the sheet.",
      due_time: "15:00",
      starts_on: "2027-03-01",
    };
    db.answers = [read(ROW), { data: [{ ...ROW, ...more }], error: null }];
    await saveTemplate(
      input({
        brand: DEPT,
        instructions: " Open the sheet. ",
        time: "15:00",
        start: "2027-03-01",
      }),
    );
    expect(sent("update")[0]).toMatchObject(more);
  });

  it("an old form never empties the new values", async () => {
    // Filled before somebody named a client, and one from before the fields.
    const now = { ...ROW, brand_id: DEPT, instructions: "Theirs" };
    db.answers = [read(now)];
    expect((await saveTemplate(input())).stale).toBe(true);
    const old: Partial<TemplateInput> = input();
    for (const name of ["brand", "instructions", "time", "start"] as const)
      delete old[name];
    expect((await saveTemplate(old as TemplateInput)).error).toMatch(
      /^Nothing was saved/,
    );
    expect(sent("update")).toEqual([]);
  });

  it("a switch in between is no reason to refuse", async () => {
    // Moved between the reading and the writing, but not in what the form has.
    db.answers = [
      read(ROW, "v1"),
      { data: [], error: null },
      read(ROW, "v2"),
      { data: [ROW], error: null },
    ];
    expect((await saveTemplate(input())).saved).toBe(true);
  });

  it("a policy that lets nothing through is a refusal, not an endless try", async () => {
    db.answers = [read(ROW), { data: [], error: null }, read(ROW)];
    expect((await saveTemplate(input())).error).toMatch(/^You cannot set up/);
  });
});

describe("off and on", () => {
  const press = (on: "yes" | "no", id = ID) => {
    const form = new FormData();
    form.set("id", id);
    form.set("on", on);
    return switchTemplate({}, form);
  };

  it("off counts an empty value as on, as the job does", async () => {
    db.answers = [{ data: [{ id: ID }], error: null }];
    expect(await press("no")).toEqual({ saved: true });
    expect(sent("update")).toEqual([{ active: false }]);
    expect(sent("or")).toEqual(["active.is.null,active.eq.true"]);
  });

  it("on again, and says when nothing was changed", async () => {
    db.answers = [
      { data: [{ id: ID }], error: null },
      { data: [], error: null },
      { data: null, error: { code: "42501" } },
    ];
    expect(await press("yes")).toEqual({ saved: true });
    expect(db.calls).toContainEqual(["eq", "active", false]);
    expect((await press("yes")).error).toMatch(/switched on already/);
    expect((await press("yes")).error).toMatch(/^You cannot set up/);
    expect((await press("yes", "x")).error).toBeDefined();
  });

  it("every action asks who is signed in first", async () => {
    requireMe.mockRejectedValue(new Error("signed out"));
    await expect(press("yes")).rejects.toThrow("signed out");
    await expect(saveTemplate(input())).rejects.toThrow("signed out");
    expect(db.calls).toEqual([]);
    requireMe.mockResolvedValue({});
  });
});
