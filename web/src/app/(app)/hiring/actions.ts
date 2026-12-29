"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { z } from "zod";
import {
  type Conflict,
  conflictKey,
  istLocalToIso,
} from "@/app/(app)/calendar/_lib/schema";
import type { PeopleFormState } from "@/app/(app)/people/actions";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import {
  AGAIN,
  approvedRequisitionSchema,
  askInterviewSchema,
  bookSchema,
  cancelInterviewSchema,
  candidateSchema,
  type DbError,
  decideSchema,
  feedbackSchema,
  hiringErrorMessage,
  idSchema,
  moveSchema,
  requisitionSchema,
  STALE,
  statusSchema,
} from "./_lib/schema";

/**
 * Hiring writes (docs/02 F21), as the signed-in person. RLS, the guards and
 * the functions of 20261226070000_31_hiring.sql decide (G-04). Everything
 * about a candidate travels in the form's body, never in an address, and no
 * message repeats it.
 */

export type HiringFormState = PeopleFormState;
export interface BookState extends HiringFormState {
  /** The clashes found before saving; nothing has been saved. */
  conflicts?: Conflict[];
  /** What the clashes were found for (conflictKey). */
  seen?: string;
}

function typed(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  return values;
}

function read<S extends z.ZodType>(
  schema: S,
  input: unknown,
  values: Record<string, string>,
): { data: z.output<S> } | { state: HiringFormState } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { data: parsed.data };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  // A hidden field that does not parse has no place to show its message.
  const error =
    fields.id ?? fields.version ?? fields.candidate_id ?? fields.form;
  return { state: { fields, values, ...(error ? { error } : {}) } };
}

function refresh() {
  revalidatePath("/hiring");
  revalidatePath("/hiring/[id]", "page");
  revalidatePath("/hiring/candidates/[id]", "page");
  revalidatePath("/calendar");
}

function refused(
  error: DbError | null,
  values?: Record<string, string>,
): HiringFormState {
  const message = hiringErrorMessage(error);
  return { error: message, values, stale: message === STALE };
}

