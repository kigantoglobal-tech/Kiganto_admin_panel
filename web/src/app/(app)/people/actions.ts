"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import {
  askHrSchema,
  giveToHrSchema,
  askLeaveSchema,
  assignPolicySchema,
  capacitySchema,
  hrMoveSchema,
  idSchema,
  leaveMoveSchema,
  peopleErrorMessage,
  personSchema,
  privateSchema,
  STALE,
} from "./_lib/schema";

/**
 * People writes (docs/02 F21), as the signed-in person. RLS and the guards
 * decide (docs/04 §3): a person asks for leave and their line or HR decides
 * it, HR answers HR requests, assigns policies and keeps the records, and
 * only HR reaches the private details. The New joiner panel has its own.
 */

export interface PeopleFormState {
  error?: string;
  fields?: Record<string, string>;
  /** What was typed, given back after a refused save. */
  values?: Record<string, string>;
  saved?: boolean;
  message?: string;
  /** What the person's own save stored: the form is filled from it now. */
  stored?: object;
  /** The row is not what the form was filled from any more. */
  stale?: boolean;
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
): { data: z.output<S> } | { state: PeopleFormState } {
  const parsed = schema.safeParse(input);
  if (parsed.success) return { data: parsed.data };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  // A hidden field that does not parse has no place to show its message.
  const error = fields.id ?? fields.seen ?? fields.version ?? fields.form;
  return { state: { fields, values, ...(error ? { error } : {}) } };
}

function refresh() {
  revalidatePath("/people");
  revalidatePath("/people/[id]", "page");
  revalidatePath("/calendar");
}

// -------------------------------------------------------------------- leave

export async function askLeave(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  const me = await requireMe();
  const values = typed(formData);
  const form = read(askLeaveSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase
    .from("leave_requests")
    .insert({ ...form.data, person_id: me.person.id, ...onceId(values) });
  if (error) return { error: peopleErrorMessage(error), values };
  refresh();
  return { saved: true, message: "Sent for a decision." };
}

/** Approve, decline or cancel. A request that changed since the page was read is left alone. */
export async function moveLeave(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(leaveMoveSchema, values, values);
  if ("state" in form) return form.state;
  const { id, seen, to } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("leave_requests")
    .update({ status: to })
    .eq("id", id)
    .eq("updated_at", seen)
    .in("status", to === "cancelled" ? ["pending", "approved"] : ["pending"])
    .select("id");
  if (error) return { error: peopleErrorMessage(error) };
  refresh();
  if (!data?.length)
    return {
      error:
        "This request changed, or it is not yours to decide. Look at it again.",
    };
  return { saved: true, message: "Saved." };
}

// -------------------------------------------------------------- HR requests

export async function askHr(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  const me = await requireMe();
  const values = typed(formData);
  // Two answers to "who reads it" are none.
  if (formData.getAll("readers").length !== 1) delete values.readers;
  if (formData.getAll("readers_shown").length !== 1)
    delete values.readers_shown;
  const form = read(askHrSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const founder = form.data.readers === "founder";
  const { error } = await supabase.from("hr_requests").insert({
    summary: form.data.summary,
    person_id: me.person.id,
    founder_only: founder,
    ...onceId(values),
  });
  if (error) return { error: peopleErrorMessage(error), values };
  refresh();
  return {
    saved: true,
    message: founder
      ? "Sent to the Founder, and to nobody else."
      : "Sent to HR.",
  };
}

/** The Founder gives a request that only the Founder reads to HR. There is no way back. */
export async function giveRequestToHr(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(giveToHrSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await supabase.rpc("give_request_to_hr", {
    p_id: form.data.id,
    p_seen: form.data.seen,
  });
  if (error)
    return {
      error:
        "It was not given to HR: it changed, or it is answered already. Look at it again.",
    };
  refresh();
  return { saved: true, message: "HR has it now." };
}

/** The Business Head takes back that somebody should become HR. */
export async function withdrawHrRole(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const parsed = idSchema.safeParse(typed(formData));
  if (!parsed.success) return { error: "Open the page again." };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_hr_request", {
    p_request_id: parsed.data.id,
  });
  refresh();
  if (error)
    return {
      error:
        "It was not taken back: the Founder has decided meanwhile, or it is gone. Look at it again.",
    };
  return { saved: true, message: "Taken back. Their role stays." };
}

export async function moveHrRequest(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(hrMoveSchema, values, values);
  if ("state" in form) return form.state;
  const { id, seen, to } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("hr_requests")
    .update({ status: to })
    .eq("id", id)
    .eq("updated_at", seen)
    .in("status", ["open", "in_progress"])
    .select("id");
  if (error) return { error: peopleErrorMessage(error) };
  refresh();
  if (!data?.length)
    return {
      error: "This request changed, or you cannot move it. Look at it again.",
    };
  return { saved: true, message: "Saved." };
}

// ----------------------------------------------------------------- policies

export async function assignPolicy(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(assignPolicySchema, values, values);
  if ("state" in form) return form.state;
  const { policy, who } = form.data;
  const target = who.slice(who.indexOf(":") + 1);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("assign_policy", {
    p_policy: policy,
    p_person_id: who.startsWith("person:") ? target : null,
    p_department_id: who.startsWith("department:") ? target : null,
  });
  if (error || !data) return { error: peopleErrorMessage(error), values };
  refresh();
  const { assigned, already } = data as { assigned: number; already: number };
  const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);
  return {
    saved: true,
    message:
      `Assigned to ${people(assigned)}.` +
      (already > 0 ? ` ${people(already)} already had it.` : ""),
  };
}

