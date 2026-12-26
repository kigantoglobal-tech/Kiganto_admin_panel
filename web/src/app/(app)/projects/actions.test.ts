import { beforeEach, describe, expect, it, vi } from "vitest";
import { acceptMilestone } from "./actions";
import { canStillBeAccepted } from "./_lib/milestones";

vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
const revalidatePath = vi.fn();
vi.mock("next/cache", () => ({
  revalidatePath: (...args: unknown[]) => revalidatePath(...args),
}));

const calls: [string, ...unknown[]][] = [];
let result: { data: unknown; error: { code: string } | null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain = {
        update: (value: unknown) => {
          calls.push(["update", value]);
          return chain;
        },
        eq: (column: string, value: unknown) => {
          calls.push(["eq", column, value]);
          return chain;
        },
        select: () => chain,
        maybeSingle: async () => result,
      };
      return chain;
    },
  }),
}));

const ID = "40130000-0000-4000-8000-000000000011";
const form = (id: string, status = "submitted") => {
  const data = new FormData();
  data.set("id", id);
  data.set("status", status);
  return data;
};

beforeEach(() => {
  calls.length = 0;
  revalidatePath.mockReset();
  result = { data: { id: ID }, error: null };
});

describe("acceptMilestone (P4-T01 review M-3)", () => {
  it("changes only the status; the database writes who and when", async () => {
    expect(await acceptMilestone({}, form(ID))).toEqual({ saved: true });
    expect(calls).toEqual([
      ["from", "milestones"],
      ["update", { status: "accepted" }],
      ["eq", "id", ID],
      ["eq", "status", "submitted"],
    ]);
    expect(revalidatePath).toHaveBeenCalledWith("/projects/[code]", "page");
  });

  it("asks nothing for an id that is not one", async () => {
    expect((await acceptMilestone({}, form("x"))).error).toMatch(
      /not be found/,
    );
    expect(calls).toEqual([]);
  });

  it("says who accepts when the database refuses", async () => {
    result = { data: null, error: { code: "42501" } };
    expect((await acceptMilestone({}, form(ID))).error).toMatch(
      /Team Lead or the Account Manager/,
    );
  });

  it("accepts only from the status the person saw, and only an open one", async () => {
    for (const status of ["accepted", "cancelled", "", "anything"])
      expect((await acceptMilestone({}, form(ID, status))).error).toMatch(
        /no longer be accepted/,
      );
    expect(calls).toEqual([]);
    await acceptMilestone({}, form(ID, "planned"));
    expect(calls).toContainEqual(["eq", "status", "planned"]);
  });

  it("does not claim success when no row changed", async () => {
    result = { data: null, error: null };
    const state = await acceptMilestone({}, form(ID));
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/Nothing was changed/);
  });
});

describe("canStillBeAccepted", () => {
  it("is false once accepted or cancelled", () => {
    expect(canStillBeAccepted("accepted")).toBe(false);
    expect(canStillBeAccepted("cancelled")).toBe(false);
    expect(canStillBeAccepted("missed")).toBe(true);
    expect(canStillBeAccepted("submitted")).toBe(true);
  });
});
