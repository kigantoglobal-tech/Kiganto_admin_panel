import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => ({ role: "sales_head", person: { id: "p1" } }),
}));
const calls: [string, ...unknown[]][] = [];
let allowed: { data: unknown; error: unknown };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string) => {
      calls.push(["rpc", name]);
      return allowed;
    },
    from: (table: string) => {
      calls.push(["from", table]);
      const answer = { data: [], error: null };
      const query: Record<string, unknown> = {
        then: (done: (value: unknown) => void) => done(answer),
        maybeSingle: async () => ({
          data: { contact_email: "fixture@creators.test" },
          error: null,
        }),
      };
      for (const step of ["select", "eq", "is", "gte", "lt", "order", "limit"])
        query[step] = (...args: unknown[]) => {
          calls.push([step, ...args]);
          return query;
        };
      return query;
    },
  }),
}));

const { loadContact, loadCreators } = await import("./data");
const ID = "e2e57000-0000-4000-8000-000000000001";

beforeEach(() => {
  calls.length = 0;
});

describe("loadContact (docs/04 §6)", () => {
  it("does not even ask for the details when the database says no, or cannot say", async () => {
    allowed = { data: false, error: null };
    expect(await loadContact(ID)).toBe("hidden");
    allowed = { data: null, error: { code: "x" } };
    expect(await loadContact(ID)).toBeNull();
    expect(calls).toEqual([
      ["rpc", "can_see_creator_contacts"],
      ["rpc", "can_see_creator_contacts"],
    ]);
  });

  it("reads them through the view that hides them otherwise", async () => {
    allowed = { data: true, error: null };
    expect(await loadContact(ID)).toEqual({
      contact_email: "fixture@creators.test",
    });
    expect(calls).toContainEqual(["from", "creators_public"]);
  });
});

describe("loadCreators", () => {
  it("filters by band without counting a missing number as zero, and selects no contact detail", async () => {
    await loadCreators({ sector: null, platform: null, reach: "under-10k" });
    expect(calls).toContainEqual(["gte", "followers", 0]);
    expect(calls).toContainEqual(["lt", "followers", 10_000]);
    calls.length = 0;
    await loadCreators({ sector: ID, platform: "x", reach: "unknown" });
    expect(calls).toContainEqual(["is", "followers", null]);
    expect(calls).toContainEqual(["eq", "sector_id", ID]);
    expect(String(calls.find((c) => c[0] === "select")?.[1])).not.toMatch(
      /contact|manager/,
    );
  });
});
