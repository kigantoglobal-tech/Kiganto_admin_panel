import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel, type EnumValue } from "@/lib/enums";
import { inParts } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import {
  addDays,
  type CalendarRange,
  type ContentFormat,
  type ContentStatus,
  dayStart,
  type MonthPlan,
  monthPlans,
  type PlanAccount,
  type PlanLine,
  type PlanPost,
  type PostState,
  type SocialPlatform,
} from "./model";

/**
 * Content reads, as the signed-in person (G-04, G-05): the content policies decide every row. null means the database
 * could not answer, which is not the same as nothing there.
 */

export interface AccountRef {
  id: string;
  platform: SocialPlatform;
  handle: string;
}

export interface Post extends PostState {
  id: string;
  title: string;
  format: ContentFormat;
  status: ContentStatus;
  brand_id: string;
  /** null: a brand whose name is hidden from the reader. */
  brand: { id: string; slug: string; name: string; kind: string } | null;
  social_account_id: string | null;
  account: AccountRef | null;
  planned_publish_at: string;
  owner_id: string;
  owner: PersonRef | null;
  published_url: string | null;
}

export interface PostDetail extends Post {
  caption: string | null;
  designer_id: string | null;
  designer: PersonRef | null;
  studio_item_id: string | null;
  /** With who worked on it: they do not check the post either. */
  studio_item: {
    id: string;
    title: string;
    asset_url: string | null;
    stage: string;
    owner_id: string;
    worker_ids: string[] | null;
  } | null;
  sow_item_id: string | null;
  /** null: a line the reader does not see. */
  sow_item: { id: string; deliverable: string } | null;
  asset_url: string | null;
  content_version: number;
  worker_ids: string[] | null;
  qc_checklist: unknown;
  qc_passer: PersonRef | null;
  qc_late_reason: string | null;
  publish_correct: boolean | null;
  views: number | null;
  reach: number | null;
  engagements: number | null;
  external_post_id: string | null;
}

const ACCOUNT = "id, platform, handle";
const LIST =
  "id, title, format, status, brand_id, social_account_id, planned_publish_at, owner_id, qc_passed_at, client_approved_at, " +
  "published_at, published_url, brand:brands(id, slug, name, kind), " +
  `owner:people!content_items_owner_id_fkey(${PERSON_EMBED})`;
const DETAIL =
  `${LIST}, account:social_accounts(${ACCOUNT}), caption, designer_id, studio_item_id, asset_url, content_version, worker_ids, qc_checklist, ` +
  "qc_late_reason, publish_correct, views, reach, engagements, external_post_id, " +
  `designer:people!content_items_designer_id_fkey(${PERSON_EMBED}), qc_passer:people!content_items_qc_passed_by_fkey(${PERSON_EMBED}), ` +
  "sow_item_id, sow_item:sow_items(id, deliverable), " +
  "studio_item:studio_items(id, title, asset_url, stage, owner_id, worker_ids)";

type RawPost = Omit<Post, "owner"> & { owner: PersonEmbed | null };
type RawDetail = Omit<PostDetail, "owner" | "designer" | "qc_passer"> & {
  owner: PersonEmbed | null;
  designer: PersonEmbed | null;
  qc_passer: PersonEmbed | null;
};

export interface ContentFilters {
  brand: string | null;
  platform: SocialPlatform | null;
  account: string | null;
  owner: string | null;
  status: ContentStatus | null;
}

/** Posts of one month's grid, or of a brand's page, at most. */
export const POST_LIMIT = 500;

/** What every list of posts asks for; the caller adds the days. */
async function postQuery(filters: ContentFilters) {
  const supabase = await createClient();
  // Only a platform filter leaves out posts without an account.
  const account = filters.platform
    ? "social_accounts!inner"
    : "social_accounts";
  let query = supabase
    .from("content_items")
    .select(`${LIST}, account:${account}(${ACCOUNT})`);
  if (filters.brand) query = query.eq("brand_id", filters.brand);
  if (filters.account) query = query.eq("social_account_id", filters.account);
  if (filters.owner) query = query.eq("owner_id", filters.owner);
  if (filters.platform) query = query.eq("account.platform", filters.platform);
  // Cancelled posts show only when they are asked for.
  query = filters.status
    ? query.eq("status", filters.status)
    : query.neq("status", "cancelled");
  // In an object: a query is a promise, and await would send it.
  return { query };
}

const asPosts = (data: unknown): Post[] =>
  (data as RawPost[]).map((raw) => ({ ...raw, owner: person(raw.owner) }));

export async function loadPosts(
  filters: ContentFilters,
  range: Pick<CalendarRange, "from" | "to">,
): Promise<Post[] | null> {
  await requireMe();
  const { query } = await postQuery(filters);
  const { data, error } = await query
    .gte("planned_publish_at", dayStart(range.from))
    .lt("planned_publish_at", dayStart(addDays(range.to, 1)))
    .order("planned_publish_at")
    .order("created_at")
    .limit(POST_LIMIT);
  return error || !data ? null : asPosts(data);
}

export const LATE_LIMIT = 30;

