"use server";

import { revalidatePath } from "next/cache";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/types/database";
import { istToday } from "./_lib/dates";
import { updateErrorMessage } from "./_lib/errors";
import {
  dailyUpdateSchema,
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

/** My daily update for a day: keep a draft, submit it, or save changes after submitting. */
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

  if (!parsed.success || Object.keys(dept.errors).length > 0) {
    return {
      fields: {
        ...(parsed.success ? {} : fieldErrors(parsed.error.issues)),
        ...dept.errors,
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
  // Asks for submission; the database keeps its own time (first submission).
  const submit =
    input.intent === "submit" ? { submitted_at: new Date().toISOString() } : {};

  const { data: existing, error: readError } = await supabase
    .from("daily_updates")
    .select("id, submitted_at")
    .eq("person_id", me.person.id)
    .eq("work_date", input.work_date)
    .maybeSingle();
  if (readError) return { error: updateErrorMessage(readError), values };

  const { error } = existing
    ? await supabase
        .from("daily_updates")
        .update({ ...content, ...(existing.submitted_at ? {} : submit) })
        .eq("id", existing.id)
    : await supabase.from("daily_updates").insert({
        person_id: me.person.id,
        work_date: input.work_date,
        ...content,
        ...submit,
      });
  if (error) return { error: updateErrorMessage(error), values };

  revalidatePath("/updates");
  return {
    done: existing?.submitted_at
      ? "saved"
      : input.intent === "submit"
        ? "submitted"
        : "draft",
  };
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

  const { data: existing, error: readError } = await supabase
    .from("department_summaries")
    .select("id, submitted_at")
    .eq("department_id", input.department_id)
    .eq("week_start", input.week_start)
    .maybeSingle();
  if (readError)
    return { error: updateErrorMessage(readError, "summary"), values };

  const { error } = existing
    ? await supabase
        .from("department_summaries")
        .update({ ...content, ...(existing.submitted_at ? {} : submit) })
        .eq("id", existing.id)
    : await supabase.from("department_summaries").insert({
        department_id: input.department_id,
        week_start: input.week_start,
        ...content,
        ...submit,
      });
  if (error) return { error: updateErrorMessage(error, "summary"), values };

  revalidatePath("/updates/weekly");
  return {
    done: existing?.submitted_at
      ? "saved"
      : input.intent === "submit"
        ? "submitted"
        : "draft",
  };
}
