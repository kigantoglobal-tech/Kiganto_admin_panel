import type { AppRole } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { type Sort, sortRows } from "@/lib/sort";
import { wholePercent } from "./model";

/**
 * The Performance page (docs/02 F19): rows, figures and words. No database and
 * no React here.
 *
 * The score of a person comes from public.performance_scores(), which answers
 * null for everybody but the Founder, the Business Head and HR. The page then
 * has no score column, figure, order or note, and none of the rates the score
 * is made of: `scores` null is the one switch.
 */

/**
 * One row of public.performance_people(). The sums (a rate is always the sum
 * over the sum, G-11) come only for people whose score the viewer may read:
 * null for all others.
 */
export interface PersonWork {
  person_id: string;
  name: string;
  role: AppRole;
  department_id: string | null;
  department: string | null;
  manager: string | null;
  owes_updates: boolean;
  /** The 30 finished days that are counted; null when no night has counted this person yet. */
  from_day: string | null;
  to_day: string | null;
  tasks_due: number | null;
  closure_num: number | null;
  closure_den: number | null;
  on_time_num: number | null;
  updates_num: number | null;
  updates_den: number | null;
  quality_num: number | null;
  quality_den: number | null;
  /** Records left out of both sums, because it is not known whether they were in time. */
  unknown: number | null;
  /** null: the viewer does not read this person's work (HR). Never 0 for that. */
  overdue_now: number | null;
  open_now: number | null;
  update_today: "sent" | "missing" | "not_due";
  review_id: string | null;
  review_state: "draft" | "submitted" | "acknowledged" | null;
  review_due_on: string | null;
  review_is_mine: boolean;
}

export type Lack = "tasks" | "updates" | "reviews";

export interface PersonScore {
  id: string;
  /** null: too little to go by. Never 0 for that. */
  score: number | null;
  /** The score of the 30 days before. */
  before: number | null;
  lacks: Lack[];
}

/** The answer of public.performance_scores() for the three who may read it. */
export interface Scores {
  rule: {
    closure: number;
    on_time: number;
    updates: number;
    quality: number;
    min_tasks: number;
    min_updates: number;
    min_reviews: number;
    /** Below this a score is marked. */
    low: number;
  };
  people: PersonScore[];
}

/** num of den in percent; null when there is nothing to divide by (G-10). */
export function rate(num: number | null, den: number | null): number | null {
  return num === null || !den ? null : (100 * num) / den;
}

/** Whole percents, never rounded up to 100: 99.6 is 99. */
export const percentText = (value: number) => `${wholePercent(value)}%`;

export type Column =
  | "name"
  | "score"
  | "closure"
  | "on_time"
  | "updates"
  | "quality"
  | "open"
  | "overdue"
  | "today"
  | "review";

const WITH_SCORES: readonly Column[] = [
  "score",
  "name",
  "closure",
  "on_time",
  "updates",
  "quality",
  "overdue",
  "review",
];
const WITHOUT: readonly Column[] = [
  "name",
  "open",
  "overdue",
  "today",
  "review",
];

/** What can be sorted by; the score and its rates only when there are scores to read. */
export function columnsOf(scores: Scores | null): readonly Column[] {
  return scores ? WITH_SCORES : WITHOUT;
}

const TODAY_ORDER = { missing: 1, sent: 2, not_due: 3 } as const;
export const TODAY: Readonly<
  Record<
    PersonWork["update_today"],
    { label: string; tone: "ok" | "attention" | "neutral" }
  >
> = {
  sent: { label: "Submitted", tone: "ok" },
  missing: { label: "Not submitted yet", tone: "attention" },
  not_due: { label: "Not due today", tone: "neutral" },
};
const REVIEW_ORDER = { draft: 1, submitted: 2, acknowledged: 3 } as const;

export function sortPeople(
  people: readonly PersonWork[],
  sort: Sort<Column>,
  scores: ReadonlyMap<string, PersonScore>,
): PersonWork[] {
  return sortRows(people, sort, (p, key) => {
    switch (key) {
      case "score":
        return scores.get(p.person_id)?.score;
      case "closure":
        return rate(p.closure_num, p.closure_den);
      case "on_time":
        return rate(p.on_time_num, p.tasks_due);
      case "updates":
        return rate(p.updates_num, p.updates_den);
      case "quality":
        return rate(p.quality_num, p.quality_den);
      case "open":
        return p.open_now;
      case "overdue":
        return p.overdue_now;
      case "today":
        return TODAY_ORDER[p.update_today];
      case "review":
        return p.review_state && REVIEW_ORDER[p.review_state];
      default:
        return p.name;
    }
  });
}

