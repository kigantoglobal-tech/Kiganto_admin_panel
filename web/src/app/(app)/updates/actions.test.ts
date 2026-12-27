import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveDailyUpdate, saveWeeklySummary } from "./actions";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ person: { id: "p1" }, department: null }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

/** The database: what each statement answers, and what was asked of it. */
const db = vi.hoisted(() => ({
  rpc: vi.fn(),
  answers: [] as object[],
  asked: [] as [string, ...unknown[]][],
}));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: db.rpc,
    from: () => {
      const query = new Proxy(
        {},
        {
          get: (_, name: string) =>
            name === "then"
              ? (done: (value: unknown) => void) => done(db.answers.shift())
              : (...args: unknown[]) => {
                  db.asked.push([name, ...args]);
                  return query;
                },
        },
      );
      return query;
    },
  }),
}));

const V1 = "2027-01-04T10:00:00.123456+00:00";
const V2 = "2027-01-04T11:00:00.5+00:00";
const TASK = "d0000000-0000-4000-8000-000000000001";
const LINES = JSON.stringify([
  { key: "new-1", pick: `task:${TASK}`, hours: "2.5" },
]);
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
};
const daily = (over = {}) =>
  saveDailyUpdate(
    {},
    form({
      work_date: "2027-01-04",
      intent: "draft",
      completed: "Captions",
      seen: V1,
      lines: LINES,
      ...over,
    }),
  );
const weekly = (over = {}) =>
  saveWeeklySummary(
    {},
    form({
      department_id: "a0000000-0000-4000-8000-000000000099",
      week_start: "2027-01-04",
      intent: "save",
      milestones: "Done",
      deliverables: "Sent",
      next_priorities: "Next",
      seen: V1,
      ...over,
    }),
  );

beforeEach(() => {
  db.rpc.mockReset();
  db.answers.length = 0;
  db.asked.length = 0;
});

describe("saveDailyUpdate", () => {
  it("sends text, lines and the version it was filled from in one call", async () => {
    db.rpc.mockResolvedValue({
      data: { version: V2, submitted: false },
      error: null,
    });
    expect(await daily()).toEqual({ done: "draft", stored: { version: V2 } });
    expect(db.rpc).toHaveBeenCalledExactlyOnceWith(
      "save_daily_update",
      expect.objectContaining({
        p_day: "2027-01-04",
        p_submit: false,
        p_lines: [{ task_id: TASK, hours: 2.5 }],
        p_seen: V1,
      }),
    );
  });

  it("sends nothing while a line is wrong", async () => {
    const lines = LINES.replace("2.5", "30");
    const state = await daily({ lines });
    expect(state.fields?.["lines.new-1"]).toContain("up to 24");
    expect(state.values?.completed).toBe("Captions");
    expect(db.rpc).not.toHaveBeenCalled();
  });

  it("says that an older form was refused", async () => {
    db.rpc.mockResolvedValue({
      data: null,
      error: { code: "P0001", details: "stale", message: "x" },
    });
    const state = await daily();
    expect(state).toMatchObject({ stale: true });
    expect(state.error).toContain("Nothing was saved");
    expect(state.done).toBeUndefined();
    // The press before it was never answered.
    expect((await daily({ after_no_answer: "yes" })).error).toContain(
      "What you sent before did arrive",
    );
  });

  it("shows which line the person may not use", async () => {
    db.rpc.mockResolvedValue({
      data: null,
      error: { code: "42501", details: TASK, message: "x" },
    });
    expect((await daily()).fields?.["lines.new-1"]).toContain(
      "Take this line off",
    );
  });
});

describe("saveWeeklySummary", () => {
  const written = {
    data: [{ updated_at: V2, submitted_at: V1 }],
    error: null,
  };

  it("writes over the version the form was filled from, and no other", async () => {
    db.answers.push(written);
    expect(await weekly()).toEqual({ done: "saved", stored: { version: V2 } });
    expect(db.asked).toContainEqual(["eq", "updated_at", V1]);
  });

  it("adds the first one", async () => {
    db.answers.push(written);
    expect(await weekly({ seen: "", intent: "submit" })).toMatchObject({
      done: "submitted",
    });
    expect(db.asked.map(([name]) => name)).toEqual(["insert", "select"]);
  });

  it("never says saved when no row was written: it changed since", async () => {
    db.answers.push(
      { data: [], error: null },
      { data: { updated_at: V2 }, error: null },
    );
    const state = await weekly();
    expect(state).toMatchObject({ stale: true });
    expect(state.done).toBeUndefined();
    expect(state.values?.milestones).toBe("Done");
  });

  it("never says saved when no row was written: they lead the department no more", async () => {
    db.answers.push(
      { data: [], error: null },
      { data: { updated_at: V1 }, error: null },
    );
    const state = await weekly();
    expect(state.done).toBeUndefined();
    expect(state.stale).toBeUndefined();
    expect(state.error).toBe(
      "Only the department's Team Lead writes its weekly summary.",
    );
  });

  it("does not write over a summary somebody else began", async () => {
    db.answers.push({ data: null, error: { code: "23505", message: "x" } });
    expect(await weekly({ seen: "" })).toMatchObject({ stale: true });
  });
});