/** Planned for a day before this one and not out, the longest wait first. */
export async function loadLatePosts(
  filters: ContentFilters,
  today: string,
): Promise<Post[] | null> {
  await requireMe();
  if (filters.status === "cancelled") return [];
  const { query } = await postQuery(filters);
  const { data, error } = await query
    .is("published_at", null)
    .lt("planned_publish_at", dayStart(today))
    .order("planned_publish_at")
    .order("created_at")
    .limit(LATE_LIMIT);
  return error || !data ? null : asPosts(data);
}

/** The most records the functions for a list answer in one call. */
const RIGHTS_AT_ONCE = 200;

/** Of these brands, the ones whose posts this person works on, as the database answers it (G-04). None when it does not. */
export async function loadWritable(
  brandIds: readonly string[],
): Promise<Set<string>> {
  await requireMe();
  const supabase = await createClient();
  const answers = await Promise.all(
    inParts([...new Set(brandIds)], RIGHTS_AT_ONCE).map(
      (part) =>
        // Not in the generated types yet (P5-FIX); the casts go when they are made again.
        supabase.rpc(
          "can_edit_brands_work" as never,
          { p_brand_ids: part, p_department_code: "social_media" } as never,
        ) as unknown as PromiseLike<{ data: string[] | null }>,
    ),
  );
  return new Set(answers.flatMap(({ data }) => data ?? []));
}

const PAGE = 1000;

/** Every brand's month: what was planned, what is out, and what is on the calendar. null: could not be read. */
export async function loadMonthPlans(
  today: string,
): Promise<MonthPlan[] | null> {
  await requireMe();
  const supabase = await createClient();
  const first = `${today.slice(0, 7)}-01`;
  const next = `${addDays(first, 31).slice(0, 7)}-01`;
  const posts = async (): Promise<PlanPost[] | null> => {
    const all: PlanPost[] = [];
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabase
        .from("content_items")
        .select(
          "brand_id, status, published_at, sow_item_id, brand:brands(slug, name)",
        )
        .neq("status", "cancelled")
        .gte("planned_publish_at", dayStart(first))
        .lt("planned_publish_at", dayStart(next))
        .order("id")
        .range(from, from + PAGE - 1);
      if (error || !data) return null;
      all.push(...(data as unknown as PlanPost[]));
      if (data.length < PAGE) return all;
    }
  };
  const [lines, accounts, month] = await Promise.all([
    // Not in the generated types yet (P5-A1); the casts go when they are made again.
    supabase.rpc(
      "department_deliverables" as never,
      { p_department: "social_media", p_month: first } as never,
    ) as unknown as PromiseLike<{ data: PlanLine[] | null; error: unknown }>,
    supabase
      .from("social_accounts")
      .select("brand_id, posts_per_month_target, brand:brands(slug, name)")
      .limit(PAGE),
    posts(),
  ]);
  if (lines.error || !lines.data || accounts.error || !accounts.data || !month)
    return null;
  return monthPlans(
    lines.data,
    accounts.data as unknown as PlanAccount[],
    month,
  );
}

export async function loadPost(
  id: string,
): Promise<PostDetail | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("content_items")
    .select(DETAIL)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const raw = data as unknown as RawDetail;
  return {
    ...raw,
    owner: person(raw.owner),
    designer: person(raw.designer),
    qc_passer: person(raw.qc_passer),
  };
}

export interface PostRights {
  /** Plans the post and moves the work. */
  write: boolean;
  /** Reviews it: never the owner or the designer. */
  review: boolean;
  /** Records the client's answer: the brand's Account Manager, their cover, the Business Head. */
  clientAnswer: boolean;
}

/** What this person may do to the post, as the database answers it (G-04); null when it does not answer. */
export async function loadPostRights(post: {
  id: string;
  brand_id: string;
}): Promise<PostRights | null> {
  await requireMe();
  const supabase = await createClient();
  const [write, review, client] = await Promise.all([
    supabase.rpc("can_edit_brand_work", {
      p_brand_id: post.brand_id,
      p_department_code: "social_media",
    }),
    supabase.rpc("can_review", {
      p_record_type: "content_item",
      p_record_id: post.id,
    }),
    supabase.rpc("can_record_content_answer", { p_id: post.id }),
  ]);
  if (write.error || review.error || client.error) return null;
  return {
    write: write.data === true,
    review: review.data === true,
    clientAnswer: client.data === true,
  };
}

/** Who can pass this post's QC (names): Team Leads who did not work on it. */
export async function loadQcReviewers(id: string): Promise<string[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("content_item_reviewers", {
    p_id: id,
  });
  return error || !data ? null : data.map((row: { name: string }) => row.name);
}

export interface PostReview {
  id: string;
  round: number | null;
  kind: string;
  decision: EnumValue<"review_decision">;
  note: string | null;
  decided_at: string | null;
  reviewer: PersonRef | null;
}

