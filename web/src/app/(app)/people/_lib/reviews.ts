import {
  type BreakdownPart,
  type KpiRow,
  measuredText,
  NO_VALUE,
  stateOf,
  type Verdict,
  verdictOf,
} from "@/app/(app)/kpis/_lib/model";
import type { Tone } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import type { Place } from "./model";

/**
 * Performance reviews (docs/02 F19 step 5, docs/04 §3 note 20): types, words and
 * checks. No database and no React here, so server and client files may use it;
 * the form schemas and error texts are in reviews-schema.ts, for the server.
 */

export type ReviewStatus = "draft" | "submitted" | "acknowledged" | "cancelled";

export interface Goal {
  goal: string;
  due_on: string | null;
}

/** public.performance_review_facts: what the reader may do. The database decides again when they do it. */
export interface ReviewFacts {
  id: string;
  can_edit: boolean;
  can_share: boolean;
  can_acknowledge: boolean;
  can_correct: boolean;
  can_manage: boolean;
  can_cancel: boolean;
  person_left: boolean;
  /** Its reviewer has access and may still review this person. */
  reviewer_ok: boolean;
  /** Of a draft's text, for the save. */
  text_version: string | null;
}

export interface ReviewRow {
  id: string;
  person: Place;
  reviewer: Place;
  cycle: string;
  version: number;
  /** The shared version this one corrects. */
  replaces_id: string | null;
  due_on: string;
  status: ReviewStatus;
  completed_at: string | null;
  acknowledged_at: string | null;
  facts: ReviewFacts | null;
}

export interface ReviewDetail extends ReviewRow {
  correction_reason: string | null;
  score: number | null;
  strengths: string | null;
  improvements: string | null;
  goals: Goal[];
  person_comment: string | null;
}

// ------------------------------------------------------------------- periods

const day = (year: number, month: number, date: number) =>
  new Date(Date.UTC(year, month, date)).toISOString().slice(0, 10);

/** The days of a cycle, as private.review_period: a quarter or a half year. null for anything else. */
export function cyclePeriod(
  cycle: string,
): { start: string; end: string } | null {
  const found = /^(20\d{2})-(?:Q([1-4])|H([12]))$/.exec(cycle);
  if (!found) return null;
  const year = Number(found[1]);
  const [part, months] = found[2] ? [+found[2], 3] : [+found[3], 6];
  return {
    start: day(year, (part - 1) * months, 1),
    end: day(year, part * months, 0),
  };
}

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "Q4 2026 (October to December)". Something else is shown as it is. */
export function cycleText(cycle: string): string {
  const period = cyclePeriod(cycle);
  if (!period) return cycle;
  const month = (iso: string) => MONTHS[Number(iso.slice(5, 7)) - 1];
  return `${cycle.slice(5)} ${cycle.slice(0, 4)} (${month(period.start)} to ${month(period.end)})`;
}

/** The running quarter and the three before it, newest first; the last finished one is the usual choice. */
export function quarterChoices(today: string): string[] {
  let year = Number(today.slice(0, 4));
  let quarter = Math.floor((Number(today.slice(5, 7)) - 1) / 3) + 1;
  const list: string[] = [];
  for (let i = 0; i < 4; i += 1) {
    list.push(`${year}-Q${quarter}`);
    quarter -= 1;
    if (quarter === 0) [year, quarter] = [year - 1, 4];
  }
  return list;
}

// -------------------------------------------------------------------- state

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

/** Days past the due day of a review HR started and nobody shared. A correction has no due day of its own. */
export function overdueDays(
  row: Pick<ReviewRow, "status" | "version" | "due_on" | "facts">,
  today: string,
): number {
  if (row.status !== "draft" || row.version > 1 || row.facts?.person_left)
    return 0;
  return Math.max(0, daysBetween(row.due_on, today));
}

/** A newer version was shared, so this one is history. */
export function isReplaced(
  row: Pick<ReviewRow, "person" | "cycle" | "version">,
  all: readonly ReviewRow[],
): boolean {
  return all.some(
    (r) =>
      r.person.id === row.person.id &&
      r.cycle === row.cycle &&
      r.version > row.version &&
      (r.status === "submitted" || r.status === "acknowledged"),
  );
}

export function reviewState(
  row: ReviewRow,
  today: string,
  replaced = false,
): { label: string; tone: Tone } {
  // A cancelled draft of version 1 has the same period as the one started after it: it was never replaced.
  if (replaced && row.status !== "cancelled")
    return { label: "Replaced", tone: "neutral" };
  switch (row.status) {
    case "submitted":
      return { label: "Shared", tone: "info" };
    case "acknowledged":
      return { label: "Acknowledged", tone: "ok" };
    case "cancelled":
      return { label: "Cancelled", tone: "neutral" };
    default: {
      const late = overdueDays(row, today);
      if (late > 0)
        return {
          label: `Overdue by ${late === 1 ? "1 day" : `${late} days`}`,
          tone: "critical",
        };
      return {
        label: row.version > 1 ? "Correction, draft" : "Draft",
        tone: "attention",
      };
    }
  }
}

