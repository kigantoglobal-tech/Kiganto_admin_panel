/**
 * Plain words for a refused KPI write (docs/09 §6). Only the database's own
 * messages (20261226040000_32_kpi_pages.sql) become text; anything else gets a
 * general sentence, so no database detail reaches the page (G-06).
 */
const STALE = /changed after this page was opened/;

const KNOWN: readonly [RegExp, (found: RegExpExecArray) => string][] = [
  [
    STALE,
    () =>
      "Nothing was saved. Somebody else changed this after the form was filled in. Copy what you typed if you need it, then load the new values.",
  ],
  [
    /finished period keeps its target; the earliest day is (\d{4}-\d{2}-\d{2})/,
    () =>
      "A finished period keeps its target. Pick a day in the running period or later.",
  ],
  [
    /already held in a finished period/,
    () =>
      "This target already counted in a finished period, so it stays. Set a new one from a later day.",
  ],
  [
    /this KPI counts, so it keeps a target/,
    () =>
      "This KPI counts, so it keeps a target and a baseline for the running period. Stop counting it first, or set another number.",
  ],
  [/at most two years ahead/, () => "Pick a day in the next two years."],
  [/target and a baseline are 0 or more/, () => "Use numbers of 0 or more."],
  [
    /the weights add up to ([\d.]+), not 100/,
    (found) =>
      `The weights add up to ${found[1]}. They have to add up to exactly 100, or all be empty.`,
  ],
  [
    /weight: (.+) counts, so it needs a weight/,
    (found) =>
      `${found[1]} counts, so it needs a weight. Stop counting it first, or give it one.`,
  ],
  [
    /more than 0 and at most 100/,
    () => "A weight is more than 0 and at most 100.",
  ],
  [
    /give it a weight first/,
    () =>
      "Give this KPI a weight first. The weights of the list add up to 100.",
  ],
  [
    /set a target and a baseline first/,
    () => "Set a target and a baseline for this KPI first.",
  ],
];

export function kpiErrorMessage(error: {
  code?: string;
  message?: string;
}): string {
  for (const [pattern, text] of KNOWN) {
    const found = pattern.exec(error.message ?? "");
    if (found) return text(found);
  }
  if (error.code === "42501")
    return "You may not change this. The Founder and the Business Head set weights, targets and what counts; a Team Lead sets the targets of their people and their department.";
  return "That did not work. Nothing was changed. Try again.";
}

export function isStale(error: { message?: string }): boolean {
  return STALE.test(error.message ?? "");
}
