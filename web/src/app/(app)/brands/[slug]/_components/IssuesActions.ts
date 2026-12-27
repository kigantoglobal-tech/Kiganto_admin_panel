"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { ENUM_VALUES } from "@/lib/enums";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import { istInputToIso, issueErrorMessage } from "./IssuesModel";

/**
 * Client issue writes (P2-T07, docs/02 F14) as the signed-in person: RLS
 * (client_issues_insert, client_issues_update) and work_client_issues_flow
 * decide; the due time is worked out there and never sent.
 */

export interface IssueFormState {
  error?: string;
  fields?: Record<string, string>;
  values?: Record<string, string>;
  saved?: boolean;
  /** After an edit: the version it made, which the open form goes on from. */
  updated_at?: string;
}

const optionalId = z
  .string()
  .trim()
  .transform((value) => (value === "" ? null : value))
  .refine((value) => value === null || isUuid(value), "Choose from the list.");
const summary = z
  .string()
  .trim()
  .min(1, "Say what the client asked or complained about.")
  .max(2000, "At most 2,000 characters.");
const severity = z.enum(ENUM_VALUES.severity, "Choose a severity.");
const id = z.string().refine(isUuid);
const istTime = (message: string) =>
  z.string().transform((value, context) => {
    const iso = istInputToIso(value);
    if (iso === null) {
      context.addIssue({ code: "custom", message });
      return z.NEVER;
    }
    return iso;
  });

const logSchema = z.object({
  brand_id: id,
  summary,
  severity,
  raised_on: istTime("Pick the day and time the client raised it."),
  channel: z
    .string()
    .transform((value) => (value === "" ? null : value))
    .pipe(z.enum(ENUM_VALUES.contact_channel).nullable()),
  owner_id: optionalId,
  department_id: optionalId,
});

const editSchema = z.object({
  id,
  summary,
  severity: severity.optional(),
  owner_id: optionalId,
  department_id: optionalId,
  updated_at: z.string().min(1),
});

const moveSchema = z.object({
  id,
  from: z.enum(ENUM_VALUES.issue_status),
  to: z.enum(ENUM_VALUES.issue_status),
  responded_at: istTime("Pick the day and time of the answer.").optional(),
});

function valuesOf(formData: FormData): Record<string, string> {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries()) {
    if (typeof value === "string") values[name] = value;
  }
  return values;
}

function invalid(
  error: z.ZodError,
  values: Record<string, string>,
): IssueFormState {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  }
  return { fields, values, error: "Check the marked fields." };
}

const NOT_CHANGED =
  "Nothing was saved: the issue changed in the meantime, or you cannot change it. Reload the page.";

export async function logIssue(
  _previous: IssueFormState,
  formData: FormData,
): Promise<IssueFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = logSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const supabase = await createClient();
  const { error } = await supabase
    .from("client_issues")
    .insert({ ...parsed.data, ...onceId(values) });
  if (error) return { error: issueErrorMessage(error), values };
  revalidatePath("/brands/[slug]", "page");
  return { saved: true };
}

/**
 * What it is, how severe, who answers and which department. The form sends
 * every field, so it is saved only on the version the person saw: otherwise
 * an old page would put back what someone else changed.
 */
export async function editIssue(
  _previous: IssueFormState,
  formData: FormData,
): Promise<IssueFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = editSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: issueId, updated_at, ...patch } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("client_issues")
    .update(patch)
    .eq("id", issueId)
    .eq("updated_at", updated_at)
    .select("id, updated_at");
  if (error) return { error: issueErrorMessage(error), values };
  if (!data?.length) return { error: NOT_CHANGED, values };
  revalidatePath("/brands/[slug]", "page");
  return { saved: true, updated_at: data[0].updated_at };
}

/** Answered, resolved, reopened or cancelled. Only from the status the person saw. */
export async function moveIssue(
  _previous: IssueFormState,
  formData: FormData,
): Promise<IssueFormState> {
  await requireMe();
  const values = valuesOf(formData);
  const parsed = moveSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error, values);
  const { id: issueId, from, to, responded_at } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("client_issues")
    .update({ status: to, ...(responded_at ? { responded_at } : {}) })
    .eq("id", issueId)
    .eq("status", from)
    .select("id");
  if (error) return { error: issueErrorMessage(error), values };
  if (!data?.length) return { error: NOT_CHANGED, values };
  revalidatePath("/brands/[slug]", "page");
  return { saved: true };
}