/** One row for each person and period: the newest that is not cancelled, or a cancelled one if there is no other. */
export function newestPerPeriod<T extends ReviewRow>(rows: readonly T[]): T[] {
  const best = new Map<string, T>();
  for (const row of rows) {
    const key = `${row.person.id} ${row.cycle}`;
    const had = best.get(key);
    const better =
      !had ||
      (had.status === "cancelled" && row.status !== "cancelled") ||
      (row.status !== "cancelled" && row.version > had.version);
    if (better) best.set(key, row);
  }
  return rows.filter(
    (row) => best.get(`${row.person.id} ${row.cycle}`) === row,
  );
}

export interface CycleProgress {
  cycle: string;
  total: number;
  shared: number;
  acknowledged: number;
  overdue: number;
}

/** How far each period is: counts of people, never a percentage of something unlike. */
export function cycleProgress(
  rows: readonly ReviewRow[],
  today: string,
): CycleProgress[] {
  const lines = new Map<string, CycleProgress>();
  const people = new Set<string>();
  const shared = (r: ReviewRow) =>
    r.status === "submitted" || r.status === "acknowledged";
  for (const row of rows) {
    if (row.status === "cancelled") continue;
    const key = `${row.person.id} ${row.cycle}`;
    if (people.has(key)) continue;
    people.add(key);
    const versions = rows.filter(
      (r) => r.person.id === row.person.id && r.cycle === row.cycle,
    );
    const newest = versions
      .filter(shared)
      .reduce<ReviewRow | null>(
        (a, b) => (a && a.version > b.version ? a : b),
        null,
      );
    const line = lines.get(row.cycle) ?? {
      cycle: row.cycle,
      total: 0,
      shared: 0,
      acknowledged: 0,
      overdue: 0,
    };
    line.total += 1;
    if (newest) line.shared += 1;
    if (newest?.status === "acknowledged") line.acknowledged += 1;
    if (versions.some((r) => overdueDays(r, today) > 0)) line.overdue += 1;
    lines.set(row.cycle, line);
  }
  return [...lines.values()].sort((a, b) => b.cycle.localeCompare(a.cycle));
}

// ----------------------------------------------------------------------- KPIs

/** One KPI of a review (kpi.review_snapshot). Hidden: its name only. */
export interface ReviewKpi {
  code: string;
  name: string;
  hidden: boolean;
  unit?: string;
  direction?: string;
  cadence?: KpiRow["cadence"];
  /** On the person's scorecard when the review was shared; false: from an earlier role. */
  listed?: boolean;
  active?: boolean;
  weight?: number | null;
  target?: number | null;
  measured?: boolean;
  start?: string | null;
  end?: string | null;
  running?: boolean;
  num?: number | null;
  den?: number | null;
  value?: number | null;
  complete?: boolean;
  breakdown?: BreakdownPart[] | null;
  /** A finished number that could still change when the numbers were taken: until this day at the latest. */
  open_until?: string | null;
  periods?: {
    end: string;
    num: number | null;
    den: number | null;
    value: number | null;
    target: number | null;
    complete: boolean;
  }[];
}

export interface ReviewKpis {
  /** A draft: the numbers as they stand now. */
  live: boolean;
  taken_at?: string;
  from?: string;
  to?: string;
  /** null: no numbers were kept with this review. */
  kpis: ReviewKpi[] | null;
}

/** The same row the KPI pages work with, so both say the same about the same number. */
function asKpiRow(kpi: ReviewKpi): KpiRow {
  return {
    code: kpi.code,
    name: kpi.name,
    hidden: kpi.hidden,
    unit: kpi.unit,
    direction: kpi.direction,
    active: kpi.active === true,
    target: kpi.target ?? null,
    measurement_id: kpi.measured ? kpi.code : null,
    running: kpi.running === true,
    numerator: kpi.num ?? null,
    denominator: kpi.den ?? null,
    actual: kpi.value ?? null,
    data_complete: kpi.complete === true,
    breakdown: kpi.breakdown ?? null,
    past: [],
  } as Partial<KpiRow> as KpiRow;
}

const isMark = (part: BreakdownPart, key: string) =>
  part.by === "status" && part.key === key;

/** Several numbers that are never one (G-11): ROAS on Meta and on Google. */
export function kpiParts(kpi: ReviewKpi): BreakdownPart[] | null {
  const parts = kpi.breakdown ?? [];
  if (kpi.hidden || !parts.some((p) => isMark(p, "split_only"))) return null;
  return parts.filter(
    (p) => !["status", "left_out", "not_counted", "open_until"].includes(p.by),
  );
}

