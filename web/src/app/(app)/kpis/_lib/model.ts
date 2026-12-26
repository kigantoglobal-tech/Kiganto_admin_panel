import { type AppRole, humanizeEnumValue, type Tone } from "@/lib/enums";
import { formatDate, formatRupees } from "@/lib/format";

/**
 * KPI pages: types, words and dates (docs/02 F19, docs/09 §5). No database and
 * no React here, and no "use client", so server pages may use all of it.
 */

export type ScopeType = "person" | "department" | "unit" | "company";
export interface Scope {
  type: ScopeType;
  /** null for the company. */
  id: string | null;
}

export type Cadence = "day" | "week" | "month" | "quarter" | "cycle";

export interface PastPeriod {
  start: string;
  end: string;
  num: number | null;
  den: number | null;
  value: number | null;
  target: number | null;
  complete: boolean;
  failed: boolean;
}

export interface BreakdownPart {
  by: string;
  key: string;
  num: number;
  den?: number;
  unit?: string;
}

/** One row of public.kpi_scorecard (20261226040000). */
export interface KpiRow {
  code: string;
  name: string;
  formula: string;
  unit: string;
  direction: string;
  cadence: Cadence;
  role: AppRole | null;
  department_code: string | null;
  source: "role" | "department" | "measured";
  counted: string | null;
  hidden: boolean;
  active: boolean | null;
  weight: number | null;
  target: number | null;
  baseline: number | null;
  target_from: string | null;
  target_scope: string | null;
  measurement_id: string | null;
  period_start: string | null;
  period_end: string | null;
  running: boolean | null;
  numerator: number | null;
  denominator: number | null;
  actual: number | null;
  data_complete: boolean | null;
  breakdown: BreakdownPart[] | null;
  computed_at: string | null;
  past: PastPeriod[];
}

export interface Scorecard {
  scope: Scope;
  name: string;
  tiles: KpiRow[];
}

/** One row of public.kpi_scorecards. */
export interface ScorecardChoice {
  scope_type: ScopeType;
  scope_id: string | null;
  name: string;
  /** A person's role or a department's unit. */
  detail: string | null;
  can_set: boolean;
}

export const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// ------------------------------------------------------------------ addresses

export type Query = Record<string, string | string[] | undefined>;
export function one(value: string | string[] | undefined): string | null {
  return (Array.isArray(value) ? value[0] : value) ?? null;
}

/** "person:<id>", "company": how a scorecard is written in a select. */
export function scopeKey({ type, id }: Scope): string {
  return id ? `${type}:${id}` : type;
}

export function readScopeKey(value: string | null): Scope | null {
  if (value === "company") return { type: "company", id: null };
  const [type, id, ...rest] = (value ?? "").split(":");
  if (rest.length > 0 || !UUID.test(id ?? "")) return null;
  return type === "person" || type === "department" || type === "unit"
    ? { type, id }
    : null;
}

/**
 * The scorecard an address asks for: ?of=person:<id> (the picker), or
 * ?person=, ?department=, ?unit=<id>, ?company=1. Nothing asked: "own".
 * Something that is no scorecard: null.
 */
export function askedScope(query: Query): Scope | "own" | null {
  const of = one(query.of);
  if (of !== null) return readScopeKey(of);
  for (const type of ["person", "department", "unit"] as const) {
    const id = one(query[type]);
    if (id !== null) return UUID.test(id) ? { type, id } : null;
  }
  return one(query.company) !== null ? { type: "company", id: null } : "own";
}

export function scorecardHref(scope: Scope, finished = false): string {
  const query = new URLSearchParams(
    scope.id ? { [scope.type]: scope.id } : { company: "1" },
  );
  if (finished) query.set("period", "finished");
  return `/kpis?${query}`;
}

/** One KPI on one scorecard: the address says whose it is. The remark links of the database are written the same way. */
export function kpiHref(code: string, scope: Scope): string {
  const base = `/kpis/${encodeURIComponent(code)}/${scope.type}`;
  return scope.id ? `${base}/${scope.id}` : base;
}

/** The part of /kpis/<code>/... behind the code. */
export function scopeOfPath(parts: readonly string[]): Scope | null {
  const [type, id, ...rest] = parts;
  if (rest.length > 0) return null;
  if (type === "company" && id === undefined) return { type, id: null };
  return readScopeKey(`${type}:${id}`);
}

