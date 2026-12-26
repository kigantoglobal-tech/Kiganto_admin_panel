import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { filesStudioItems, type StudioStage, type StudioType } from "./model";

/**
 * Studio reads, as the signed-in person (G-04, G-05): the studio policies
 * decide every row. null means the database could not answer.
 */

export interface StudioItem {
  id: string;
  title: string;
  type: StudioType;
  stage: StudioStage;
  brand_id: string;
  brand: { id: string; slug: string; name: string } | null;
  category_id: string | null;
  category: { id: string; name: string } | null;
  owner_id: string;
  owner: PersonRef | null;
  sow_item_id: string | null;
  sow_item: { id: string; deliverable: string } | null;
  brief_ready: boolean | null;
  brief_ready_at: string | null;
  shot_list_url: string | null;
  shoot_date: string | null;
  location: string | null;
  due_on: string;
  delivered_on: string | null;
  asset_url: string | null;
  handover_ok: boolean | null;
  rework: boolean | null;
  rework_reason: string | null;
  updated_by_name: string | null;
  updated_at: string;
  /** Everyone who owned it since production started or put in final files. */
  worker_ids: string[] | null;
  /** The approvals of the files as they are now (the database clears them). */
  approved_by_id: string | null;
  client_approved_at: string | null;
}

const COLUMNS =
  "id, title, type, stage, brand_id, category_id, owner_id, sow_item_id, brief_ready, brief_ready_at, " +
  "shot_list_url, shoot_date, location, due_on, delivered_on, asset_url, handover_ok, rework, rework_reason, " +
  "updated_by_name, updated_at, worker_ids, approved_by_id, client_approved_at, brand:brands(id, slug, name), category:studio_categories(id, name), " +
  "sow_item:sow_items(id, deliverable), " +
  `owner:people!studio_items_owner_id_fkey(${PERSON_EMBED})`;

type Raw = Omit<StudioItem, "owner"> & { owner: PersonEmbed | null };

function toItem(raw: Raw): StudioItem {
  return { ...raw, owner: person(raw.owner) };
}

export interface StudioFilters {
  brand: string | null;
  category: string | null;
  type: StudioType | null;
  owner: string | null;
  stage: StudioStage | null;
  late: boolean;
}

export const BOARD_LIMIT = 300;
/** Delivered items stay on the board this many days, unless the stage filter asks for all. */
export const DELIVERED_DAYS = 30;

export async function loadBoard(
  filters: StudioFilters,
  today: string,
): Promise<StudioItem[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase.from("studio_items").select(COLUMNS);
  if (filters.stage) {
    query = query.eq("stage", filters.stage);
  } else {
    const since = new Date(`${today}T00:00:00Z`);
    since.setUTCDate(since.getUTCDate() - DELIVERED_DAYS);
    query = query.or(
      `stage.not.in.(delivered,cancelled),and(stage.eq.delivered,delivered_on.gte.${since.toISOString().slice(0, 10)})`,
    );
  }
  if (filters.brand) query = query.eq("brand_id", filters.brand);
  if (filters.category) query = query.eq("category_id", filters.category);
  if (filters.type) query = query.eq("type", filters.type);
  if (filters.owner) query = query.eq("owner_id", filters.owner);
  if (filters.late)
    query = query
      .lt("due_on", today)
      .not("stage", "in", "(delivered,cancelled)");
  const { data, error } = await query
    // Open work first (it has no delivery day), so the limit cuts old deliveries.
    .order("delivered_on", { ascending: false, nullsFirst: true })
    .order("due_on", { ascending: true })
    .order("created_at", { ascending: true })
    .limit(BOARD_LIMIT);
  if (error || !data) return null;
  return (data as unknown as Raw[]).map(toItem);
}

export async function loadItem(
  id: string,
): Promise<StudioItem | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_items")
    .select(COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data ? toItem(data as unknown as Raw) : null;
}

export interface ItemRights {
  /** Moves the work and fills the brief and files. */
  write: boolean;
  /** Records a review decision. */
  review: boolean;
  /** Records the client's answer: the brand's Account Manager, their cover, the Business Head. */
  clientAnswer: boolean;
}

/** What this person may do to the item, as the database answers it (G-04); null when it does not answer. */
export async function loadRights(item: {
  id: string;
  brand_id: string;
}): Promise<ItemRights | null> {
  await requireMe();
  const supabase = await createClient();
  const [write, review, client] = await Promise.all([
    supabase.rpc("can_edit_brand_work", {
      p_brand_id: item.brand_id,
      p_department_code: "studio",
    }),
    supabase.rpc("can_review", {
      p_record_type: "studio_item",
      p_record_id: item.id,
    }),
    // Newer than the generated types (20261225180000).
    supabase.rpc(
      "can_record_client_answer" as "my_role",
      { p_studio_item_id: item.id } as never,
    ),
  ]);
  if (write.error || review.error || client.error) return null;
  return {
    write: write.data === true,
    review: review.data === true,
    clientAnswer: (client.data as unknown) === true,
  };
}

