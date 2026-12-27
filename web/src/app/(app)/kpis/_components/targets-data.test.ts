// @vitest-environment node
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { kpiRow } from "../_lib/testing";
import { type ListChoice, loadTargets, targetChoices } from "./targets-data";

vi.mock("@/lib/auth/require-me", () => ({ requireMe: async () => ({}) }));
const loadScorecard = vi.fn();
vi.mock("./scorecard-data", () => ({
  loadScorecard: (...args: unknown[]) => loadScorecard(...args),
}));
const rows: Record<string, unknown[]> = {
  departments: [{ code: "seo", name: "SEO" }],
  kpi_definitions: [],
  kpi_targets: [],
};
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      const chain: Record<string, unknown> = {
        then: (done: (v: unknown) => void) => done({ data: rows[table] }),
      };
      for (const step of ["select", "eq", "is", "in", "order", "limit"])
        chain[step] = () => chain;
      return chain;
    },
  }),
}));
beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-26T06:00:00Z") });
});
afterEach(() => vi.useRealTimers());

const target = (
  from: string,
  value: number,
  updated: string,
  period = "week",
) => ({
  kpi_code: "FND-04",
  period_type: period,
  target_value: value,
  baseline_value: null,
  effective_from: from,
  updated_at: updated,
});

it("tells the target of the running period from the next one, and keeps the newest version of all", async () => {
  rows.kpi_definitions = [
    {
      code: "FND-04",
      name: "Pipeline",
      unit: "inr",
      cadence: "week",
      active: null,
      weight: 20,
    },
  ];
  // As the database returns them: newest start first.
  rows.kpi_targets = [
    target("2027-01-04", 300, "2026-12-20T00:00:00+00:00"),
    target("2026-12-27", 200, "2026-12-01T00:00:00+00:00"),
    target("2026-12-26", 1, "2026-12-26T00:00:00+00:00", "month"),
    target("2026-01-05", 100, "2026-01-01T00:00:00+00:00"),
  ];
  const choice: ListChoice = {
    key: "role:founder",
    label: "Founder",
    group: "Roles",
  };
  const list = await loadTargets(choice);
  expect(list).toMatchObject({
    scope: "role",
    weights: { role: "founder", department: null },
    rows: [
      {
        active: false,
        earliest: "2026-12-21",
        current: { target: 200, from: "2026-12-27" },
        next: { target: 300 },
        version: "2026-12-26T00:00:00+00:00",
      },
    ],
  });
});

it("offers roles and department scorecards to the Founder and the Business Head, and to a Team Lead only their own", async () => {
  rows.kpi_definitions = [
    { role: "founder", department_code: null },
    { role: "team_lead", department_code: "seo" },
    { role: "founder", department_code: null },
  ];
  const choices = [
    {
      scope_type: "department",
      scope_id: "d",
      name: "SEO",
      detail: null,
      can_set: true,
    },
    {
      scope_type: "person",
      scope_id: "p",
      name: "Jai T.",
      detail: "employee",
      can_set: true,
    },
    {
      scope_type: "person",
      scope_id: "me",
      name: "Isha T.",
      detail: "team_lead",
      can_set: false,
    },
  ] as const;
  expect((await targetChoices(choices, true))?.map((c) => c.key)).toEqual([
    "role:founder",
    "role:team_lead:seo",
    "department:d",
    "person:p",
  ]);
  expect((await targetChoices(choices, false))?.map((c) => c.label)).toEqual([
    "SEO",
    "Jai T. (Employee)",
  ]);
});

it("shows a person's list as it is now, not as in the scorecard's latest period, and without an earlier role", async () => {
  // OPS-03 is measured by the day: its latest period is yesterday, from before anything was set.
  loadScorecard.mockResolvedValue({
    scope: {},
    name: "Asha T.",
    finished: false,
    tiles: [
      kpiRow({
        code: "OPS-03",
        cadence: "day",
        active: false,
        weight: null,
        target: null,
        role_target: 3,
      }),
      kpiRow({ code: "EMP-01", source: "earlier" }),
    ],
  });
  rows.kpi_definitions = [{ code: "OPS-03", active: true, weight: 100 }];
  rows.kpi_targets = [];
  const list = await loadTargets({
    key: "person:a0000000-0000-4000-8000-000000000001",
    label: "Asha T.",
    group: "People",
  });
  expect(list?.rows).toHaveLength(1);
  expect(list?.rows[0]).toMatchObject({
    code: "OPS-03",
    active: true,
    weight: 100,
    inherited: 3,
    current: null,
  });
});