/** The values the form was filled with, from its hidden field. */
function filledWith(
  values: Record<string, string>,
): Record<string, unknown> | null {
  try {
    const was: unknown = JSON.parse(values.was ?? "");
    return was !== null && typeof was === "object" && !Array.isArray(was)
      ? (was as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

// ------------------------------------------------------------- requisitions

export async function raiseRequisition(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  const me = await requireMe();
  const values = typed(formData);
  const form = read(requisitionSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("requisitions")
    .insert({ ...form.data, requested_by: me.person.id, ...onceId(values) })
    .select("id")
    .single();
  if (error || !data) return refused(error, values);
  refresh();
  return openMade(`/hiring/${data.id}`);
}

/**
 * Writes only the fields that differ from what the form was filled with, and
 * only while each still holds that value (as savePersonFields).
 */
export async function saveRequisition(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const key = idSchema.safeParse(values);
  const was = filledWith(values);
  if (!key.success || !was) return { error: AGAIN, values };
  const form = read(
    values.approved === "yes" ? approvedRequisitionSchema : requisitionSchema,
    values,
    values,
  );
  if ("state" in form) return form.state;
  const change = Object.fromEntries(
    Object.entries(form.data).filter(
      ([name, value]) => value !== (was[name] ?? null),
    ),
  );
  if (Object.keys(change).length === 0)
    return { saved: true, message: "Nothing to change." };
  const supabase = await createClient();
  let query = supabase
    .from("requisitions")
    .update(change)
    .eq("id", key.data.id);
  for (const name of Object.keys(change)) {
    const before = was[name] ?? null;
    query =
      before === null ? query.is(name, null) : query.eq(name, String(before));
  }
  const { data, error } = await query.select("id");
  if (error) return refused(error, values);
  if (!data?.length) return { error: STALE, values, stale: true };
  refresh();
  return { saved: true, message: "Saved.", stored: change };
}

/** Approve or decline, as the version the person saw. The Founder is told when the Business Head approves their own. */
export async function decideRequisition(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(decideSchema, values, values);
  if ("state" in form) return form.state;
  const { id, version, to, note } = form.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_requisition", {
    p_id: id,
    p_seen: version,
    p_approve: to === "approve",
    p_note: note,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: to === "approve" ? "Approved." : "Declined." };
}

export async function moveRequisition(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(statusSchema, values, values);
  if ("state" in form) return form.state;
  const { id, version, to, note } = form.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_requisition", {
    p_id: id,
    p_seen: version,
    p_to: to,
    p_note: note,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Saved." };
}

// --------------------------------------------------------------- candidates

export async function addCandidate(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const key = idSchema.safeParse(values);
  if (!key.success) return { error: AGAIN, values };
  const form = read(candidateSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase
    .from("candidates")
    .insert({ ...form.data, requisition_id: key.data.id, ...onceId(values) });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Added." };
}

export async function saveCandidate(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const key = idSchema.safeParse(values);
  const was = filledWith(values);
  if (!key.success || !was) return { error: AGAIN, values };
  const form = read(candidateSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_candidate", {
    p_id: key.data.id,
    p_was: was,
    p_new: form.data,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Saved.", stored: form.data };
}

export async function moveCandidate(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(moveSchema, values, values);
  if ("state" in form) return form.state;
  const { id, version, to, note, day } = form.data;
  const supabase = await createClient();
  const { error } = await supabase.rpc("move_candidate", {
    p_id: id,
    p_seen: version,
    p_to: to,
    p_note: note,
    p_on: day,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Moved." };
}

// --------------------------------------------------------------- interviews

export async function askInterview(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(askInterviewSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("ask_interview", {
    p_candidate_id: form.data.id,
    p_wanted_by: form.data.day,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Asked for." };
}

export async function dropInterview(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(idSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("drop_interview_request", {
    p_interview_id: form.data.id,
  });
  if (error) return refused(error);
  refresh();
  return { saved: true, message: "Dropped." };
}

/** Whoever may book calls one off, also when the person who booked it has left. */
export async function cancelInterview(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(cancelInterviewSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("cancel_interview", {
    p_interview_id: form.data.id,
    p_version: form.data.version,
  });
  if (error) return refused(error);
  refresh();
  return { saved: true, message: "Called off." };
}

/**
 * Books or moves an interview as a meeting of the person, like saveMeeting:
 * with a clash and no reason, or with a clash they were not shown, nothing is
 * saved and the clashes come back.
 */
export async function bookInterview(
  previous: BookState,
  formData: FormData,
): Promise<BookState> {
  await requireMe();
  const people = formData.getAll("people").map(String);
  const values = { ...typed(formData), people: people.join(" ") };
  const form = read(bookSchema, { ...values, people }, values);
  if ("state" in form) return form.state;
  const v = form.data;
  const key = conflictKey({
    starts: v.starts,
    ends: v.ends,
    people: v.people.map((id) => ({ id, required: true })),
  });
  const shown = previous.seen === key && (previous.conflicts?.length ?? 0) > 0;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("book_interview", {
    p_candidate_id: v.candidate_id,
    p_interview_id: v.interview_id,
    p_version: v.version,
    p_details: {
      starts_at: istLocalToIso(v.starts),
      ends_at: istLocalToIso(v.ends),
      location: v.location,
    },
    p_people: v.people,
    p_conflict_reason: shown ? v.conflict_reason : null,
    p_seen: shown ? previous.conflicts : [],
  });
  if (error) return refused(error, values);
  const result = data as { saved: boolean; conflicts?: Conflict[] } | null;
  if (!result?.saved)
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
  refresh();
  return { saved: true, message: "Booked." };
}

/** The interviewer's own words, once (docs/04 §3 note 9). */
export async function sendFeedback(
  _previous: HiringFormState,
  formData: FormData,
): Promise<HiringFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(feedbackSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("send_interview_feedback", {
    p_interview_id: form.data.id,
    p_recommendation: form.data.recommendation,
    p_notes: form.data.notes,
  });
  if (error) return refused(error, values);
  refresh();
  return { saved: true, message: "Sent." };
}