const sum = (
  people: readonly PersonWork[],
  pick: (p: PersonWork) => number | null,
) => people.reduce((total, p) => total + (pick(p) ?? 0), 0);

/** The numbers on top, of the people that are listed. */
export function figuresOf(people: readonly PersonWork[]) {
  return {
    people: people.length,
    /** Tasks that are overdue now, of the people whose work the viewer reads; null: of nobody. */
    overdue: people.some((p) => p.overdue_now !== null)
      ? sum(people, (p) => p.overdue_now)
      : null,
    open: people.some((p) => p.open_now !== null)
      ? sum(people, (p) => p.open_now)
      : null,
    onTime: rate(
      sum(people, (p) => p.on_time_num),
      sum(people, (p) => p.tasks_due),
    ),
    updatedToday: people.filter((p) => p.update_today === "sent").length,
    /** Who owes an update today and has not sent it. */
    missingToday: people.filter((p) => p.update_today === "missing").length,
    /** Planned or being written: not shared with the person yet. */
    reviewsDue: people.filter((p) => p.review_state === "draft").length,
  };
}

/** The average of the scores there are, and how many are low. `scored` says of how many people. */
export function scoreFigures(
  people: readonly PersonWork[],
  scores: Scores,
): { average: number | null; scored: number; low: number } {
  const listed = new Set(people.map((p) => p.person_id));
  const known = scores.people.flatMap((s) =>
    listed.has(s.id) && s.score !== null ? [s.score] : [],
  );
  return {
    average: known.length
      ? Math.round(known.reduce((a, b) => a + b, 0) / known.length)
      : null,
    scored: known.length,
    low: known.filter((score) => score < scores.rule.low).length,
  };
}

const LACK: Readonly<Record<Lack, string>> = {
  tasks: "tasks due",
  updates: "daily updates due",
  reviews: "first reviews",
};

/** "Too few tasks due and first reviews": why somebody has no score. */
export function lacksText(lacks: readonly Lack[]): string {
  const words = lacks.map((lack) => LACK[lack]);
  if (words.length === 0) return "Not counted yet";
  const last = words[words.length - 1];
  return `Too few ${words.length > 1 ? `${words.slice(0, -1).join(", ")} and ` : ""}${last}`;
}

/** Against the 30 days before; null when either has no score. */
export function trendOf({
  score,
  before,
}: Pick<PersonScore, "score" | "before">): {
  way: "up" | "down" | "same";
  text: string;
} | null {
  if (score === null || before === null) return null;
  const by = Math.abs(score - before);
  if (by === 0) return { way: "same", text: "Same as before" };
  const way = score > before ? "up" : "down";
  return {
    way,
    text: `${way === "up" ? "Up" : "Down"} ${by} ${by === 1 ? "point" : "points"}`,
  };
}

export function ruleText(rule: Scores["rule"]): string {
  return `Score = ${rule.closure}% task closure + ${rule.on_time}% on-time delivery + ${rule.updates}% daily updates + ${rule.quality}% first-pass quality. Whoever owes no daily updates is scored on the other three. It needs at least ${rule.min_tasks} tasks due, ${rule.min_updates} daily updates due and ${rule.min_reviews} first reviews.`;
}

/** The chip of the review column. */
export function reviewText(
  p: Pick<PersonWork, "review_state" | "review_due_on">,
  today: string,
): { label: string; tone: "ok" | "info" | "attention" | "neutral" } {
  switch (p.review_state) {
    case "acknowledged":
      return { label: "Done", tone: "ok" };
    case "submitted":
      return { label: "Shared", tone: "info" };
    case "draft":
      return p.review_due_on && p.review_due_on < today
        ? {
            label: `Was due ${formatDate(p.review_due_on)}`,
            tone: "attention",
          }
        : {
            label: p.review_due_on
              ? `Due ${formatDate(p.review_due_on)}`
              : "Due",
            tone: "neutral",
          };
    default:
      return { label: "Not planned", tone: "neutral" };
  }
}

/** The departments in the list, by name, for the filter. */
export function departmentsOf(
  people: readonly PersonWork[],
): { id: string; label: string }[] {
  const found = new Map<string, string>();
  for (const p of people)
    if (p.department_id && p.department)
      found.set(p.department_id, p.department);
  return [...found]
    .map(([id, label]) => ({ id, label }))
    .sort((a, b) => a.label.localeCompare(b.label, "en-IN"));
}
