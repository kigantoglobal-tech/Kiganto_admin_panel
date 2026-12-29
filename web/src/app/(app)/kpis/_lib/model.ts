import {
  type AppRole,
  humanizeEnumValue,
  roleLabel,
  type Tone,
} from "@/lib/enums";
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
  /** Several numbers that are never one (G-11). */
  split?: boolean;
}

export interface BreakdownPart {
  by: string;
  key: string;
  num: number;
  den?: number;
  unit?: string;
}

/** One row of public.kpi_scorecard (20261228040000). */
export interface KpiRow {
  code: string;
  name: string;
  formula: string;
  unit: string;
  direction: string;
  cadence: Cadence;
  role: AppRole | null;
  department_code: string | null;
  /** earlier: measured for the person in a role or department they had before. */
  source: "role" | "department" | "measured" | "earlier";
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
  /** For a person: the target their role has now. */
  role_target: number | null;
  past: PastPeriod[];
  /** Where the evidence comes from, in plain words. */
  evidence: string | null;
  /** How often it is looked at: "Weekly / monthly", "Per campaign". */
  cadence_text: string | null;
  sort: number | null;
}

export interface Scorecard {
  scope: Scope;
  name: string;
  /** The last period that is over, not the running one. */
  finished: boolean;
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
export function kpiHref(
  code: string,
  scope: Scope,
  { finished = false, records = 0 } = {},
): string {
  const base = `/kpis/${encodeURIComponent(code)}/${scope.type}${scope.id ? `/${scope.id}` : ""}`;
  const query = new URLSearchParams();
  // The same period as where the link stands, or its number is another one.
  if (finished) query.set("period", "finished");
  if (records > 0) query.set("records", String(records));
  return query.size > 0 ? `${base}?${query}` : base;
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

/** Does the second period begin the day after the first ended? */
function follows(first: { end: string }, second: { start: string }): boolean {
  const next = asUtc(first.end);
  next.setUTCDate(next.getUTCDate() + 1);
  return asDay(next) === second.start;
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

const HOW_OFTEN: Readonly<Record<Cadence, string>> = {
  day: "Daily",
  week: "Weekly",
  month: "Monthly",
  quarter: "Quarterly",
  cycle: "Quarterly",
};

/** The word in the corner of a tile: the first of the KPI's cadences. */
export function howOften(
  row: Pick<KpiRow, "cadence" | "cadence_text">,
): string {
  return row.cadence_text?.split(" / ")[0] || HOW_OFTEN[row.cadence];
}

// ------------------------------------------------------------------ values

export function formatKpiValue(value: number, unit: string): string {
  // Money is stored in paise (G-08).
  if (unit === "inr") return formatRupees(Math.round(value));
  // A ratio near its target needs its four decimals: 0.996 is not 1.
  const n = value.toLocaleString("en-IN", {
    maximumFractionDigits: unit === "ratio" ? 4 : 2,
  });
  if (unit === "pct") return `${n}%`;
  if (unit === "days") return `${n} ${value === 1 ? "day" : "days"}`;
  if (unit === "hours") return `${n} h`;
  return n;
}

/**
 * A percentage without decimals, for a tile. It is never rounded to what was
 * not reached: 99.6 is 99 and not 100, 0.4 is 1 and not 0, and 84.6 with a
 * target of 85 is 84. Of the two, "not 0" wins: 0.6 with a target of 1 is 1,
 * because 0 would say that there is nothing.
 */
export function wholePercent(
  value: number,
  target: number | null = null,
  direction: KpiRow["direction"] = "up",
): number {
  const near = Math.round(value);
  if (
    near > value &&
    (near === 100 ||
      (target !== null &&
        direction !== "down" &&
        value < target &&
        near >= target))
  )
    return Math.max(Math.floor(value), 1);
  if (
    near < value &&
    (near === 0 ||
      (target !== null &&
        direction === "down" &&
        value > target &&
        near <= target))
  )
    return Math.ceil(value);
  return near;
}

/** The number on a tile. Its window, the KPI's own page and an export have it to the last decimal. */
export function tileText(row: KpiRow): string | null {
  if (row.actual === null) return null;
  return row.unit === "pct"
    ? `${wholePercent(row.actual, row.target, row.direction)}%`
    : measuredText(row.actual, row.unit, row.numerator, row.denominator);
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
  | "split"
  | "measured";

/** What the engine says about a row in fixed words (breakdown "status"). */
function marked(
  row: Pick<KpiRow, "breakdown">,
  key: "not_calculated" | "split_only" | "still_open",
): boolean {
  return (
    Array.isArray(row.breakdown) &&
    row.breakdown.some((part) => part?.by === "status" && part?.key === key)
  );
}

export function stateOf(row: KpiRow): KpiState {
  if (row.hidden) return "hidden";
  if (!row.measurement_id) return "not_measured";
  if (marked(row, "not_calculated")) return "failed";
  if (marked(row, "split_only")) return "split";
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
  split: "Several numbers",
  measured: "",
};

/** The number, or its parts, may leave something out. */
export function isIncomplete(row: KpiRow): boolean {
  const state = stateOf(row);
  return (
    state === "incomplete" || (state === "split" && row.data_complete !== true)
  );
}

/** "2 no budget, 1 not synced": what the engine left out, when it says so. */
function leftOut(row: KpiRow): string {
  const parts = (row.breakdown ?? []).filter(
    (part) => LEFT_OUT.has(part.by) && part.num > 0,
  );
  return parts.length > 0
    ? ` Left out: ${parts.map((p) => `${formatKpiValue(p.num, "count")} ${keyLabel(p.key).toLowerCase()}`).join(", ")}.`
    : "";
}

/** Why a figure is missing or not whole, in a sentence or two. */
export function reasonOf(row: KpiRow): string | null {
  const reason = reasonOfState(row);
  return reason && isIncomplete(row) ? `${reason}${leftOut(row)}` : reason;
}

const SOME_LEFT_OUT =
  "Some records were left out, because an entry in them is empty or too old.";

function reasonOfState(row: KpiRow): string | null {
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
        : SOME_LEFT_OUT;
    case "nothing_due":
      return "Nothing of this kind was due in the period.";
    case "split":
      return `These numbers are of different kinds, so they are never added up to one and not compared with a target.${row.data_complete ? "" : ` ${SOME_LEFT_OUT}`}`;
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
  if (stateOf(row) === "split") return null;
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

/** The period right before the shown one, when it was measured. An older one is no comparison. */
export function beforeThis(row: KpiRow): PastPeriod | null {
  const [before, shown] = row.past.slice(-2);
  return before && shown && before.value !== null && follows(before, shown)
    ? before
    : null;
}

/** "Up from 72%": against the period before, in words. */
export function trendText(row: KpiRow, onTile = false): string | null {
  const before = beforeThis(row);
  if (row.actual === null || before?.value == null) return null;
  const whole = onTile && row.unit === "pct" && row.actual !== before.value;
  const short = whole ? `${wholePercent(before.value)}%` : null;
  // Two that look alike without decimals keep them: "Up from 90%" under 90% says nothing.
  const was =
    short && short !== tileText(row)
      ? short
      : measuredText(before.value, row.unit, before.num, before.den);
  if (row.actual === before.value) return `Same as before: ${was}`;
  return `${row.actual > before.value ? "Up" : "Down"} from ${was}`;
}

/**
 * Until when a finished-looking number can still change: some KPIs follow what
 * began in the period to the end of the next one (P4-T02, status:still_open).
 * A row that knows its own last day says so (P4-T03, open_until as yyyymmdd).
 */
export function openUntil(row: KpiRow): string | null {
  if (row.hidden || !row.period_end || !marked(row, "still_open")) return null;
  const last = row.breakdown?.find((part) => part?.by === "open_until")?.num;
  if (last && /^[0-9]{8}$/.test(String(last))) {
    const day = String(last);
    return `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`;
  }
  const next = asUtc(row.period_end);
  next.setUTCDate(next.getUTCDate() + 1);
  return periodOf(row.cadence, asDay(next)).end;
}

/** Whose KPI it was when it was measured, for one of an earlier role: "As Team Lead, SEO". */
export function earlierRole(row: KpiRow): string | null {
  if (row.source !== "earlier" || !row.role) return null;
  const department = row.department_code
    ? `, ${humanizeEnumValue(row.department_code)}`
    : "";
  return `As ${roleLabel(row.role)}${department}`;
}

/** The engine's words for the number. It counts money in paise; the page shows rupees. */
export function countedText(counted: string): string {
  return counted.replace(/,? in paise/g, "");
}

export function targetText(row: Pick<KpiRow, "target" | "unit" | "direction">) {
  return row.target === null
    ? "No target"
    : `Target ${row.direction === "down" ? "at most" : "at least"} ${formatKpiValue(row.target, row.unit)}`;
}

/** How far a rate has come, for the bar of a tile. Anything that is no percentage has none. */
export function barPercent(row: KpiRow): number | null {
  return row.unit === "pct" && row.actual !== null ? row.actual : null;
}

/**
 * The small line under the number of a tile: what it is made of, else how it
 * splits, else what it was before.
 */
export function footText(row: KpiRow): string | null {
  if (row.hidden || row.actual === null) return null;
  const day = (by: string) => row.breakdown?.find((part) => part.by === by);
  const [spend, caps] = [day("day_spend"), day("day_caps")];
  if (spend && caps && caps.num > 0)
    return `Last day: ${formatKpiValue(spend.num, "inr")} of ${formatKpiValue(caps.num, "inr")} in daily caps`;
  if (row.unit === "pct" && row.numerator !== null && row.denominator !== null)
    return `${formatKpiValue(row.numerator, "count")} of ${formatKpiValue(row.denominator, "count")}`;
  const group = breakdownGroups(
    (row.breakdown ?? []).filter((p) => p.num > 0 && !LEFT_OUT.has(p.by)),
  )[0];
  if (row.unit === "count" && group)
    return group.rows
      .slice(0, 3)
      .map((part) => `${part.value} ${part.label.toLowerCase()}`)
      .join(" · ");
  if (row.unit === "days" && row.denominator !== null)
    return `${formatKpiValue(row.denominator, "count")} counted`;
  return trendText(row, true);
}

/** On the right of that line: still counting, over, or not to be trusted as it is. */
export function tileState(row: KpiRow): {
  label: string;
  tone: "live" | "final" | "attention";
} | null {
  const state = stateOf(row);
  if (state === "hidden" || state === "not_measured") return null;
  // Without a number the words in its place say it already.
  if (state === "failed")
    return row.actual === null
      ? null
      : { label: NO_VALUE.failed, tone: "attention" };
  if (isIncomplete(row))
    return row.actual === null && state !== "split"
      ? null
      : { label: NO_VALUE.incomplete, tone: "attention" };
  return row.running
    ? { label: "Live", tone: "live" }
    : { label: "Final", tone: "final" };
}

// ------------------------------------------------------------------ breakdown

/** Breakdown entries about what was not counted, not parts of the number. */
const LEFT_OUT: ReadonlySet<string> = new Set(["left_out", "not_counted"]);

const BY_LABEL: Readonly<Record<string, string>> = {
  stage_value: "Value by stage",
  lost_at: "Lost at stage",
  escalations_open: "Open escalations",
  issues_past_due: "Client issues past due",
  day_spend: "Spend on the last day",
  day_caps: "Daily caps on the last day",
  kind: "What is open",
};

/** "days_0_2" is "0 to 2 days", "days_8_more" is "8 days or more"; any other key is written out. */
function keyLabel(key: string): string {
  const days = /^days_(\d+)_(\d+|more)$/.exec(key);
  if (!days) return humanizeEnumValue(key);
  return days[2] === "more"
    ? `${days[1]} days or more`
    : `${days[1]} to ${days[2]} days`;
}

const isMark = (part: BreakdownPart) =>
  part.by === "open_until" ||
  (part.by === "status" &&
    ["not_calculated", "split_only", "still_open"].includes(part.key));

/** One part of a row that is several numbers: "Engagement rate", "930 against 465". */
function splitPart(part: BreakdownPart): { label: string; value: string } {
  const show = (n: number) =>
    part.unit === "inr"
      ? formatKpiValue(n, "inr")
      : formatKpiValue(n, Math.abs(n) < 10 ? "ratio" : "count");
  return {
    label: BY_LABEL[part.by] ?? humanizeEnumValue(part.by),
    value:
      part.den === undefined
        ? show(part.num)
        : `${show(part.num)} ${part.by === "reached_target" ? "of" : "against"} ${show(part.den)}`,
  };
}

/**
 * The parts of a row that is several numbers (split_only), side by side: one
 * group for each kind (a platform, a metric), as unlike things are never added
 * up (G-11).
 */
export function splitGroups(
  row: KpiRow,
): { key: string; label: string; parts: { label: string; value: string }[] }[] {
  if (stateOf(row) !== "split") return [];
  const groups = new Map<
    string,
    { key: string; label: string; parts: { label: string; value: string }[] }
  >();
  for (const part of row.breakdown ?? []) {
    if (isMark(part) || LEFT_OUT.has(part.by)) continue;
    const group = groups.get(part.key) ?? {
      key: part.key,
      label: keyLabel(part.key),
      parts: [],
    };
    group.parts.push(splitPart(part));
    groups.set(part.key, group);
  }
  return [...groups.values()];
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
    if (isMark(part)) continue;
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

/** An SVG line through the periods; a missing value or period is a gap, never a 0. */
export function linePath(
  past: readonly PastPeriod[],
  pick: (period: PastPeriod) => number | null,
  x: (index: number) => number,
  y: (value: number) => number,
): string {
  let path = "";
  let gap = true;
  for (const [i, period] of past.entries()) {
    const value = pick(period);
    if (i > 0 && !follows(past[i - 1], period)) gap = true;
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
