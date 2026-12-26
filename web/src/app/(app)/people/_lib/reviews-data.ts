import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { namesFor } from "./data";
import type { Place } from "./model";
import type {
  Goal,
  ReviewDetail,
  ReviewFacts,
  ReviewKpis,
  ReviewRow,
} from "./reviews";

/**
 * Performance reviews, read as the signed-in person: RLS decides which ones
 * they see (docs/04 §6; never a draft about themself), performance_review_kpis
 * which numbers. Null means the read failed, never "no reviews".
 */

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The functions of 20261226153000_33_performance_reviews.sql. The generated
 * types know neither their json answers nor which arguments may be null, so
 * the caller names the answer.
 */
export async function reviewRpc<T>(
  supabase: Client,
  name:
    | "performance_review_facts"
    | "performance_review_kpis"
    | "performance_reviewers"
    | "can_start_performance_reviews"
    | "start_performance_reviews"
    | "save_performance_review"
    | "share_performance_review"
    | "acknowledge_performance_review"
    | "correct_performance_review",
  args: Record<string, unknown> = {},
): Promise<{
  data: T | null;
  error: { code?: string; message?: string } | null;
}> {
  await requireMe();
  const { data, error } = await supabase.rpc(name as never, args as never);
  return { data: data as T | null, error };
}

export const REVIEW_LIMIT = 300;

// Never kpi_snapshot: it cannot be read from the table. The lists read no text.
const LIST: string =
  "id, person_id, reviewer_id, cycle, version, replaces_id, due_on, status, completed_at, acknowledged_at";
const FULL: string = `${LIST}, correction_reason, score, strengths, improvements, goals, person_comment`;

interface Stored {
  id: string;
  person_id: string;
  reviewer_id: string;
  cycle: string;
  version: number;
  replaces_id: string | null;
  due_on: string;
  status: ReviewRow["status"];
  completed_at: string | null;
  acknowledged_at: string | null;
}
interface StoredText {
  correction_reason: string | null;
  score: number | null;
  strengths: string | null;
  improvements: string | null;
  goals: Goal[] | null;
  person_comment: string | null;
}

async function withNames<T extends Stored>(
  supabase: Client,
  rows: T[],
): Promise<(Omit<T, "person_id" | "reviewer_id"> & ReviewRow)[] | null> {
  if (rows.length === 0) return [];
  const [names, facts] = await Promise.all([
    namesFor(
      supabase,
      rows.flatMap((r) => [r.person_id, r.reviewer_id]),
    ),
    reviewRpc<ReviewFacts[]>(supabase, "performance_review_facts", {
      p_ids: rows.map((r) => r.id),
    }),
  ]);
  if (!names || facts.error) return null;
  const known = new Map((facts.data ?? []).map((f) => [f.id, f]));
  return rows.map(({ person_id, reviewer_id, ...row }) => ({
    ...row,
    person: names(person_id),
    reviewer: names(reviewer_id),
    facts: known.get(row.id) ?? null,
  }));
}

export interface ReviewList {
  rows: ReviewRow[];
  cut: boolean;
}

/**
 * The reader's own reviews, everybody else's that they may read, or one
 * person's, newest due day first; or the open drafts of other people, longest
 * waiting first, so that a long history never pushes an overdue one out.
 */
export async function loadReviews(
  who: "mine" | "others" | "drafts" | { person: string },
): Promise<ReviewList | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const base = supabase.from("performance_reviews").select(LIST as "*");
  const query =
    who === "mine"
      ? base.eq("person_id", me.person.id)
      : who === "others"
        ? base.neq("person_id", me.person.id)
        : who === "drafts"
          ? base.neq("person_id", me.person.id).eq("status", "draft")
          : base.eq("person_id", who.person);
  const { data, error } = await query
    .order("due_on", { ascending: who === "drafts" })
    .order("id")
    .limit(REVIEW_LIMIT);
  if (error || !data) return null;
  const rows = await withNames(supabase, data as unknown as Stored[]);
  return rows && { rows, cut: data.length >= REVIEW_LIMIT };
}

export interface OpenReview {
  review: ReviewDetail;
  kpis: ReviewKpis | null | "error";
  /** Every version and period of the person that the reader may read. */
  all: ReviewRow[];
  /** The goals of the period before, from its newest shared version. */
  earlier: { cycle: string; goals: Goal[] } | null;
}

const goalsOf = (value: unknown): Goal[] =>
  Array.isArray(value) ? (value as Goal[]) : [];

/** One review of one person; "none" when there is no such review or it is not open to the reader. */
export async function loadReview(
  personId: string,
  id: string,
): Promise<OpenReview | "none" | null> {
  await requireMe();
  const supabase = await createClient();
  const [stored, kpis] = await Promise.all([
    supabase
      .from("performance_reviews")
      .select(FULL as "*")
      .eq("person_id", personId)
      .order("cycle", { ascending: false })
      .order("version", { ascending: false })
      .limit(REVIEW_LIMIT),
    reviewRpc<ReviewKpis>(supabase, "performance_review_kpis", { p_id: id }),
  ]);
  if (stored.error || !stored.data) return null;
  const all = await withNames(
    supabase,
    stored.data as unknown as (Stored & StoredText)[],
  );
  if (!all) return null;
  const found = all.find((r) => r.id === id);
  if (!found) return "none";
  const before = all.find(
    (r) =>
      r.cycle < found.cycle &&
      (r.status === "submitted" || r.status === "acknowledged"),
  );
  return {
    review: { ...found, goals: goalsOf(found.goals) },
    kpis: kpis.error ? "error" : kpis.data,
    all,
    earlier: before
      ? { cycle: before.cycle, goals: goalsOf(before.goals) }
      : null,
  };
}

/** Who may be named the reviewer, for HR's form. */
export async function loadReviewers(personId: string): Promise<Place[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await reviewRpc<Place[]>(
    supabase,
    "performance_reviewers",
    { p_person_id: personId },
  );
  return error ? null : (data ?? []);
}

/** HR, and whoever the database lets run the reviews (private.runs_reviews). Unknown counts as no. */
export async function mayStartReviews(): Promise<boolean> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await reviewRpc<boolean>(
    supabase,
    "can_start_performance_reviews",
  );
  return data === true;
}
