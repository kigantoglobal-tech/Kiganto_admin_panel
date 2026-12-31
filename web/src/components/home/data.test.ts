import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

/**
 * What the home's loaders ask for, and how they tell "not of the role" and
 * "could not be read" apart. RLS bounds the rows.
 */

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

type Call = [string, ...unknown[]];
let calls: Call[] = [];
let result: { data: unknown; error: unknown } = { data: [], error: null };

/** A query builder that records every call and resolves to `result`. */
function builder(): unknown {
  const target = {
    then: (resolve: (value: unknown) => unknown) => resolve(result),
  };
  return new Proxy(target, {
    get(obj, prop: string) {
      if (prop === "then") return obj.then;
      return (...args: unknown[]) => {
        calls.push([prop, ...args]);
        return builder();
      };
    },
  });
}

vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: (name: string) => {
      calls.push(["rpc", name]);
      return builder();
    },
    from: (table: string) => {
      calls.push(["from", table]);
      return builder();
    },
  }),
}));

const {
  loadCrossSell,
  loadFigures,
  loadHomeWork,
  loadMyUpdateToday,
  PITCH_WORDS,
} = await import("./data");

const me = meFor("employee");

beforeEach(() => {
  calls = [];
  result = { data: [], error: null };
  requireMe.mockReset();
  requireMe.mockResolvedValue(me);
});

describe("loadMyUpdateToday", () => {
  it("asks the board for my own day only, so a big board cannot cut it off (Q-11)", async () => {
    await loadMyUpdateToday("2026-12-24");
    const board = calls.findIndex(
      ([m, a]) => m === "rpc" && a === "daily_update_board",
    );
    expect(board).toBeGreaterThan(-1);
    expect(calls.slice(board)).toContainEqual([
      "eq",
      "person_id",
      me.person.id,
    ]);
  });
});

describe("loadFigures", () => {
  const num = (n: number, amount: number | null = null, missing = 0) => ({
    n,
    amount,
    missing,
    oldest: null,
  });

  it("gives the strip of the role in order, a sum with what is not in it", async () => {
    requireMe.mockResolvedValue(meFor("founder"));
    result = {
      data: {
        tiles: {
          "brands-active": { ...num(12), keys: {} },
          "unit-revenue": { ...num(9, 41000001, 1), keys: {} },
          "spend-today": { ...num(3, null, 3), keys: {} },
          "scope-blocked": { ...num(0), keys: {} },
        },
      },
      error: null,
    };
    const cells = await loadFigures();
    expect(cells?.map((c) => [c.label, c.value, c.missing])).toEqual([
      ["Active brands", 12, 0],
      ["Monthly billing", 41000001, 1],
      // No account was read: not known, never 0 (G-10).
      ["Ad spend today", null, 3],
      // The database did not answer these: not known either.
      ["Overdue", null, 0],
      ["Blocked", 0, 0],
      ["Alerts", null, 0],
      ["Decisions open", null, 0],
    ]);
  });

  it("takes one part of a tile, and a part nobody is in is 0", async () => {
    requireMe.mockResolvedValue(meFor("portal_admin"));
    result = {
      data: {
        tiles: {
          "people-mapped": { ...num(14), keys: { mapped: num(14) } },
          "people-setup": { ...num(0), keys: {} },
        },
      },
      error: null,
    };
    expect((await loadFigures())?.map((c) => c.value)).toEqual([14, 0]);
  });

  it("says it could not load instead of a strip of zeros", async () => {
    result = { data: null, error: { message: "timeout" } };
    await expect(loadFigures()).resolves.toBeNull();
  });
});

describe("a block of the home", () => {
  it("tells what is not of the role from what could not be read", async () => {
    result = { data: null, error: null };
    await expect(loadCrossSell()).resolves.toBe("none");
    result = { data: null, error: { message: "timeout" } };
    await expect(loadHomeWork()).resolves.toBeNull();
  });
});

describe("the ideas of the pitch list", () => {
  it("have words for every rule of private.pitch_ideas, neither more nor fewer", () => {
    const sql = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        "../../../../supabase/migrations/20261228031000_50_home_blocks.sql",
      ),
      "utf8",
    );
    const text = sql.slice(
      sql.indexOf("create function private.pitch_ideas("),
      sql.indexOf("comment on function private.pitch_ideas("),
    );
    const ideas = [...text.matchAll(/\(\d, '([a-z_]+:[a-z_]+)'/g)].map(
      (m) => m[1],
    );
    expect(ideas.length).toBe(6);
    expect(Object.keys(PITCH_WORDS).sort()).toEqual(ideas.sort());
  });
});
