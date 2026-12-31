import { requireMe } from "@/lib/auth/require-me";
import { type AppRole, roleLabel } from "@/lib/enums";
import { istDateKey, toRupeesString } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { menuOrder } from "@/lib/units";
import {
  type Cadence,
  measuredText,
  periodOf,
  readScopeKey,
  type Scope,
  type ScorecardChoice,
  scopeKey,
} from "../_lib/model";
import { loadScorecard } from "./scorecard-data";

/**
 * What the Targets and weights tab shows (docs/02 F19 step 2). A list is the
 * KPIs of a role or of a department's scorecard (the Founder and the Business
 * Head: weights, what counts, the target of everyone in the role), or one
 * scorecard (its own targets).
 */
export interface TargetsList {
  key: string;
  label: string;
  /** Set for a role's or a department's list: it has weights and what counts. */
  weights: { role: AppRole; department: string | null } | null;
  /** What the target form sends: "role", "company" or "person:<id>". */
  scope: string;
  rows: TargetsRow[];
}

export interface StoredTarget {
  target: number;
  baseline: number | null;
  from: string;
}

export interface TargetsRow {
  code: string;
  name: string;
  formula: string;
  unit: string;
  direction: string;
  cadence: Cadence;
  active: boolean;
  weight: number | null;
  /** In force at the end of the running period. */
  current: StoredTarget | null;
  /** Set for a later period. */
  next: StoredTarget | null;
  /** For a person without a target of their own: their role's. */
  inherited: number | null;
  /** updated_at of the newest target; "" when there is none. */
  version: string;
  /** First day of the running period. */
  earliest: string;
  lastMeasured: string | null;
}

interface TargetRaw {
  kpi_code: string;
  period_type: string;
  target_value: number;
  baseline_value: number | null;
  effective_from: string;
  updated_at: string;
}

export interface ListChoice {
  key: string;
  label: string;
  group:
    | "Roles"
    | "Department scorecards"
    | "Company and units"
    | "Departments"
    | "People";
}

const ROLE_KEY = /^role:([a-z_]+)(?::([a-z_]+))?$/;

/** The lists the viewer may set targets for, from the KPI catalogue and their scorecards. */
export async function targetChoices(
  choices: readonly ScorecardChoice[],
  top: boolean,
): Promise<ListChoice[] | null> {
  await requireMe();
  const out: ListChoice[] = [];
  if (top) {
    const supabase = await createClient();
    const [{ data: kpis, error }, { data: departments }] = await Promise.all([
      supabase
        .from("kpi_definitions")
        .select("role, department_code")
        .eq("retired", false)
        .limit(500),
      supabase.from("departments").select("code, name"),
    ]);
    if (error || !kpis) return null;
    const lists = new Map<string, ListChoice>();
    for (const { role, department_code } of kpis) {
      if (!role) continue;
      const key = department_code
        ? `role:${role}:${department_code}`
        : `role:${role}`;
      const department = departments?.find((d) => d.code === department_code);
      lists.set(key, {
        key,
        label: department_code
          ? `${department?.name ?? department_code} scorecard`
          : roleLabel(role),
        group: department_code ? "Department scorecards" : "Roles",
      });
    }
    out.push(
      ...[...lists.values()].sort(
        (a, b) =>
          b.group.localeCompare(a.group) ||
          menuOrder(a.key.split(":")[2], b.key.split(":")[2]) ||
          a.label.localeCompare(b.label),
      ),
    );
  }
  for (const c of choices) {
    if (!c.can_set) continue;
    out.push({
      key: scopeKey({ type: c.scope_type, id: c.scope_id }),
      label:
        c.scope_type === "person" && c.detail
          ? `${c.name} (${roleLabel(c.detail as AppRole)})`
          : c.name,
      group:
        c.scope_type === "person"
          ? "People"
          : c.scope_type === "department"
            ? "Departments"
            : "Company and units",
    });
  }
  return out;
}