/** Who can give the item its internal review: anyone who may, but did not work on it. */
export async function loadReviewers(id: string): Promise<string[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(
    // Newer than the generated types (20261225180000).
    "studio_item_reviewers" as "my_role",
    { p_studio_item_id: id } as never,
  );
  const rows = data as unknown;
  if (error || !Array.isArray(rows)) return null;
  return (rows as { name: string }[]).map((row) => row.name);
}

/**
 * Who sees New item: the roles of docs/04 §3, and the Business Head and the
 * Founder as soon as the database lets them write Studio work (P2-T11).
 */
export async function canFile(): Promise<boolean> {
  const me = await requireMe();
  if (filesStudioItems(me.role)) return true;
  if (me.role !== "business_head" && me.role !== "founder") return false;
  const supabase = await createClient();
  const brand = await supabase
    .from("brands")
    .select("id")
    .limit(1)
    .maybeSingle();
  if (!brand.data) return false;
  const { data } = await supabase.rpc("can_edit_brand_work", {
    p_brand_id: brand.data.id,
    p_department_code: "studio",
  });
  return data === true;
}

export interface StudioReview {
  id: string;
  round: number | null;
  decision: EnumValue<"review_decision"> | null;
  score: number | null;
  note: string | null;
  decided_at: string | null;
  reviewer: PersonRef | null;
  /** The client's answer, not the internal review (stored with the review). */
  client: boolean;
}

export async function loadReviews(id: string): Promise<StudioReview[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reviews")
    .select(
      `id, round, decision, score, note, decided_at, kind, reviewer:people!reviews_reviewer_id_fkey(${PERSON_EMBED})`,
    )
    .eq("record_type", "studio_item")
    .eq("record_id", id)
    .order("round", { ascending: false })
    .limit(100);
  if (error || !data) return null;
  return (
    data as unknown as (Omit<StudioReview, "reviewer" | "client"> & {
      reviewer: PersonEmbed | null;
      kind: string;
    })[]
  ).map((row) => ({
    ...row,
    reviewer: person(row.reviewer),
    client: row.kind === "client",
  }));
}

export interface ItemHandoff {
  id: string;
  status: EnumValue<"handoff_status">;
  due_on: string;
  to_department_id: string;
  to_department: { name: string } | null;
}

/** The handoffs that carry this item, as far as the reader sees them. */
export async function loadItemHandoffs(
  id: string,
): Promise<ItemHandoff[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("handoffs")
    .select(
      "id, status, due_on, to_department_id, to_department:departments!handoffs_to_department_id_fkey(name)",
    )
    // A column newer than the generated types (20261225180000).
    .eq("studio_item_id" as "id", id)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error || !data) return null;
  return data as unknown as ItemHandoff[];
}

export interface StudioCategory {
  id: string;
  code: string;
  name: string;
  active: boolean;
}

export async function loadCategories(): Promise<StudioCategory[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("studio_categories")
    .select("*")
    .order("name")
    .limit(500);
  if (error || !data) return null;
  return data as unknown as StudioCategory[];
}

/** The Studio Team Lead edits the category list (studio_categories policies). */
export async function editsCategories(): Promise<boolean> {
  const me = await requireMe();
  if (me.role !== "team_lead") return false;
  const supabase = await createClient();
  const [mine, studio] = await Promise.all([
    supabase.rpc("my_department_ids"),
    supabase
      .from("departments")
      .select("id")
      .eq("code", "studio")
      .maybeSingle(),
  ]);
  const ids = mine.data as unknown;
  return (
    Array.isArray(ids) && studio.data !== null && ids.includes(studio.data.id)
  );
}

export interface StudioOptions {
  brands: Option[];
  categories: StudioCategory[];
  /** People who may own an item: the delivery roles, still working here. */
  owners: Option[];
  departments: (Option & { code: string })[];
}

export async function loadOptions(): Promise<StudioOptions | null> {
  await requireMe();
  const supabase = await createClient();
  const [brands, categories, owners, departments] = await Promise.all([
    supabase.from("brands").select("id, name").order("name").limit(1000),
    loadCategories(),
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
    supabase.from("departments").select("id, code, name").order("name"),
  ]);
  if (brands.error || !categories || owners.error || departments.error)
    return null;
  return {
    brands: (brands.data ?? []).map((b) => ({ id: b.id, label: b.name })),
    categories,
    owners: ((owners.data ?? []) as unknown as PersonEmbed[]).map((p) => ({
      id: p.id,
      label: p.display_name || p.full_name,
    })),
    departments: (departments.data ?? []).map((d) => ({
      id: d.id,
      label: d.name,
      code: d.code,
    })),
  };
}

/** The brand's SOW lines the reader can see (RLS), for "SOW line it delivers". */
export async function loadSowLines(brandId: string): Promise<Option[]> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("sow_items")
    .select("id, deliverable, sow:sows!inner(brand_id)")
    .eq("sow.brand_id", brandId)
    .order("deliverable")
    .limit(200);
  return (data ?? []).map((row) => ({ id: row.id, label: row.deliverable }));
}
