// @vitest-environment node
import { beforeEach, expect, it, vi } from "vitest";
import { kpiRow } from "../_lib/testing";
import { loadScorecard, scopeOfOwner } from "./scorecard-data";

const ID = "a0000000-0000-4000-8000-000000000001";
const names: Record<string, Record<string, string> | null> = {};
const calls: [string, Record<string, unknown>][] = [];
let allowed: { data: unknown; error?: unknown } = { data: true };
beforeEach(() => {
  calls.length = 0;
  allowed = { data: true };
  Object.assign(names, {
    people: { display_name: "Asha", full_name: "Asha Test" },
    departments: null,
    business_units: null,
  });
});
const requireMe = vi.fn(async () => ({}));
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push([name, args]);
      return name === "can_see_kpi_scope" ? allowed : { data: [kpiRow()] };
    },
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({ data: names[table] }),
      };
      return chain;
    },
  }),
}));

it("reads one scorecard through kpi_scorecard, as the signed-in person", async () => {
  const card = await loadScorecard(ID, { finished: true });
  expect(requireMe).toHaveBeenCalled();
  expect(card).toMatchObject({
    name: "Asha",
    scope: { type: "person", id: ID },
    tiles: [{ code: "FND-01" }],
  });
  expect(calls.find(([name]) => name === "kpi_scorecard")?.[1]).toEqual({
    p_scope_type: "person",
    p_scope_id: ID,
    p_finished: true,
    p_code: null,
  });
});

it("gives the same answer for a scorecard that is not shown and one that is not there", async () => {
  allowed = { data: false };
  expect(await loadScorecard(ID)).toBeNull();
  allowed = { data: true };
  names.people = null;
  expect(await loadScorecard(ID)).toBeNull();
  expect(await loadScorecard("not-a-uuid")).toBeNull();
});

it("tells a failed read from no access", async () => {
  allowed = { data: null, error: { code: "57014" } };
  expect(await loadScorecard(ID)).toBe("error");
});

it("finds what kind of scorecard a remark's owner is", async () => {
  expect(await scopeOfOwner(ID)).toEqual({ type: "person", id: ID });
  names.people = null;
  names.business_units = { name: "Studio" };
  expect(await scopeOfOwner(ID)).toEqual({ type: "unit", id: ID });
});
