"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import { istToday } from "./_lib/dates";
import { staleMessage, updateErrorMessage } from "./_lib/errors";
import { lineFieldFor, readLines } from "./_lib/lines";
import {
  dailyUpdateSchema,
  type Intent,
  parseDeptFields,
  readDeptFields,
  weeklySummarySchema,
} from "./_lib/schema";

/**
 * Daily update and weekly summary writes, as the signed-in person (G-04,
 * G-05: the publishable key and the person's session). RLS decides who
 * writes; the database writes submitted_at, submitted_by and is_late
 * (07_updates; P1-T04b's guard): "submit" only asks for a submission by
 * sending a time, which the database replaces with its own.
 */

export interface FormState {
  /** A message for the whole form. */
  error?: string;
  /** Messages per field, in plain words. */
  fields?: Record<string, string>;
  /** What was typed, so nothing is lost after an error. */
  values?: Record<string, string>;
  /** What was done, for the status line. */
  done?: "draft" | "submitted" | "saved";
  /** Refused because it changed after the form was filled (Filled.tsx). */
  stale?: boolean;
  /** The version a save left. */
  stored?: { version: string };
}

function fieldErrors(issues: { path: PropertyKey[]; message: string }[]) {
  const fields: Record<string, string> = {};
  for (const issue of issues) {
    const name = String(issue.path[0] ?? "form");
    fields[name] ??= issue.message;
  }
  return fields;
}

function formValues(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  return values;
}

/**
 * My daily update for a day: keep a draft, submit it, or save changes after
 * submitting. The text and the time lines are one step in the database
 * (public.save_daily_update): both are saved, or nothing is.
 */
export async function saveDailyUpdate(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  const me = await requireMe();
  const values = formValues(formData);
  const parsed = dailyUpdateSchema.safeParse(values);
  const supabase = await createClient();

  const { data: department } = me.department
    ? await supabase
        .from("departments")
        .select("daily_update_fields")
        .eq("id", me.department.id)
        .maybeSingle()
    : { data: null };
  const deptFields = parseDeptFields(department?.daily_update_fields ?? null);
  const intent = parsed.success ? parsed.data.intent : "submit";
  const dept = readDeptFields(deptFields, values, intent);
  const lines = readLines(values.lines);
  const wrong = { ...dept.errors, ...lines.errors };

  if (!parsed.success || Object.keys(wrong).length > 0) {
    return {
      fields: {
        ...(parsed.success ? {} : fieldErrors(parsed.error.issues)),
        ...wrong,
      },
      values,
    };
  }
  const input = parsed.data;
  // The same rule as the database (05c guard_daily_updates): a draft may be for
  // a later day, a submit may not. This only saves a round trip.
  if (input.intent === "submit" && input.work_date > istToday()) {
    return {
      fields: {
        work_date:
          "An update is submitted for today or an earlier day. Keep it as a draft until then.",
      },
      values,
    };
  }

  const content = {
    completed: input.completed,
    in_progress: input.in_progress,
    pending: input.pending,
    blocker: input.no_blocker ? null : input.blocker,
    no_blocker: input.no_blocker,
    next_step: input.next_step,
    dept_fields: dept.value as Json,
  };
  const { data, error } = await supabase.rpc("save_daily_update", {
    p_day: input.work_date,
    p_content: content,
    p_submit: input.intent === "submit",
    p_lines: lines.value,
    ...(values.seen ? { p_seen: values.seen } : {}),
  });
  if (error?.code === "42501" && isUuid(error.details)) {
    // The task or the client this person may not log time to (any more).
    return {
      fields: {
        [lineFieldFor(values.lines, error.details)]:
          "You do not work on this now, so no time can be added to it. Take this line off.",
      },
      values,
    };
  }
  if (error?.details === "stale")
    return { error: staleMessage("update", values), stale: true, values };
  if (error) return { error: updateErrorMessage(error), values };

  revalidatePath("/updates");
  const { version, submitted } = data as unknown as {
    version: string;
    submitted: boolean;
  };
  return { done: doneAs(input.intent, submitted), stored: { version } };
}

/** What a save did, from what was asked and what is stored now. */
function doneAs(intent: Intent, submitted: boolean): FormState["done"] {
  if (!submitted) return "draft";
  return intent === "submit" ? "submitted" : "saved";
}

/** A department's weekly summary (the Team Lead): draft, submit, or save changes. */
export async function saveWeeklySummary(
  _previous: FormState,
  formData: FormData,
): Promise<FormState> {
  await requireMe();
  const values = formValues(formData);
  const parsed = weeklySummarySchema.safeParse(values);
  if (!parsed.success) {
    return { fields: fieldErrors(parsed.error.issues), values };
  }
  const input = parsed.data;
  const supabase = await createClient();
  const content = {
    milestones: input.milestones,
    deliverables: input.deliverables,
    client_issues: input.client_issues,
    blockers: input.blockers,
    next_priorities: input.next_priorities,
    decisions_needed: input.decisions_needed,
  };
  const submit =
    input.intent === "submit" ? { submitted_at: new Date().toISOString() } : {};

  const table = supabase.from("department_summaries");
  // Only over the version the form was filled from.
  const { data, error } = await (
    values.seen
      ? table
          .update({ ...content, ...submit })
          .eq("department_id", input.department_id)
          .eq("week_start", input.week_start)
          .eq("updated_at", values.seen)
      : table.insert({
          department_id: input.department_id,
          week_start: input.week_start,
          ...content,
          ...submit,
        })
  ).select("updated_at, submitted_at");
  // Somebody else began this week's summary while the form was open.
  if (error?.code === "23505")
    return { error: staleMessage("summary", values), stale: true, values };
  if (error) return { error: updateErrorMessage(error, "summary"), values };
  const row = data[0];
  if (!row) {
    // Nothing was written: it changed, or the person may not write it (any more).
    const { data: now } = await supabase
      .from("department_summaries")
      .select("updated_at")
      .eq("department_id", input.department_id)
      .eq("week_start", input.week_start)
      .maybeSingle();
    if (now && now.updated_at !== values.seen)
      return { error: staleMessage("summary", values), stale: true, values };
    return {
      error: updateErrorMessage({ code: "42501" }, "summary"),
      values,
    };
  }

  revalidatePath("/updates/weekly");
  return {
    done: doneAs(input.intent, row.submitted_at !== null),
    stored: { version: row.updated_at },
  };
}
