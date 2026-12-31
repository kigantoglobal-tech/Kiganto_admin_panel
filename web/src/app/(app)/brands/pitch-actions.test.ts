import { beforeEach, describe, expect, it, vi } from "vitest";

const ME = "a0000000-0000-4000-8000-000000000008";
const requireMe = vi.fn(async () => ({ person: { id: ME } }));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (path: string) => revalidatePath(path),
}));

let result: { data: unknown; error: unknown };
const filters: unknown[][] = [];
const writes: [string, string, Record<string, unknown>][] = [];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const query: Record<string, unknown> = {};
      for (const step of ["select", "eq"])
        query[step] = (...args: unknown[]) => {
          filters.push([step, ...args]);
          return query;
        };
      for (const kind of ["insert", "update"])
        query[kind] = (row: Record<string, unknown>) => {
          writes.push([table, kind, row]);
          return query;
        };
      query.then = (resolve: (v: unknown) => unknown) =>
        Promise.resolve(result).then(resolve);
      return query;
    },
  }),
}));

const { logPitch, pitchNow, setPitchOutcome } = await import("./pitch-actions");

const BRAND = "b0000000-0000-4000-8000-000000000001";
const TEAM = "d0000000-0000-4000-8000-000000000001";
const SERVICE = "50000000-0000-4000-8000-000000000001";
const PITCH = "90000000-0000-4000-8000-000000000001";
const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
};

beforeEach(() => {
  vi.clearAllMocks();
  result = { data: [{ id: PITCH }], error: null };
  writes.length = 0;
  filters.length = 0;
});

describe("one press in the matrix", () => {
  it("logs in the person's own name and sends nothing the database writes", async () => {
    expect(await pitchNow({ brandId: BRAND, departmentId: TEAM })).toEqual({
      ok: true,
    });
    expect(writes).toEqual([
      [
        "service_pitches",
        "insert",
        { brand_id: BRAND, department_id: TEAM, pitched_by: ME },
      ],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/brands");
  });

  it("says that one waits already", async () => {
    result = {
      data: null,
      error: {
        code: "23505",
        message:
          'duplicate key value violates unique constraint "service_pitches_brand_id_department_id_idx"',
      },
    };
    expect(
      await pitchNow({ brandId: BRAND, departmentId: TEAM }),
    ).toMatchObject({ ok: false, error: /^Already pitched/ });
  });

  it("sends nothing that is no id", async () => {
    expect((await pitchNow({ brandId: "x", departmentId: TEAM })).ok).toBe(
      false,
    );
    expect(writes).toEqual([]);
  });
});

describe("the outcome", () => {
  it("changes only the outcome, and only over the one that was shown", async () => {
    expect(
      await setPitchOutcome({
        id: PITCH,
        seen: "waiting",
        outcome: "declined",
      }),
    ).toEqual({ ok: true });
    expect(writes).toEqual([
      ["service_pitches", "update", { outcome: "declined" }],
    ]);
    expect(filters).toContainEqual(["eq", "outcome", "waiting"]);
    expect(filters).toContainEqual(["eq", "id", PITCH]);
  });

  it("a row that did not change is a refusal, not a success", async () => {
    result = { data: [], error: null };
    const answer = await setPitchOutcome({
      id: PITCH,
      seen: "waiting",
      outcome: "accepted",
    });
    expect(answer.ok).toBe(false);
    expect(revalidatePath).not.toHaveBeenCalled();
  });

  it("knows only the outcomes of the enum", async () => {
    expect(
      (await setPitchOutcome({ id: PITCH, seen: "waiting", outcome: "won" }))
        .ok,
    ).toBe(false);
    expect(writes).toEqual([]);
  });
});

describe("the form", () => {
  const VALUES = {
    brand_id: BRAND,
    what: `${TEAM}:${SERVICE}`,
    pitched_on: "2026-12-20",
    note: "  Next quarter ",
  };

  it("saves the service with its team, the day and the note", async () => {
    expect(await logPitch({}, form({ ...VALUES, once_id: PITCH }))).toEqual({
      saved: true,
    });
    expect(writes[0][2]).toEqual({
      id: PITCH,
      brand_id: BRAND,
      department_id: TEAM,
      service_id: SERVICE,
      pitched_by: ME,
      pitched_on: "2026-12-20",
      note: "Next quarter",
    });
  });

  it("without a service it is the team's work in general", async () => {
    await logPitch({}, form({ ...VALUES, what: TEAM, note: "" }));
    expect(writes[0][2]).toMatchObject({ service_id: null, note: null });
  });

  it("gives back what was typed with a refusal", async () => {
    const state = await logPitch(
      {},
      form({ ...VALUES, brand_id: "", what: "" }),
    );
    expect(state.fields).toEqual({
      brand_id: "Choose a brand.",
      what: "Choose what you pitched.",
    });
    expect(state.values?.note).toBe(VALUES.note);
    expect(writes).toEqual([]);
  });
});
