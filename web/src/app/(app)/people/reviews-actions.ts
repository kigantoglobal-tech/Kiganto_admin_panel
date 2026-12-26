"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { PeopleFormState } from "./actions";
import { namesFor } from "./_lib/data";
import {
  REVIEW_STALE,
  type ReviewText,
  SKIPPED,
  wholeGoals,
} from "./_lib/reviews";
import {
  acknowledgeReviewSchema,
  correctReviewSchema,
  isStaleReview,
  manageReviewSchema,
  reviewErrorMessage,
  saveReviewSchema,
  shareReviewSchema,
  startReviewsSchema,
} from "./_lib/reviews-schema";
import { reviewRpc } from "./_lib/reviews-data";

/**
 * Performance review writes (docs/02 F19 step 5), as the signed-in person. The
 * database decides who starts, writes, shares, acknowledges and corrects one,
 * refuses a save on an older text, and freezes a shared review
 * (20261226051000_33_performance_reviews.sql).
 */

function refresh() {
  revalidatePath("/people");
  revalidatePath("/people/[id]", "page");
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
  values: Record<string, string>,
): { data: z.output<S> } | { state: PeopleFormState } {
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  return {
    state: { fields, values, ...(fields.id ? { error: fields.id } : {}) },
  };
}

// ----------------------------------------------------------------------- HR

export interface StartState extends PeopleFormState {
  skipped?: { name: string; why: string }[];
}

export async function startReviews(
  _previous: StartState,
  formData: FormData,
): Promise<StartState> {
  await requireMe();
  const values = typed(formData);
  const form = read(startReviewsSchema, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await reviewRpc<{
    started: number;
    skipped: { id: string; why: string }[];
  }>(supabase, "start_performance_reviews", {
    p_cycle: form.data.cycle,
    p_due_on: form.data.due_on,
    p_person_id: form.data.who === "everyone" ? null : form.data.who,
  });
  if (error || !data) return { error: reviewErrorMessage(error), values };
  refresh();
  const names = await namesFor(
    supabase,
    data.skipped.map((s) => s.id),
  );
  return {
    saved: true,
    message:
      data.started === 0
        ? "No review was started."
        : `Started ${data.started === 1 ? "1 review" : `${data.started} reviews`}. Each reviewer sees theirs under To write.`,
    skipped: data.skipped.map((s) => ({
      name: names?.(s.id).name ?? "Name not available",
      why: SKIPPED[s.why] ?? s.why,
    })),
  };
}

/** Another reviewer or due day for a draft: only while both are what the form was filled from. */
export async function manageReview(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(manageReviewSchema, values);
  if ("state" in form) return form.state;
  const { id, reviewer_id, due_on } = form.data;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("performance_reviews")
    .update({ reviewer_id, due_on })
    .eq("id", id)
    .eq("status", "draft")
    .eq("reviewer_id", values.was_reviewer ?? "")
    .eq("due_on", values.was_due ?? "")
    .select("id");
  if (error) return { error: reviewErrorMessage(error), values };
  if (!data?.length) return { error: REVIEW_STALE, values, stale: true };
  refresh();
  return { saved: true, message: "Saved.", stored: { reviewer_id, due_on } };
}

export async function cancelReview(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const id = String(formData.get("id") ?? "");
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("performance_reviews")
    // TODO: without the cast once database.ts is regenerated (perf_review_status).
    .update({ status: "cancelled" as never })
    .eq("id", id)
    .eq("status", "draft")
    .select("id");
  if (error) return { error: reviewErrorMessage(error) };
  refresh();
  if (!data?.length)
    return { error: "This review is not a draft any more, so it stays." };
  return { saved: true, message: "Cancelled." };
}

// ------------------------------------------------------------------ writing

export type SaveResult =
  { ok: true; seen: string } | { ok: false; message: string; stale?: boolean };

/**
 * The text of a draft, every few seconds while somebody writes. It does not
 * read the page again, or the page would move under their hands; the last save
 * before leaving does, so that coming back shows what was saved.
 */
export async function saveReview(input: {
  id: string;
  seen: string;
  text: ReviewText;
  leaving?: boolean;
}): Promise<SaveResult> {
  await requireMe();
  const parsed = saveReviewSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.message ?? "Check the review and try again.",
    };
  const { id, seen, text, leaving } = parsed.data;
  const supabase = await createClient();
  const { data, error } = await reviewRpc<string>(
    supabase,
    "save_performance_review",
    {
      p_id: id,
      p_seen: seen,
      p_score: text.score,
      p_strengths: text.strengths,
      p_improvements: text.improvements,
      p_goals: wholeGoals(text.goals),
      p_reason: text.reason,
    },
  );
  if (error || !data)
    return {
      ok: false,
      message: reviewErrorMessage(error),
      stale: isStaleReview(error),
    };
  if (leaving) refresh();
  return { ok: true, seen: data };
}

/** Freezes the KPI numbers and shows the review to the person. */
export async function shareReview(input: {
  id: string;
  seen: string;
}): Promise<SaveResult> {
  await requireMe();
  const parsed = shareReviewSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Open the page again." };
  const supabase = await createClient();
  const { error } = await reviewRpc(supabase, "share_performance_review", {
    p_id: parsed.data.id,
    p_seen: parsed.data.seen,
  });
  if (error)
    return {
      ok: false,
      message: reviewErrorMessage(error),
      stale: isStaleReview(error),
    };
  refresh();
  return { ok: true, seen: parsed.data.seen };
}

// -------------------------------------------------------------- after sharing

export async function acknowledgeReview(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(acknowledgeReviewSchema, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { error } = await reviewRpc(
    supabase,
    "acknowledge_performance_review",
    { p_id: form.data.id, p_comment: form.data.comment },
  );
  if (error) return { error: reviewErrorMessage(error), values };
  refresh();
  return { saved: true, message: "Acknowledged." };
}

/** Opens a new version with the same text, and goes to it. */
export async function correctReview(
  _previous: PeopleFormState,
  formData: FormData,
): Promise<PeopleFormState> {
  await requireMe();
  const values = typed(formData);
  const form = read(correctReviewSchema, values);
  if ("state" in form) return form.state;
  const supabase = await createClient();
  const { data, error } = await reviewRpc<string>(
    supabase,
    "correct_performance_review",
    { p_id: form.data.id, p_reason: form.data.reason },
  );
  if (error || !data) return { error: reviewErrorMessage(error), values };
  const { data: row } = await supabase
    .from("performance_reviews")
    .select("person_id")
    .eq("id", data)
    .maybeSingle();
  refresh();
  if (!row) return { saved: true, message: "The correction is open." };
  redirect(`/people/${row.person_id}?tab=reviews&review=${data}`);
}