// ------------------------------------------------------------------ periods

const asUtc = (day: string) => new Date(`${day}T00:00:00Z`);
const asDay = (date: Date) => date.toISOString().slice(0, 10);

/** The period of a cadence that holds a day, as kpi.period_of: Monday to Sunday, the month, the quarter. */
export function periodOf(
  cadence: Cadence,
  day: string,
): { start: string; end: string } {
  const date = asUtc(day);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  if (cadence === "day") return { start: day, end: day };
  if (cadence === "week") {
    const start = new Date(date);
    start.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
    const end = new Date(start);
    end.setUTCDate(start.getUTCDate() + 6);
    return { start: asDay(start), end: asDay(end) };
  }
  const [first, months] =
    cadence === "month" ? [month, 1] : [month - (month % 3), 3];
  return {
    start: asDay(new Date(Date.UTC(year, first, 1))),
    end: asDay(new Date(Date.UTC(year, first + months, 0))),
  };
}

export function periodText(start: string, end: string): string {
  return start === end
    ? formatDate(start)
    : `${formatDate(start)} to ${formatDate(end)}`;
}

export const CADENCE_WORD: Readonly<Record<Cadence, string>> = {
  day: "Day",
  week: "Week",
  month: "Month",
  quarter: "Quarter",
  cycle: "Quarter",
};

// ------------------------------------------------------------------ values

export function formatKpiValue(value: number, unit: string): string {
  // Money is stored in paise (G-08).
  if (unit === "inr") return formatRupees(Math.round(value));
  const n = value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
  if (unit === "pct") return `${n}%`;
  if (unit === "days") return `${n} ${value === 1 ? "day" : "days"}`;
  if (unit === "hours") return `${n} h`;
  return n;
}

/** "4 of 6" for a count out of a population; the value otherwise. */
export function measuredText(
  value: number,
  unit: string,
  num: number | null,
  den: number | null,
): string {
  const text = formatKpiValue(value, unit);
  return unit === "count" && den !== null && num === value
    ? `${text} of ${formatKpiValue(den, unit)}`
    : text;
}

export type KpiState =
  | "hidden"
  | "not_measured"
  | "failed"
  | "incomplete"
  | "nothing_due"
  | "measured";

export function failed(breakdown: readonly BreakdownPart[] | null): boolean {
  return (
    Array.isArray(breakdown) &&
    breakdown.some(
      (part) => part?.by === "status" && part?.key === "not_calculated",
    )
  );
}

export function stateOf(row: KpiRow): KpiState {
  if (row.hidden) return "hidden";
  if (!row.measurement_id) return "not_measured";
  if (failed(row.breakdown)) return "failed";
  if (row.data_complete !== true) return "incomplete";
  return row.actual === null ? "nothing_due" : "measured";
}

/** What stands where the number would be, when there is none (G-10: never a 0). */
export const NO_VALUE: Readonly<Record<KpiState, string>> = {
  hidden: "Not shown to you",
  not_measured: "Not measured yet",
  failed: "Could not be calculated",
  incomplete: "Data incomplete",
  nothing_due: "Nothing due",
  measured: "",
};

/** Why a figure is missing or not whole, in one sentence. */
export function reasonOf(row: KpiRow): string | null {
  switch (stateOf(row)) {
    case "hidden":
      return "This KPI is made of money, and your role does not read deals, contracts or ad accounts.";
    case "not_measured":
      return row.counted
        ? "The nightly run has not measured it for this scorecard yet."
        : "The calculation of this KPI is not built yet.";
    case "failed":
      return row.actual === null
        ? "The last nightly run could not calculate it."
        : "The last nightly run could not calculate it. The number is from an earlier run.";
    case "incomplete":
      return row.actual === null
        ? "Nothing could be counted: no record of this kind was kept yet, or each one misses an entry or has one that is too old."
        : "Some records were left out, because an entry in them is empty or too old.";
    case "nothing_due":
      return "Nothing of this kind was due in the period.";
    default:
      return null;
  }
}

export interface Verdict {
  label: string;
  tone: Tone;
}

