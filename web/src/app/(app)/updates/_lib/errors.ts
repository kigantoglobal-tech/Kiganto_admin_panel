import { REPEAT } from "@/lib/once";

/**
 * Plain words for a refused update or summary (docs/09 §6). Only the
 * database's own fixed messages (05c guard_daily_updates, 07_updates, RLS)
 * become text; anything else
 * gets a general sentence, so no database detail reaches the page (G-06).
 */
export interface DbError {
  code?: string | null;
  message?: string | null;
}

const KNOWN: readonly [RegExp, string][] = [
  [
    /an update is submitted for today or an earlier day/,
    "An update is submitted for today or an earlier day. Keep it as a draft until then.",
  ],
  [
    /a submitted update keeps its day/,
    "This update is submitted, so its day stays the same. Edit the text instead.",
  ],
  [/stays with its author/, "You can only write your own daily update."],
  [/week starts on a Monday/, "A weekly summary's week starts on a Monday."],
  [
    /for this week or an earlier one/,
    "A weekly summary is for this week or an earlier one.",
  ],
  [
    /week of a submitted weekly summary does not change/,
    "This summary is submitted, so its week stays the same.",
  ],
  [/stays with its department/, "A summary stays with its department."],
  [
    /more than 0 and at most 24 hours in one line/,
    "Hours are above 0 and up to 24 in one line. Nothing was saved.",
  ],
  [
    /the lines of one day add up to/,
    "The lines add up to more than 24 hours. Nothing was saved.",
  ],
  [
    /a line names a task or a client/,
    "Each time line needs a task or a client, and each of them once. Nothing was saved.",
  ],
];

/** It changed after the form was filled: nothing is overwritten. */
export function staleMessage(
  what: "update" | "summary",
  values: Readonly<Record<string, string>>,
): string {
  // The press before this one got no answer: it may be what changed it.
  if (values[REPEAT])
    return `What you sent before did arrive, or this ${what} was changed elsewhere. This press saved nothing. Load the new values to see what is stored.`;
  return `This ${what} was changed after you opened it here${what === "update" ? ", for example in another tab" : ""}. Nothing was saved.`;
}

export function updateErrorMessage(
  error: DbError,
  what: "update" | "summary" = "update",
): string {
  const text = error.message ?? "";
  for (const [pattern, words] of KNOWN) {
    if (pattern.test(text)) return words;
  }
  if (error.code === "42501") {
    return what === "update"
      ? "You can only write your own daily update."
      : "Only the department's Team Lead writes its weekly summary.";
  }
  if (error.code === "23505") {
    return "This day already has an update. Reload the page and edit it.";
  }
  if (error.code === "23514" || error.code === "22023") {
    return "Some details are missing or not valid. Check the form and try again.";
  }
  return what === "update"
    ? "Your update could not be saved. What you typed is still here. Try again in a moment."
    : "The summary could not be saved. What you typed is still here. Try again in a moment.";
}
