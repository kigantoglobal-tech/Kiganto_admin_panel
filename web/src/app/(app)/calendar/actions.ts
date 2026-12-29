"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  type Conflict,
  conflictKey,
  istLocalToIso,
  meetingErrorMessage,
  meetingSchema,
  UUID,
} from "./_lib/schema";

/**
 * Meeting writes (docs/02 F16), as the signed-in person. save_meeting runs
 * with the caller's rights, so RLS and the triggers of
 * 20261225080000_27_calendar.sql decide everything (G-04). With a clash and
 * no reason, or with a clash that was not in the list the person saw, it
 * saves nothing and returns the present clashes, which the form shows.
 */

export interface MeetingFormState {
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  saved?: boolean;
  /** The clashes found before saving; nothing has been saved. */
  conflicts?: Conflict[];
  /** What the clashes were found for (conflictKey). */
  seen?: string;
}

function valuesOf(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  return values;
}

export async function saveMeeting(
  previous: MeetingFormState,
  formData: FormData,
): Promise<MeetingFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = meetingSchema.safeParse(values);
  if (!parsed.success) {
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues)
      fields[String(issue.path[0] ?? "form")] ??= issue.message;
    return { fields, values };
  }
  const v = parsed.data;
  const key = conflictKey(v);
  const shown = previous.seen === key && (previous.conflicts?.length ?? 0) > 0;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_meeting", {
    p_meeting_id: v.id,
    p_details: {
      kind: v.kind,
      title: v.title,
      starts_at: istLocalToIso(v.starts),
      ends_at: istLocalToIso(v.ends),
      brand_id: v.brand_id,
      opportunity_id: v.opportunity_id,
      project_id: v.project_id,
      location: v.location,
      agenda: v.agenda,
    },
    p_people: v.people.map((p) => ({ person_id: p.id, required: p.required })),
    p_guests: v.guests,
    p_conflict_reason: shown ? v.conflict_reason : null,
    p_seen: shown ? previous.conflicts : [],
  });
  if (error) return { error: meetingErrorMessage(error), values };
  const result = data as
    { saved: true; id: string } | { saved: false; conflicts: Conflict[] };
  if (!result?.saved) {
    return {
      values,
      conflicts: result?.conflicts ?? [],
      seen: key,
      fields: shown
        ? {
            conflict_reason: v.conflict_reason
              ? "The clashes changed since you last looked. Read the list again before saving."
              : "Say why it is booked over this.",
          }
        : undefined,
    };
  }
  revalidatePath("/calendar");
  revalidatePath(`/calendar/${result.id}`);
  return openMade(`/calendar/${result.id}`);
}

/** The organiser cancels (never deletes, G-02), or marks the meeting done with its outcome. */
export async function closeMeeting(
  _previous: MeetingFormState,
  formData: FormData,
): Promise<MeetingFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const { id, status } = values;
  if (!UUID.test(id ?? "") || !["cancelled", "done"].includes(status ?? ""))
    return { error: meetingErrorMessage({ code: "22023" }), values };
  const outcome = (values.outcome ?? "").trim().slice(0, 4000);
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("meetings")
    .update(
      status === "done" ? { status, outcome: outcome || null } : { status },
    )
    .eq("id", id)
    .select("id");
  if (error) return { error: meetingErrorMessage(error), values };
  if (!data || data.length === 0)
    return { error: "Only the organiser can change this meeting.", values };
  revalidatePath("/calendar");
  revalidatePath(`/calendar/${id}`);
  return { saved: true };
}

/** The signed-in participant's own answer. */
export async function respondToMeeting(
  _previous: MeetingFormState,
  formData: FormData,
): Promise<MeetingFormState> {
  await requireMe();
  const { id, response } = valuesOf(formData);
  if (
    !UUID.test(id ?? "") ||
    !["accepted", "declined", "tentative"].includes(response ?? "")
  )
    return { error: meetingErrorMessage({ code: "22023" }) };
  const supabase = await createClient();
  const { error } = await supabase.rpc("meeting_respond", {
    p_meeting_id: id,
    p_response: response,
  });
  if (error) return { error: meetingErrorMessage(error) };
  revalidatePath("/calendar");
  revalidatePath(`/calendar/${id}`);
  return { saved: true };
}