export async function loadPostReviews(
  id: string,
): Promise<PostReview[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select(
      `id, round, kind, decision, note, decided_at, reviewer:people!reviews_reviewer_id_fkey(${PERSON_EMBED})`,
    )
    .eq("record_type", "content_item")
    .eq("record_id", id)
    .order("round", { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return (
    data as unknown as (Omit<PostReview, "reviewer"> & {
      reviewer: PersonEmbed | null;
    })[]
  ).map((row) => ({ ...row, reviewer: person(row.reviewer) }));
}

// ---------------------------------------------------------------- choices

const people = (data: unknown): Option[] =>
  ((data ?? []) as PersonEmbed[]).map((p) => ({
    id: p.id,
    label: p.display_name || p.full_name,
  }));

export interface ContentOptions {
  brands: Option[];
  owners: Option[];
}

export async function loadOptions(): Promise<ContentOptions | null> {
  await requireMe();
  const supabase = await createClient();
  const [brands, owners] = await Promise.all([
    supabase.from("brands").select("id, name").order("name").limit(1000),
    supabase
      .from("people")
      .select(PERSON_EMBED)
      .in("role", [
        "digital_marketing_head",
        "operations_head",
        "team_lead",
        "employee",
      ])
      .neq("employment_status", "exited")
      .order("full_name")
      .limit(1000),
  ]);
  if (brands.error || owners.error) return null;
  return {
    brands: (brands.data ?? []).map((b) => ({ id: b.id, label: b.name })),
    owners: people(owners.data),
  };
}

export const accountLabel = (account: AccountRef) =>
  `${enumLabel("social_platform", account.platform)}, ${account.handle}`;

export interface AccountChoice extends Option {
  brandId: string;
}

/** The accounts of every brand the reader sees, for a form where the brand is chosen first. */
export async function loadAccountChoices(): Promise<AccountChoice[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("social_accounts")
    .select(`${ACCOUNT}, brand_id`)
    .order("platform")
    .order("handle")
    .limit(PAGE);
  if (error || !data) return null;
  return (data as (AccountRef & { brand_id: string })[]).map((a) => ({
    id: a.id,
    brandId: a.brand_id,
    label: accountLabel(a),
  }));
}

/** What a post of this brand can be linked to: its accounts and the Studio items the reader sees. */
export async function loadBrandChoices(
  brandId: string,
): Promise<{ accounts: Option[]; studioItems: Option[] } | null> {
  await requireMe();
  const supabase = await createClient();
  const [accounts, items] = await Promise.all([
    supabase
      .from("social_accounts")
      .select(ACCOUNT)
      .eq("brand_id", brandId)
      .order("platform")
      .limit(100),
    supabase
      .from("studio_items")
      .select("id, title")
      .eq("brand_id", brandId)
      .neq("stage", "cancelled")
      .order("due_on", { ascending: false })
      .limit(200),
  ]);
  if (accounts.error || items.error) return null;
  return {
    accounts: ((accounts.data ?? []) as AccountRef[]).map((a) => ({
      id: a.id,
      label: accountLabel(a),
    })),
    studioItems: (items.data ?? []).map((s) => ({ id: s.id, label: s.title })),
  };
}

// ---------------------------------------------------------------- checklists

export interface Template {
  id: string;
  name: string;
  items: unknown;
  active: boolean | null;
  updated_at: string;
}

/** The checklists for posts, the one in use first. */
export async function loadTemplates(): Promise<Template[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("qc_templates")
    .select("id, name, items, active, updated_at")
    .eq("applies_to", "content_item")
    .order("active", { ascending: false })
    .order("name")
    .limit(100);
  return error || !data ? null : data;
}

// ---------------------------------------------------------------- accounts

export interface Account extends AccountRef {
  brand_id: string;
  brand: { id: string; slug: string; name: string } | null;
  connection_status: string | null;
  posts_per_month_target: number | null;
  owner_id: string | null;
  owner: PersonRef | null;
  last_synced_at: string | null;
  last_error: string | null;
  external_id: string | null;
  /** The newest follower count that was read, and its day. */
  followers: { count: number; date: string } | null;
}

export async function loadAccounts(
  brandId: string | null,
): Promise<Account[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("social_accounts")
    .select(
      `${ACCOUNT}, brand_id, connection_status, posts_per_month_target, owner_id, last_synced_at, last_error, external_id, ` +
        `brand:brands(id, slug, name), owner:people!social_accounts_owner_id_fkey(${PERSON_EMBED}), ` +
        "metrics:social_metrics_daily(date, followers)",
    );
  if (brandId) query = query.eq("brand_id", brandId);
  const { data, error } = await query
    .not("metrics.followers", "is", null)
    .order("date", { referencedTable: "metrics", ascending: false })
    .limit(1, { referencedTable: "metrics" })
    .order("platform")
    .order("handle")
    .limit(500);
  if (error || !data) return null;
  return (
    data as unknown as (Omit<Account, "owner" | "followers"> & {
      owner: PersonEmbed | null;
      metrics: { date: string; followers: number }[] | null;
    })[]
  ).map(({ metrics, ...raw }) => ({
    ...raw,
    owner: person(raw.owner),
    followers: metrics?.[0]
      ? { count: metrics[0].followers, date: metrics[0].date }
      : null,
  }));
}
