import type { Tone } from "@/lib/enums";
import {
  formatDate,
  formatDateTime,
  formatTime,
  MISSING_LABEL,
} from "@/lib/format";

/**
 * The team view (docs/02 F10): one cell per person per day, as
 * public.daily_update_board returns it. The status is the database's (G-09:
 * working days, holidays and the cut-off are decided in SQL); this file only
 * turns it into words. Missing is "Update not submitted", never zero (G-10).
 */

export const DAY_STATUSES = [
  "submitted",
  "late",
  "missing",
  "due",
  "leave",
  "off",
  "not_due",
] as const;
export type DayStatus = (typeof DAY_STATUSES)[number];

export interface BoardRow {
  person_id: string;
  person_name: string;
  department_id: string | null;
  department_name: string | null;
  day: string;
  status: string;
  note: string | null;
  update_id: string | null;
  submitted_at: string | null;
  is_late: boolean | null;
}

export interface BoardCell {
  day: string;
  status: DayStatus;
  note: string | null;
  updateId: string | null;
  submittedAt: string | null;
}

export interface BoardPerson {
  id: string;
  name: string;
  department: string | null;
  cells: BoardCell[];
}

export function isDayStatus(value: string): value is DayStatus {
  return (DAY_STATUSES as readonly string[]).includes(value);
}

/**
 * Rows into people (in the database's order) and the days they cover. An
 * unknown status from a newer database reads as missing rather than as done.
 */
export function groupBoard(rows: readonly BoardRow[]): {
  days: string[];
  people: BoardPerson[];
} {
  const days = [...new Set(rows.map((row) => row.day))].sort();
  const people = new Map<string, BoardPerson>();
  for (const row of rows) {
    let person = people.get(row.person_id);
    if (!person) {
      person = {
        id: row.person_id,
        name: row.person_name,
        department: row.department_name,
        cells: [],
      };
      people.set(row.person_id, person);
    }
    person.cells.push({
      day: row.day,
      status: isDayStatus(row.status) ? row.status : "missing",
      note: row.note,
      updateId: row.update_id,
      submittedAt: row.submitted_at,
    });
  }
  for (const person of people.values()) {
    person.cells.sort((a, b) => (a.day < b.day ? -1 : 1));
  }
  return { days, people: [...people.values()] };
}

export const STATUS_TONE: Readonly<Record<DayStatus, Tone>> = {
  submitted: "ok",
  late: "attention",
  missing: "critical",
  due: "info",
  leave: "neutral",
  off: "neutral",
  not_due: "neutral",
};

/** The status in words, the same everywhere (cells, my days, captions). */
export const STATUS_WORDS: Readonly<Record<DayStatus, string>> = {
  submitted: "Submitted",
  late: "Submitted late",
  missing: MISSING_LABEL.update,
  due: "Due today",
  leave: "On leave",
  off: "Not a working day",
  not_due: "Not due",
};

/** One cell's text: the status, and when it was submitted (IST). */
export function cellText(cell: BoardCell): {
  main: string;
  detail: string | null;
} {
  switch (cell.status) {
    case "submitted":
      return {
        main: STATUS_WORDS.submitted,
        detail: cell.submittedAt ? formatTime(cell.submittedAt) : null,
      };
    case "late":
      return {
        main: STATUS_WORDS.late,
        detail: cell.submittedAt ? formatDateTime(cell.submittedAt) : null,
      };
    case "off":
      return { main: cell.note ?? STATUS_WORDS.off, detail: null };
    default:
      return { main: STATUS_WORDS[cell.status], detail: null };
  }
}

/** The accessible name of a cell: who, which day and what. */
export function cellName(person: string, cell: BoardCell): string {
  const { main, detail } = cellText(cell);
  return `${person}, ${formatDate(cell.day)}: ${main}${detail ? `, ${detail}` : ""}`;
}

/** "2 submitted, 1 late, 1 update not submitted" for the days that were due. */
export function summarise(people: readonly BoardPerson[]): string {
  const count = (status: DayStatus) =>
    people.reduce(
      (n, person) => n + person.cells.filter((c) => c.status === status).length,
      0,
    );
  const parts = [
    `${count("submitted")} submitted`,
    `${count("late")} late`,
    `${count("missing")} ${count("missing") === 1 ? "update" : "updates"} not submitted`,
  ];
  const due = count("due");
  if (due > 0) parts.push(`${due} due today`);
  return parts.join(", ");
}
