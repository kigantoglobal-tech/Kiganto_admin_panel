import { addDays, dayRange } from "@/app/(app)/updates/_lib/dates";
import { requireMe } from "@/lib/auth/require-me";
import { formatDate, formatTime, istDateKey } from "@/lib/format";
import { inParts } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import type { MeetingRow } from "./data";
import type { Conflict } from "./schema";

/**
 * Who of a meeting is booked elsewhere at the same time (docs/02 F16, P:801).
 * public.meeting_conflicts, asked through meetings_busy, decides what may be said: the title of a meeting
 * the reader may open, and of anything else only that the person is busy.
 */

/** How many people one question takes. */
const PEOPLE = 50;
/** How many questions one call of public.meetings_busy takes. */
const ASKS = 40;

/** Those whose time counts, as in the rule meeting_conflict: required, and not declined. */
function needed(meeting: MeetingRow) {
  return meeting.status !== "scheduled"
    ? []
    : meeting.participants.flatMap((p) =>
        p.person && p.required && p.response !== "declined" ? [p.person] : [],
      );
}

const overlap = (
  a: { from: string; to: string },
  b: { from: string; to: string },
) =>
  Date.parse(a.from) < Date.parse(b.to) &&
  Date.parse(b.from) < Date.parse(a.to);

/**
 * When the people of these meetings are busy, a day at a time: for one day the
 * database gives the times also of what the reader may not open. It says
 * nothing about the past. Null when it could not be asked.
 */
export async function loadBusy(
  week: string,
  today: string,
  rows: readonly MeetingRow[],
): Promise<Conflict[] | null> {
  await requireMe();
  const asks = dayRange(week, addDays(week, 6))
    .filter((day) => day >= today)
    .flatMap((day) => {
      const span = {
        from: `${day}T00:00:00+05:30`,
        to: `${addDays(day, 1)}T00:00:00+05:30`,
      };
      const ids = [
        ...new Set(
          rows
            .filter((m) => overlap(span, { from: m.starts_at, to: m.ends_at }))
            .flatMap((m) => needed(m).map((person) => person.id)),
        ),
      ];
      return Array.from({ length: Math.ceil(ids.length / PEOPLE) }, (_, i) => ({
        ...span,
        people: ids.slice(i * PEOPLE, (i + 1) * PEOPLE),
      }));
    });
  if (asks.length === 0) return [];
  const supabase = await createClient();
  const answers = await Promise.all(
    inParts(asks, ASKS).map(
      (part) =>
        // Not in the generated types yet (P5-FIX); the casts go when they are made again.
        supabase.rpc(
          "meetings_busy" as never,
          { p_asks: part } as never,
        ) as unknown as PromiseLike<{
          data: Conflict[] | null;
          error: unknown;
        }>,
    ),
  );
  if (answers.some(({ data, error }) => error || !Array.isArray(data)))
    return null;
  return answers.flatMap(({ data }) => data ?? []);
}

/**
 * The clashes of one meeting in words, one line for each other meeting:
 * "Dev S. also in “Proposal follow-up” at 3:30 pm".
 */
export function clashesOf(
  meeting: MeetingRow,
  busy: readonly Conflict[],
): string[] {
  const span = { from: meeting.starts_at, to: meeting.ends_at };
  const day = istDateKey(meeting.starts_at);
  const lines = new Map<string, Set<string>>();
  for (const person of needed(meeting))
    for (const other of busy) {
      if (
        other.person_id !== person.id ||
        other.meeting_id === meeting.id ||
        !overlap(span, { from: other.busy_from, to: other.busy_to })
      )
        continue;
      const at =
        istDateKey(other.busy_from) === day
          ? ""
          : `${formatDate(other.busy_from)}, `;
      // Of a hidden one the times are cut to the day and joined, so they would not be its own.
      const what = other.title
        ? `also in “${other.title}” at ${at}${formatTime(other.busy_from)}`
        : "also busy with something else at this time";
      lines.set(what, (lines.get(what) ?? new Set()).add(person.name));
    }
  return [...lines].map(([what, names]) => `${[...names].join(", ")} ${what}`);
}
