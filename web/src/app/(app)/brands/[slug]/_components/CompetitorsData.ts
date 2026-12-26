import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { istToday, mondayOf } from "../../../updates/_lib/dates";
import { nameOf, type Person } from "../../_lib/history";
import {
  hasCounts,
  isClosed,
  type RecommendationSource,
  type RecommendationStatus,
  type Snapshot,
} from "./CompetitorsModel";

/** Reads of the Competitors tab (P3-T10), as the signed-in person (G-04, G-05). */

export interface CompetitorRecord {
  id: string;
  name: string;
  website: string | null;
  meta_page_id: string | null;
  google_advertiser_id: string | null;
  notes: string | null;
  archived_at: string | null;
  updated_at: string;
}

export interface CompetitorRow {
  competitor: CompetitorRecord;
  /** Null while nobody has filled in this week. */
  week: Snapshot | null;
  /** Earlier weeks, newest first; also those nobody counted. */
  earlier: Snapshot[];
}

export interface RecommendationRow {
  id: string;
  text: string;
  source: RecommendationSource | null;
  status: RecommendationStatus;
  created_at: string;
  updated_at: string;
  by: string | null;
}

export interface CompetitorsLoad {
  /** The Monday of this week in India. */
  monday: string;
  active: CompetitorRow[];
  archived: CompetitorRow[];
  /** Null: could not be loaded, which is not the same as none (G-10). */
  recommendations: {
    open: RecommendationRow[];
    closed: RecommendationRow[];
  } | null;
  /** Some are not shown. */
  cut: boolean;
  /** Offer the forms; the policies and functions decide the write. */
  mayEdit: boolean;
  mayCount: boolean;
}

export const ROW_LIMIT = 200;
/** This week and the 12 before it. */
export const WEEKS = 13;
const PERSON = "(full_name, display_name)";

export async function loadCompetitors(
  brandId: string,
): Promise<CompetitorsLoad | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [edit, competitors, recommendations] = await Promise.all([
    supabase.rpc("can_edit_insight", { p_brand_id: brandId }),
    supabase
      .from("competitors")
      .select(
        "id, name, website, meta_page_id, google_advertiser_id, notes, archived_at, updated_at, " +
          "snapshots:competitor_snapshots(captured_on, active_ads_meta, active_ads_google, main_formats, channels, " +
          `posts_per_week, differentiators, updated_at, counter:people!competitor_snapshots_updated_by_fkey${PERSON})`,
      )
      .eq("brand_id", brandId)
      .order("name")
      .limit(ROW_LIMIT + 1)
      .order("captured_on", { referencedTable: "snapshots", ascending: false })
      .limit(WEEKS, { referencedTable: "snapshots" }),
    supabase
      .from("recommendations")
      .select(
        `id, text, source, status, created_at, updated_at, creator:people!recommendations_created_by_fkey${PERSON}`,
      )
      .eq("brand_id", brandId)
      .order("created_at", { ascending: false })
      .limit(ROW_LIMIT + 1),
  ]);
  if (competitors.error) return null;

  const monday = mondayOf(istToday());
  const found = (competitors.data ?? []) as unknown as (CompetitorRecord & {
    snapshots: (Omit<Snapshot, "by"> & { counter: Person | null })[];
  })[];
  const rows = found
    .slice(0, ROW_LIMIT)
    .map(({ snapshots, ...competitor }): CompetitorRow => {
      const weeks = snapshots.map(({ counter, ...s }) => ({
        ...s,
        by: nameOf(counter),
      }));
      const week = weeks.find((s) => s.captured_on === monday);
      return {
        competitor,
        week: week && hasCounts(week) ? week : null,
        earlier: weeks
          .filter((s) => s.captured_on < monday)
          .slice(0, WEEKS - 1),
      };
    });
  const said = (
    (recommendations.data ?? []) as unknown as (Omit<
      RecommendationRow,
      "by"
    > & { creator: Person | null })[]
  )
    .slice(0, ROW_LIMIT)
    .map(({ creator, ...r }) => ({ ...r, by: nameOf(creator) }));
  const mayEdit = !edit.error && edit.data === true;
  return {
    monday,
    active: rows.filter((r) => !r.competitor.archived_at),
    archived: rows.filter((r) => r.competitor.archived_at),
    recommendations: recommendations.error
      ? null
      : {
          open: said.filter((r) => !isClosed(r.status)),
          closed: said.filter((r) => isClosed(r.status)),
        },
    cut:
      found.length > ROW_LIMIT ||
      (recommendations.data ?? []).length > ROW_LIMIT,
    mayEdit,
    // can_edit_competitor: also an employee who can open the brand.
    mayCount: mayEdit || me.role === "employee",
  };
}
