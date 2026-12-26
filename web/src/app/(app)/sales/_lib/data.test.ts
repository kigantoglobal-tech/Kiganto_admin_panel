import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import { CALLS_LIMIT, loadDeal, loadPlannedCalls } from "./data";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor("account_manager"),
}));

/** A stand-in for the database client: answers by table, and keeps the filters of each read. */
const ROWS: Record<string, unknown> = {
  opportunities_public: { id: "o1", code: "OPP-0001", brand_id: null },
  sows: [{ id: "s2" }, { id: "s1" }],
  sow_items: [{ id: "l1", sow_id: "s2" }],
};
let reads: { table: string; steps: [string, unknown[]][] }[] = [];
function chain(table: string) {
  const read = { table, steps: [] as [string, unknown[]][] };
  reads.push(read);
  const proxy: unknown = new Proxy(
    {},
    {
      get: (_, name: string) =>
        name === "then"
          ? (resolve: (value: unknown) => void) =>
              resolve({ data: ROWS[table] ?? [], error: null })
          : (...args: unknown[]) => {
              read.steps.push([name, args]);
              return proxy;
            },
    },
  );
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => chain(table),
    rpc: (name: string) => chain(name),
  }),
}));

beforeEach(() => {
  reads = [];
});

describe("planned calls", () => {
  it("drops the oldest when there are too many, and says so", async () => {
    ROWS.calls = Array.from({ length: CALLS_LIMIT + 1 }, (_, index) => ({
      id: `k${index}`,
      owner_id: null,
    }));
    const load = await loadPlannedCalls("today", new Date());
    delete ROWS.calls;
    const read = reads.find((item) => item.table === "calls");
    expect(read?.steps).toContainEqual([
      "order",
      ["scheduled_at", { ascending: false }],
    ]);
    expect(load?.cut).toBe(true);
    // The latest came first; the list is in time order again.
    expect(load?.calls).toHaveLength(CALLS_LIMIT);
    expect(load?.calls.at(-1)?.id).toBe("k0");
  });
});

describe("a deal's SOW lines", () => {
  it("are read for every version, without the lines that were taken off", async () => {
    expect(await loadDeal("OPP-0001")).toMatchObject({
      state: "found",
      sowLines: [{ id: "l1" }],
    });
    const lines = reads.filter((read) => read.table === "sow_items");
    expect(lines).toHaveLength(1);
    expect(lines[0].steps).toContainEqual(["in", ["sow_id", ["s2", "s1"]]]);
    expect(lines[0].steps).toContainEqual(["is", ["archived_at", null]]);
  });
});
