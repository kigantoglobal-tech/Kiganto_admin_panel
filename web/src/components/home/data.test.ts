import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";

/**
 * The home loaders' filters (P1-T19 round 2, L-1). RLS bounds the rows, but a
 * count is only right when the loader asks for the right ones: "my alerts"
 * are the alerts I own, never every alert I may read.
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

const { loadMyAlerts, loadMyTasks, loadMyUpdateToday } = await import("./data");

const me = meFor("employee");

beforeEach(() => {
  calls = [];
  result = { data: [], error: null };
  requireMe.mockReset();
  requireMe.mockResolvedValue(me);
});

describe("loadMyAlerts", () => {
  it("reads only the open alerts the signed-in person owns", async () => {
    await expect(loadMyAlerts()).resolves.toEqual({
      rows: [],
      truncated: false,
    });
    expect(calls).toContainEqual(["from", "alerts"]);
    expect(calls).toContainEqual(["eq", "owner_id", me.person.id]);
    expect(calls).toContainEqual([
      "in",
      "state",
      ["open", "acknowledged", "snoozed"],
    ]);
    // No other person filter widens or replaces it.
    expect(
      calls.filter(
        ([method, column]) => method === "eq" && column !== "owner_id",
      ),
    ).toEqual([]);
  });

  it("says it could not load instead of returning no alerts (G-10)", async () => {
    result = { data: null, error: { message: "permission denied" } };
    await expect(loadMyAlerts()).resolves.toBeNull();
  });
});

describe("loadMyTasks", () => {
  it("reads the tasks assigned to the signed-in person", async () => {
    await loadMyTasks();
    expect(calls).toContainEqual(["from", "tasks"]);
    expect(calls).toContainEqual(["eq", "assignee_id", me.person.id]);
  });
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