/** Only the person themself; the database writes the time. */
export async function acknowledgePolicy(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  const me = await requireMe();
  const values = typed(formData);
  const form = read(idSchema, values, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("policy_acknowledgements")
    .update({ acknowledged_at: new Date().toISOString() })
    .eq("id", form.data.id)
    .eq("person_id", me.person.id)
    .is("acknowledged_at", null)
    .select("id");
  if (error) return { error: peopleErrorMessage(error) };
  refresh();
  if (!data?.length)
    return { error: "This policy is already acknowledged, or is not yours." };
  return { saved: true, message: "Acknowledged." };
}

// ------------------------------------------------------------------- person

type Row = Record<string, unknown>;

/** An array column as PostgREST compares it. */
const asFilter = (value: unknown) =>
  Array.isArray(value) ? `{${value.join(",")}}` : value;

/**
 * Writes only the fields that differ from what the form was filled with, and
 * only while each of them still holds that value: HR's form, the Team Lead's
 * capacity and the system edit the same row and never undo each other.
 */
async function savePersonFields(
  id: string,
  next: Row,
  was: Row,
  values: Record<string, string>,
): Promise<PeopleFormState> {
  const change = Object.fromEntries(
    Object.entries(next).filter(
      ([name, value]) =>
        JSON.stringify(value) !== JSON.stringify(was[name] ?? null),
    ),
  );
  if (Object.keys(change).length === 0)
    return { saved: true, message: "Nothing to change." };
  const supabase = await createClient();
  let query = supabase.from("people").update(change).eq("id", id);
  for (const name of Object.keys(change)) {
    const before = was[name] ?? null;
    query =
      before === null
        ? query.is(name, null)
        : query.eq(name, asFilter(before) as string);
  }
  const { data, error } = await query.select("id");
  if (error) return { error: peopleErrorMessage(error), values };
  if (!data?.length) return { error: STALE, values, stale: true };
  refresh();
  return { saved: true, message: "Saved.", stored: change };
}

/** The values the form was filled with, from its hidden field. */
function filledWith(values: Record<string, string>): Row | null {
  try {
    const was: unknown = JSON.parse(values.was ?? "");
    return was !== null && typeof was === "object" && !Array.isArray(was)
      ? (was as Row)
      : null;
  } catch {
    return null;
  }
}

const REOPEN: PeopleFormState = { error: "Open the page again." };

/** HR's fields, for HR, the Business Head and the Founder. The guards keep them off their own row and the Founder's and Business Head's. */
export async function savePerson(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const key = idSchema.safeParse(values);
  const was = filledWith(values);
  if (!key.success || !was) return { ...REOPEN, values };
  const form = read(
    personSchema,
    {
      ...values,
      // A manager HR does not set is not in the form: it stays as it was.
      manager_id: values.manager_id ?? was.manager_id ?? "",
      daily_update_required: values.daily_update_required === "on",
      working_days: [1, 2, 3, 4, 5, 6, 7].filter(
        (d) => values[`day_${d}`] === "on",
      ),
    },
    values,
  );
  if ("state" in form) return form.state;
  return savePersonFields(key.data.id, form.data, was, values);
}

/** The Team Lead's one field on the people of their line (people guard, docs/04 §3). */
export async function saveCapacity(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const key = idSchema.safeParse(values);
  const was = filledWith(values);
  if (!key.success || !was) return { ...REOPEN, values };
  const form = read(capacitySchema, values, values);
  if ("state" in form) return form.state;
  return savePersonFields(key.data.id, form.data, was, values);
}

/**
 * The private details (docs/04 §5): HR only, here and in the database. They
 * travel in the form's body, never in an address, and no message repeats one.
 */
export async function savePrivate(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  const me = await requireMe();
  if (me.role !== "hr")
    return { error: "Only HR reads and saves the private details." };
  const values = typed(formData);
  const form = read(privateSchema, values, values);
  if ("state" in form) return form.state;
  const { id, version, ...details } = form.data;
  const documents = values.documents_complete === "on";
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("save_person_private", {
    p_person_id: id,
    p_version: version,
    p_details: details,
    p_documents_complete: documents,
  });
  if (error || typeof data !== "string") {
    const message = peopleErrorMessage(error);
    return { error: message, values, stale: message === STALE };
  }
  refresh();
  return {
    saved: true,
    message: "Saved.",
    stored: { ...details, documents_complete: documents, version: data },
  };
}
