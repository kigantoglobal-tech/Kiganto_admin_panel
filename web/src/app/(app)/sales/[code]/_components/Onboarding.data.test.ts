import { beforeEach, describe, expect, it, vi } from "vitest";
import { istDateKey } from "@/lib/format";
import type { Deal } from "../../_lib/data";
import { loadOnboarding } from "./Onboarding.data";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
let tables: Record<string, { data: unknown; error?: object | null }>;
let filters: string[];
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => {
    const answer = (name: string) => ({
      error: null,
      ...(tables[name] ?? { data: [] }),
    });
    return {
      from: (table: string) => {
        const chain: Record<string, unknown> = {
          then: (done: (value: unknown) => unknown) => done(answer(table)),
        };
        for (const op of ["select", "eq", "in", "lte", "or", "order", "limit"])
          chain[op] = (...args: unknown[]) => {
            if (["eq", "lte", "or"].includes(op))
              filters.push(`${table}.${args.join("=")}`);
            return chain;
          };
        chain.maybeSingle = () => chain;
        return chain;
      },
      rpc: async (name: string) => answer(name),
    };
  },
}));

const as = (role: string, id = "me") =>
  requireMe.mockResolvedValue({ role, person: { id } });
const deal = (extra: Partial<Deal> = {}) =>
  ({ id: "d1", stage: "onboarding", brand_id: "b1", ...extra }) as Deal;
const BRAND = { id: "b1", name: "B", slug: "b", account_manager_id: "me" };
const ITEM = { id: "i1", owner_id: null, done_by: null };

beforeEach(() => {
  filters = [];
  tables = {
    brands: { data: BRAND },
    onboarding_checklist: { data: [ITEM] },
  };
  requireMe.mockReset();
});

describe("the onboarding of a deal", () => {
  it.each([
    ["founder", "x", true],
    ["business_head", "x", true],
    ["sales_head", "x", true],
    ["account_manager", "me", true],
    ["account_manager", "someone else", false],
    ["sales_ops", "me", false],
    ["finance", "me", false],
  ])("is edited by who writes the brand: %s %s %s", async (role, id, may) => {
    as(role, id);
    expect(await loadOnboarding(deal())).toMatchObject({
      state: "started",
      mayEdit: may,
    });
  });

  it("is hidden, not empty, from a role that does not open the brand", async () => {
    as("sales_exec");
    tables.brands = { data: null };
    tables.onboarding_checklist = { data: [] };
    expect(await loadOnboarding(deal())).toEqual({
      state: "hidden",
      mine: false,
    });
    as("account_manager");
    expect(
      await loadOnboarding(deal({ account_manager_id: "me" })),
    ).toMatchObject({ mine: true });
  });

  it("counts the Team Leads who are on the brand today, as the check does", async () => {
    as("business_head");
    await loadOnboarding(deal());
    const today = istDateKey(new Date());
    expect(filters).toContain(`brand_members.from_date=${today}`);
    expect(filters).toContain(
      `brand_members.to_date.is.null,to_date.gte.${today}`,
    );
  });

  it("is an error, not an empty list, when the database does not answer", async () => {
    as("business_head");
    tables.platform_access = { data: null, error: {} };
    expect(await loadOnboarding(deal())).toEqual({ state: "error" });
  });

  it("offers a brand to link only before it, to who writes both, and to an Account Manager their own", async () => {
    tables.brands = { data: [{ id: "b1", name: "B" }] };
    const before = deal({ stage: "sow", brand_id: null });
    as("account_manager");
    expect(await loadOnboarding(before)).toMatchObject({
      state: "before",
      choices: [{ id: "b1" }],
    });
    expect(filters).toContain("brands.account_manager_id=me");
    for (const role of ["sales_exec", "sales_ops", "finance"]) {
      as(role);
      expect(await loadOnboarding(before)).toMatchObject({ choices: null });
    }
    as("founder");
    expect(await loadOnboarding(before)).toMatchObject({
      choices: [{ id: "b1" }],
    });
  });
});
