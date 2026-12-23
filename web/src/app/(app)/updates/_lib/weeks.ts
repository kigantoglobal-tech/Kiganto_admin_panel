import { formatDate, formatTime, IST_TIME_ZONE } from "@/lib/format";
import { addDays } from "./dates";

/**
 * A summary's week_start is the Monday it is due on; it covers the week
 * before (07_updates, QA-2). Labels name the covered week, and the due time
 * is shown on its own, from the database (weekly_summary_board.due_at).
 */
export function coveredWeek(weekStart: string): string {
  return addDays(weekStart, -7);
}

/** The remark label of a summary, as the database writes it (threads.record_facts). */
export function summaryLabel(department: string, week: string): string {
  const covered = coveredWeek(week);
  const [, , d] = covered.split("-");
  const month = formatDate(covered, { year: "never" }).split(" ")[2] ?? "";
  return `${department} · weekly summary, week of ${d} ${month}`;
}

export function weekText(week: string): string {
  return `Week of ${formatDate(coveredWeek(week))}`;
}

/** "Due Mon 21 Dec, 11:00 am" (or "due …" inside a sentence). */
export function dueText(dueAt: string, inline = false): string {
  return `${inline ? "due" : "Due"} ${formatDate(dueAt)}, ${formatTime(dueAt)}`;
}

/** "Monday 11:00 am": the weekday and time a summary is due, as the database says. */
export function dueRule(dueAt: string): string {
  const weekday = new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    timeZone: IST_TIME_ZONE,
  }).format(new Date(dueAt));
  return `${weekday} ${formatTime(dueAt)}`;
}