/** What stands in the number's place, and beside it. */
export function kpiWords(kpi: ReviewKpi): {
  value: string;
  missing: boolean;
  note: string | null;
  verdict: Verdict | null;
} {
  const row = asKpiRow(kpi);
  if (kpiParts(kpi))
    return {
      value: "Several numbers",
      missing: true,
      note: kpi.complete ? null : NO_VALUE.incomplete,
      verdict: null,
    };
  const state = stateOf(row);
  if (row.actual === null)
    return {
      value: NO_VALUE[state],
      missing: true,
      note: null,
      verdict: state === "hidden" ? null : verdictOf(row),
    };
  return {
    value: measuredText(row.actual, row.unit, row.numerator, row.denominator),
    missing: false,
    note: state === "incomplete" || state === "failed" ? NO_VALUE[state] : null,
    verdict: verdictOf(row),
  };
}

const CADENCE: Readonly<Record<string, [string, string]>> = {
  day: ["day", "days"],
  week: ["week", "weeks"],
  month: ["month", "months"],
};

/** "On target in 2 of 3 months, 1 with incomplete data": counted, never averaged (G-11). */
export function periodsText(kpi: ReviewKpi): string | null {
  const words = CADENCE[kpi.cadence ?? ""];
  const all = kpi.periods ?? [];
  if (kpi.hidden || !words || all.length < 2 || kpiParts(kpi)) return null;
  const many = (n: number) => `${n} ${n === 1 ? words[0] : words[1]}`;
  const judged = kpi.active
    ? all.filter((p) => p.value !== null && p.target !== null)
    : [];
  const met = judged.filter((p) =>
    kpi.direction === "down" ? p.value! <= p.target! : p.value! >= p.target!,
  ).length;
  const unsure = all.filter((p) => !p.complete).length;
  return [
    judged.length > 0
      ? `On target in ${met} of ${many(judged.length)}`
      : `${many(all.length)} measured`,
    ...(unsure > 0 ? [`${unsure} with incomplete data`] : []),
  ].join(", ");
}

export function periodLine(
  kpi: ReviewKpi,
  period: NonNullable<ReviewKpi["periods"]>[number],
): string {
  const value =
    period.value === null
      ? period.complete
        ? NO_VALUE.nothing_due
        : NO_VALUE.incomplete
      : measuredText(period.value, kpi.unit ?? "", period.num, period.den) +
        (period.complete ? "" : ", data incomplete");
  return `Until ${formatDate(period.end)}: ${value}`;
}

/** The last day any of these numbers could still change; null when all of them are final or still running. */
export function openUntil(kpis: readonly ReviewKpi[] | null): string | null {
  return (kpis ?? []).reduce<string | null>((last, kpi) => {
    const day = kpi.hidden ? null : (kpi.open_until ?? null);
    return day && (!last || day > last) ? day : last;
  }, null);
}

// --------------------------------------------------------------------- texts

export const SCORES = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const;
export const scoreText = (score: number | null) =>
  score === null ? "Not scored" : `${score} of 5`;

export const TEXT_MAX = 5000;
export const GOAL_MAX = 500;
export const GOALS_MAX = 10;
export const REASON_MAX = 500;
/** What the browser keeps of a half-written comment (threads/drafts.ts). */
export const COMMENT_MAX = 4000;

export interface ReviewText {
  score: number | null;
  strengths: string;
  improvements: string;
  goals: Goal[];
  reason: string;
}

/** What is missing before a review can be shared, in the database's order (share_performance_review). */
export function missingBeforeSharing(
  text: ReviewText,
  correction: boolean,
): string[] {
  const missing: string[] = [];
  if (text.score === null) missing.push("Choose a score.");
  if (text.strengths.trim() === "" && text.improvements.trim() === "")
    missing.push("Write what went well or what to improve.");
  if (
    wholeGoals(text.goals).some(
      (g) => g.goal.trim() === "" || g.due_on === null,
    )
  )
    missing.push("Give every goal a text and a date.");
  if (correction && text.reason.trim() === "")
    missing.push("Say why the review is corrected.");
  return missing;
}

/** Without the lines nothing was written in. */
export const wholeGoals = (goals: readonly Goal[]): Goal[] =>
  goals.filter((g) => g.goal.trim() !== "" || g.due_on !== null);

export const SKIPPED: Readonly<Record<string, string>> = {
  own: "nobody starts their own review",
  joined_later: "joined after the quarter",
  exists: "already has one",
  no_reviewer: "nobody above them may write reviews",
};

export const REVIEW_STALE =
  "This review was changed after this page was opened. Nothing was saved over it.";