/** Target reached or not. Only a KPI that counts is judged; the rest is tracking only (Q-18). */
export function verdictOf(row: KpiRow): Verdict | null {
  if (row.hidden) return null;
  if (!row.active) return { label: "Tracking only", tone: "neutral" };
  if (row.target === null) return { label: "No target set", tone: "neutral" };
  if (row.actual === null) return null;
  const met =
    row.direction === "down"
      ? row.actual <= row.target
      : row.actual >= row.target;
  const so = row.running ? " so far" : "";
  return met
    ? { label: `On target${so}`, tone: "ok" }
    : {
        label: `${row.direction === "down" ? "Above" : "Below"} target${so}`,
        tone: "attention",
      };
}

/** The period before the shown one, when it was measured. */
export function beforeThis(row: KpiRow): PastPeriod | null {
  const before = row.past.at(-2);
  return before && before.value !== null ? before : null;
}

/** "Up from 72%": against the period before, in words. */
export function trendText(row: KpiRow): string | null {
  const before = beforeThis(row);
  if (row.actual === null || before?.value == null) return null;
  const was = measuredText(before.value, row.unit, before.num, before.den);
  if (row.actual === before.value) return `Same as before: ${was}`;
  return `${row.actual > before.value ? "Up" : "Down"} from ${was}`;
}

export function targetText(row: Pick<KpiRow, "target" | "unit" | "direction">) {
  return row.target === null
    ? "No target"
    : `Target ${row.direction === "down" ? "at most" : "at least"} ${formatKpiValue(row.target, row.unit)}`;
}

// ------------------------------------------------------------------ breakdown

const BY_LABEL: Readonly<Record<string, string>> = {
  stage_value: "Value by stage",
  lost_at: "Lost at stage",
  escalations_open: "Open escalations",
  issues_past_due: "Client issues past due",
};

/** "days_0_2" is "0 to 2 days", "days_8_more" is "8 days or more"; any other key is written out. */
function keyLabel(key: string): string {
  const days = /^days_(\d+)_(\d+|more)$/.exec(key);
  if (!days) return humanizeEnumValue(key);
  return days[2] === "more"
    ? `${days[1]} days or more`
    : `${days[1]} to ${days[2]} days`;
}

export interface BreakdownGroup {
  by: string;
  label: string;
  rows: { key: string; label: string; value: string; share: string | null }[];
}

/** The number split up, group by group, without the mark of a failed run. */
export function breakdownGroups(
  parts: readonly BreakdownPart[] | null,
): BreakdownGroup[] {
  const groups = new Map<string, BreakdownGroup>();
  for (const part of parts ?? []) {
    if (part.by === "status" && part.key === "not_calculated") continue;
    const group = groups.get(part.by) ?? {
      by: part.by,
      label: BY_LABEL[part.by] ?? humanizeEnumValue(part.by),
      rows: [],
    };
    group.rows.push({
      key: part.key,
      label: keyLabel(part.key),
      value: formatKpiValue(part.num, part.unit ?? "count"),
      share:
        part.den && part.unit === undefined
          ? `of ${formatKpiValue(part.den, "count")}`
          : null,
    });
    groups.set(part.by, group);
  }
  return [...groups.values()];
}

/** An SVG line through the values; a missing one is a gap, never a 0. */
export function linePath(
  values: readonly (number | null)[],
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let gap = true;
  for (const [i, value] of values.entries()) {
    if (value !== null)
      path += `${gap ? "M" : "L"}${x(i).toFixed(1)} ${y(value).toFixed(1)}`;
    gap = value === null;
  }
  return path;
}

// ------------------------------------------------------------------ weights

/** Weights add up in hundredths, so 33.33 + 33.33 + 33.34 is exactly 100. */
export function weightTotal(values: readonly (string | null)[]): {
  hundredths: number;
  any: boolean;
} {
  let hundredths = 0;
  let any = false;
  for (const value of values) {
    const text = (value ?? "").trim();
    if (!text) continue;
    any = true;
    const parsed = parseWeight(text);
    if (parsed !== null) hundredths += Math.round(parsed * 100);
  }
  return { hundredths, any };
}

export function parseWeight(text: string): number | null {
  const value = text.trim();
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(value)) return null;
  const n = Number(value);
  return n > 0 && n <= 100 ? n : null;
}

export function weightText(hundredths: number): string {
  return (hundredths / 100).toLocaleString("en-IN", {
    maximumFractionDigits: 2,
  });
}
