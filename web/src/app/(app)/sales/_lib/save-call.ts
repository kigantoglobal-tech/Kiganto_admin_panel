import { type Conflict, conflictText } from "@/app/(app)/calendar/_lib/schema";
import { requireMe } from "@/lib/auth/require-me";
import type { createClient } from "@/lib/supabase/server";
import {
  CHANGED,
  CLASH_REASON,
  CLASH_SEEN,
  type DbError,
  NOT_YOURS,
  type Saved,
  type Values,
} from "./errors";

type Db = Awaited<ReturnType<typeof createClient>>;

const BUSY =
  "Not saved yet: someone is busy at this time. Choose another time or person, or say why it is booked anyway.";
const BUSY_AGAIN =
  "Not saved yet: the clashes changed since you last looked. Read the list again before saving.";

/** The clashes the form was shown, as it sends them back. Anything else is none. */
function seenOf(values: Values): unknown[] {
  try {
    const seen: unknown = JSON.parse(values[CLASH_SEEN] ?? "[]");
    return Array.isArray(seen) ? seen : [];
  } catch {
    return [];
  }
}

/** What the person has to do by hand, for the end of "Call saved." */
function leaverNote(
  left: { in_google: boolean; guests: boolean } | undefined,
): string | undefined {
  if (!left) return undefined;
  return [
    " The organiser of the meeting has left, so a new meeting is booked and you are its organiser.",
    left.in_google
      ? " Google Calendar still shows the old one: ask the people on it to delete it there."
      : "",
    left.guests ? " Add the guests again in the calendar." : "",
  ].join("");
}

/**
 * Saves a call, and its meeting when it is still to come, in one step
 * (public.save_call, docs/02 F16). With a clash and no reason nothing is
 * saved, and the form shows who is busy. `base` null adds a call.
 */
export async function saveCallRow(
  db: Db,
  id: string | null,
  call: Record<string, unknown>,
  base: string | null,
  values: Values,
  refused: (error: DbError) => Saved,
): Promise<{ failed: Saved } | { base: string; note?: string }> {
  await requireMe();
  const reason = (values[CLASH_REASON] ?? "").trim().slice(0, 500);
  const seen = seenOf(values);
  const { data, error } = await db.rpc("save_call", {
    p_call_id: id,
    p_call: call,
    p_version: base,
    p_conflict_reason: reason || null,
    p_seen: seen,
  });
  if (error) return { failed: refused(error) };
  const result = data as
    | {
        saved: true;
        id: string;
        updated_at: string;
        /** The old meeting's organiser has left, so this one is new. */
        organiser_left?: { in_google: boolean; guests: boolean };
      }
    | { saved: false; conflicts?: Conflict[] }
    | null;
  if (result?.saved)
    return { base: result.updated_at, note: leaverNote(result.organiser_left) };
  const conflicts = result?.conflicts ?? [];
  if (conflicts.length > 0) {
    const people = await db
      .from("people")
      .select("id, full_name, display_name")
      .in("id", [...new Set(conflicts.map((clash) => clash.person_id))]);
    const names = new Map(
      (people.data ?? []).map((row) => [
        row.id as string,
        (row.display_name || row.full_name) as string,
      ]),
    );
    const missing = seen.length > 0 && !reason;
    return {
      failed: {
        ok: false,
        error: seen.length > 0 && reason ? BUSY_AGAIN : BUSY,
        ...(missing
          ? { fields: { [CLASH_REASON]: "Say why it is booked over this." } }
          : {}),
        clashes: {
          seen: JSON.stringify(conflicts),
          lines: conflicts.map((clash) =>
            conflictText(clash, names.get(clash.person_id) ?? "Someone"),
          ),
        },
      },
    };
  }
  const now = await db
    .from("calls")
    .select("updated_at")
    .eq("id", id ?? "")
    .maybeSingle();
  return {
    failed: {
      ok: false,
      error: now.data && now.data.updated_at !== base ? CHANGED : NOT_YOURS,
    },
  };
}
