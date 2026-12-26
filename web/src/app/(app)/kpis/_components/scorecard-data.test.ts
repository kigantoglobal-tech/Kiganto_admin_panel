import { expect, it, vi } from "vitest";
import { loadScorecard } from "./scorecard-data";

const ID = "a0000000-0000-4000-8000-000000000001";
const NOT_CALCULATED = [{ by: "status", key: "not_calculated", num: 1 }];
const rows: Record<string, unknown> = {
  people: { id: ID, display_name: "Asha", full_name: "Asha", role: "founder" },
  kpi_definitions: ["FND-01", "FND-04"].map((code) => ({
    code,
    name: code,
    formula: "",
    unit: "count",
    cadence: "week",
  })),
  kpi_measurements: [
    {
      kpi_code: "FND-01",
      actual_value: 2,
      data_complete: false,
      breakdown: NOT_CALCULATED,
    },
    {
      kpi_code: "FND-04",
      actual_value: 5,
      data_complete: true,
      breakdown: [{ by: "stage", key: "lead", num: 1 }],
    },
  ],
};
const selected: Record<string, string> = {};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    rpc: async () => ({ data: true }),
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (v: unknown) => void) => done({ data: rows[table] }),
      };
      for (const step of ["eq", "order", "limit", "maybeSingle"])
        chain[step] = () => chain;
      chain.select = (columns: string) => {
        selected[table] = columns;
        return chain;
      };
      return chain;
    },
  }),
}));

it("knows a KPI whose last run failed, and names its columns", async () => {
  const card = await loadScorecard(ID);
  expect(card?.tiles.map((t) => [t.code, t.failed, t.complete])).toEqual([
    ["FND-01", true, false],
    ["FND-04", false, true],
  ]);
  // source_record_ids is closed, so select * would be refused.
  expect(selected.kpi_measurements).not.toMatch(/\*|source_record_ids/);
});