/** The KPIs of one list with their targets. null: it could not be read. */
export async function loadTargets(
  choice: ListChoice,
): Promise<TargetsList | null> {
  await requireMe();
  const supabase = await createClient();
  const role = ROLE_KEY.exec(choice.key);
  const scope: Scope | null = role ? null : readScopeKey(choice.key);
  if (!role && !scope) return null;

  let rows: Omit<TargetsRow, "current" | "next" | "version" | "earliest">[];
  if (role) {
    let query = supabase
      .from("kpi_definitions")
      .select("code, name, formula, unit, direction, cadence, active, weight")
      .eq("role", role[1] as AppRole)
      .eq("retired", false);
    query = role[2]
      ? query.eq("department_code", role[2])
      : query.is("department_code", null);
    const { data, error } = await query.order("sort");
    if (error || !data) return null;
    rows = data.map((d) => ({
      ...d,
      cadence: d.cadence as Cadence,
      active: d.active === true,
      inherited: null,
      lastMeasured: null,
    }));
  } else {
    const card = await loadScorecard(scope!);
    if (!card || card === "error") return null;
    // The scorecard shows its latest period, which can be over. Here it is what holds now.
    const { data: now, error } = await supabase
      .from("kpi_definitions")
      .select("code, active, weight")
      .in(
        "code",
        card.tiles.map((t) => t.code),
      );
    if (error || !now) return null;
    const definitions = new Map(now.map((d) => [d.code, d]));
    rows = card.tiles
      // Nobody sets a target for a role the person does not have any more.
      .filter((t) => !t.hidden && t.source !== "earlier")
      .map((t) => ({
        code: t.code,
        name: t.name,
        formula: t.formula,
        unit: t.unit,
        direction: t.direction,
        cadence: t.cadence,
        active: definitions.get(t.code)?.active === true,
        weight: definitions.get(t.code)?.weight ?? null,
        inherited: t.role_target,
        lastMeasured:
          t.actual === null
            ? null
            : measuredText(t.actual, t.unit, t.numerator, t.denominator),
      }));
  }

  let query = supabase
    .from("kpi_targets")
    .select(
      "kpi_code, period_type, target_value, baseline_value, effective_from, updated_at",
    )
    .eq("scope_type", role ? "role" : scope!.type)
    .in(
      "kpi_code",
      rows.map((r) => r.code),
    );
  query = scope?.id
    ? query.eq("scope_id", scope.id)
    : query.is("scope_id", null);
  const { data: targets, error } = await query
    .order("effective_from", { ascending: false })
    .limit(1000);
  if (error || !targets) return null;

  const today = istDateKey(new Date());
  return {
    key: choice.key,
    label: choice.label,
    weights: role
      ? { role: role[1] as AppRole, department: role[2] ?? null }
      : null,
    scope: role ? "role" : choice.key,
    rows: rows.map((row) => {
      const all = (targets as TargetRaw[]).filter(
        (t) => t.kpi_code === row.code,
      );
      const mine = all.filter((t) => t.period_type === row.cadence);
      const period = periodOf(row.cadence, today);
      const stored = (t: TargetRaw | undefined): StoredTarget | null =>
        t
          ? {
              target: t.target_value,
              baseline: t.baseline_value,
              from: t.effective_from,
            }
          : null;
      return {
        ...row,
        current: stored(mine.find((t) => t.effective_from <= period.end)),
        next: stored(mine.findLast((t) => t.effective_from > period.end)),
        // As set_kpi_target compares it: the newest of all rows of this KPI and scope.
        version: all.reduce(
          (max, t) => (t.updated_at > max ? t.updated_at : max),
          "",
        ),
        earliest: period.start,
      };
    }),
  };
}

/** A stored number as it is typed: rupees for money. */
export function typedValue(value: number | null, unit: string): string {
  if (value === null) return "";
  return unit === "inr" ? toRupeesString(Math.round(value)) : String(value);
}
