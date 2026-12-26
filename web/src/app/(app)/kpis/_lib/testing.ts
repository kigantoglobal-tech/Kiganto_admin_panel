import type { KpiRow } from "./model";

/** A measured KPI row for tests (fictional). */
export const kpiRow = (over: Partial<KpiRow> = {}): KpiRow => ({
  code: "FND-01",
  name: "Company project health",
  formula: "Active projects by health.",
  unit: "count",
  direction: "up",
  cadence: "week",
  role: "founder",
  department_code: null,
  source: "role",
  counted: "Green projects, out of active projects.",
  hidden: false,
  active: false,
  weight: null,
  target: null,
  baseline: null,
  target_from: null,
  target_scope: null,
  measurement_id: "40500000-0000-4000-8000-000000000001",
  period_start: "2026-12-14",
  period_end: "2026-12-20",
  running: false,
  numerator: 4,
  denominator: 6,
  actual: 4,
  data_complete: true,
  breakdown: null,
  computed_at: "2026-12-21T19:30:00Z",
  role_target: null,
  past: [],
  ...over,
});

/** The row of a KPI that nothing was measured for. */
export const UNMEASURED: Partial<KpiRow> = {
  measurement_id: null,
  period_start: null,
  period_end: null,
  running: null,
  numerator: null,
  denominator: null,
  actual: null,
  data_complete: null,
  computed_at: null,
};
