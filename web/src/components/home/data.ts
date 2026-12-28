import { subjectsOfIds } from "@/components/alerts/subjects";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { inParts } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import type { BoardStatusRow } from "./model";
import { ROLE_FIGURES, type Figure, type TileId } from "./tiles";

/**
 * Reads for the role home pages (P1-T19), as the signed-in person (G-04,
 * G-05): RLS decides every row, so a count is always "what you may see".
 * `null` means the database could not answer: the section says so, never 0
 * (G-10).
 *
 * Every loader calls requireMe() first (P1-T08); home.test.tsx checks.
 */

/** Rows a home list shows; the count beside it is the whole number. */
export const LIST_ROWS = 5;

/** role_profiles.home_page for a role (everyone reads role_profiles). undefined: no row. */
export async function loadHomePage(
  role: EnumValue<"app_role">,
): Promise<{ ok: true; value: string | undefined } | { ok: false }> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("role_profiles")
    .select("home_page")
    .eq("role", role)
    .maybeSingle();
  if (error) return { ok: false };
  return { ok: true, value: data?.home_page ?? undefined };
}

// ---------------------------------------------------------------- updates

export interface MyUpdateToday {
  /** Is a daily update asked of me (people.daily_update_required; Q-12 exemptions)? */
  required: boolean;
  /** Today's cell of public.daily_update_board, or null when the board has none for me (not due). */
  status: string | null;
  /** Today's update, if one exists (draft or submitted), for its remark badge. */
  update: {
    id: string;
    submitted_at: string | null;
    is_late: boolean | null;
  } | null;
}

export async function loadMyUpdateToday(
  today: string,
): Promise<MyUpdateToday | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const person = await supabase
    .from("people")
    .select("daily_update_required")
    .eq("id", me.person.id)
    .maybeSingle();
  if (person.error) return null;
  // Of whom no update is asked, nothing else has to be known.
  if (person.data?.daily_update_required === false)
    return { required: false, status: null, update: null };
  const [board, update] = await Promise.all([
    supabase
      .rpc("daily_update_board", { p_from: today, p_to: today })
      .eq("person_id", me.person.id),
    supabase
      .from("daily_updates_public")
      .select("id, submitted_at, is_late")
      .eq("person_id", me.person.id)
      .eq("work_date", today)
      .maybeSingle(),
  ]);
  if (board.error || update.error) return null;
  const mine = ((board.data ?? []) as BoardStatusRow[]).find(
    (row) => row.person_id === me.person.id && row.day === today,
  );
  return {
    required: true,
    status: mine?.status ?? null,
    update: update.data?.id
      ? {
          id: update.data.id,
          submitted_at: update.data.submitted_at ?? null,
          is_late: update.data.is_late ?? null,
        }
      : null,
  };
}

// ---------------------------------------------------------------- numbers and their records (P4-T10)

export interface TileNumbers {
  n: number;
  /** Paise or percent; null when no record has one. */
  amount: number | null;
  /** Records without their amount or reading: said, never a 0 (G-10). */
  missing: number;
  /** When the one that waits longest began, or is due. */
  oldest: string | null;
}
export type TileAnswer = TileNumbers & { keys: Record<string, TileNumbers> };

export interface HomeRecord {
  type: string;
  id: string;
  key: string | null;
  at: string | null;
  amount: number | null;
  missing: boolean;
  who: string | null;
  label: string | null;
  path: string | null;
}

export interface HomePlace {
  id: string;
  code: string;
  name: string;
  tagline?: string | null;
}

export interface SectionAnswer {
  /** A tile that is not the person's, or waits for its module, is not here. */
  tiles: Partial<Record<TileId, TileAnswer>>;
  rows: HomeRecord[];
  units: HomePlace[] | null;
  departments: HomePlace[] | null;
}

export interface RecordsAnswer {
  total: number;
  amount: number | null;
  missing: number;
  from: number;
  rows: HomeRecord[];
}
export const RECORDS_PER_PAGE = 25;

/** One section: its numbers, and the first rows of one of its lists. null: it could not be read. */
export async function loadSection(
  tiles: readonly TileId[],
  list?: { tile: TileId; key?: string; rows?: number },
): Promise<SectionAnswer | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("home_section", {
    p_tiles: [...tiles],
    p_list: list?.tile,
    p_key: list?.key,
    p_rows: list?.rows ?? LIST_ROWS,
  });
  return error ? null : (data as unknown as SectionAnswer | null);
}

/** The most numbers public.home_section answers in one call. */
export const TILES_AT_ONCE = 20;

export type ReadTiles = (
  tiles: readonly TileId[],
) => Promise<SectionAnswer | null>;

/**
 * The numbers of many sections, read together and handed out section by
 * section: null for one with a number that could not be read.
 */
export function readTogether(tiles: readonly TileId[]): ReadTiles {
  const parts = inParts([...new Set(tiles)], TILES_AT_ONCE).map((part) => ({
    part,
    answer: loadSection(part),
  }));
  return async (wanted) => {
    const mine = parts.filter(({ part }) =>
      part.some((tile) => wanted.includes(tile)),
    );
    const answers = await Promise.all(mine.map(({ answer }) => answer));
    if (answers.length === 0 || answers.includes(null)) return null;
    const known = answers as SectionAnswer[];
    return {
      tiles: Object.assign({}, ...known.map((answer) => answer.tiles)),
      rows: [],
      units: known.find((answer) => answer.units)?.units ?? null,
      departments:
        known.find((answer) => answer.departments)?.departments ?? null,
    };
  };
}

/** A page of the records behind a number; "none" when the number is not the person's. null: it could not be read. */
export async function loadRecords(
  tile: TileId,
  key: string | null,
  from: number,
): Promise<RecordsAnswer | "none" | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("home_records", {
    p_tile: tile,
    p_key: key ?? undefined,
    p_from: from,
    p_limit: RECORDS_PER_PAGE,
  });
  if (error) return null;
  return (data as unknown as RecordsAnswer | null) ?? "none";
}

// ---------------------------------------------------------------- the blocks of the prototype (P5 L3)
//
// 20261228030000_50_home_figures and 20261228031000_50_home_blocks. Money is in
// paise. null from a loader: it could not be read, or it is not of the
// person's role (`"none"`). A null inside a row is "not known" and has its
// count beside it: never show it as 0 (G-10).

export interface HomeFigure extends Figure {
  /** null: not known, or it could not be read. */
  value: number | null;
  /** Records that are not in a sum of money: say how many. */
  missing: number;
  /** The records behind it; null: it could not be read. */
  records: number | null;
}

/** The strip at the top of the home, in one call. A cell links to tileHref(tile, key). */
export async function loadFigures(): Promise<HomeFigure[] | null> {
  const me = await requireMe();
  const figures = ROLE_FIGURES[me.role];
  const answer = await loadSection([...new Set(figures.map((f) => f.tile))]);
  if (!answer) return null;
  return figures.map((figure) => {
    const tile = answer.tiles[figure.tile];
    // A key nobody is counted under is not in the answer: a counted 0.
    const part = tile && figure.key ? tile.keys[figure.key] : tile;
    const counted = tile ? (part?.n ?? 0) : null;
    return {
      ...figure,
      value: figure.money ? (part?.amount ?? null) : counted,
      missing: part?.missing ?? 0,
      records: counted,
    };
  });
}

async function readBlock<T>(
  name:
    | "home_alerts"
    | "home_work"
    | "home_meetings"
    | "home_decisions"
    | "home_cross_sell",
  rows: number,
): Promise<T | "none" | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc(name, { p_rows: rows });
  if (error) return null;
  return (data as unknown as T | null) ?? "none";
}

export interface HomeAlerts {
  total: number;
  keys: Partial<Record<EnumValue<"severity">, number>>;
  rows: {
    id: string;
    severity: EnumValue<"severity">;
    state: EnumValue<"alert_state">;
    rule_code: string;
    title: string;
    detail: string | null;
    path: string | null;
    at: string;
    owner_id: string | null;
    owner: string | null;
  }[];
}
/** Block 9: open alerts I may read, the critical first. */
export const loadHomeAlerts = (rows = 8) =>
  readBlock<HomeAlerts>("home_alerts", rows);

/** Whose the alerts of the home are: the function gives only their titles. */
export async function loadAlertSubjects(ids: readonly string[]) {
  await requireMe();
  return subjectsOfIds(await createClient(), ids);
}

export interface HomeWork {
  /** "attention": blocked, overdue or to review in my scope. "mine": my open tasks. */
  mode: "attention" | "mine";
  total: number;
  blocked: number;
  overdue: number;
  /** null in mode "mine". */
  review: number | null;
  rows: {
    id: string;
    key: string;
    title: string;
    status: EnumValue<"task_status">;
    priority: EnumValue<"priority">;
    due_at: string;
    overdue: boolean;
    blocked: boolean;
    review: boolean;
    assignee_id: string | null;
    assignee: string | null;
    department: string | null;
    /** null: no brand, or one I may not open. */
    brand: string | null;
    brand_slug: string | null;
  }[];
}
/** Block 11: "Needs attention first" or "My work, soonest first". */
export const loadHomeWork = (rows = 6) =>
  readBlock<HomeWork>("home_work", rows);

export interface HomeMeetings {
  total: number;
  rows: {
    id: string;
    title: string;
    kind: EnumValue<"meeting_kind">;
    starts_at: string;
    ends_at: string;
    organizer_id: string | null;
    organizer: string | null;
    people: number;
    location: string | null;
    meet_url: string | null;
    path: string;
  }[];
}
/** Block 12: my meetings of the next 7 days. */
export const loadHomeMeetings = (rows = 6) =>
  readBlock<HomeMeetings>("home_meetings", rows);

export interface HomeDecisions {
  total: number;
  late: number;
  rows: {
    id: string;
    title: string;
    context: string | null;
    impact: string | null;
    /** A day, YYYY-MM-DD. */
    required_by: string | null;
    late: boolean;
    owner_id: string | null;
    raised_by: string | null;
    decider_id: string | null;
    decider: string | null;
    brand: string | null;
    brand_slug: string | null;
    can_decide: boolean;
    path: string;
  }[];
}
/** Block 13: decisions required, or those I raised. "none": my role has no decisions. */
export const loadHomeDecisions = (rows = 4) =>
  readBlock<HomeDecisions>("home_decisions", rows);

/** The brand of some decisions: with one, their remarks hang on the brand (decisions/_lib/registers.ts remarkKey). */
export async function loadDecisionBrands(
  ids: readonly string[],
): Promise<
  { id: string; brand: { id: string; slug: string; name: string } | null }[]
> {
  await requireMe();
  if (ids.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("decisions")
    .select("id, brand:brands(id, slug, name)")
    .in("id", [...ids]);
  return (data ?? []) as unknown as Awaited<
    ReturnType<typeof loadDecisionBrands>
  >;
}

export interface CrossSell {
  /** Active client brands that miss at least one branch. */
  total: number;
  rows: {
    brand_id: string;
    slug: string;
    name: string;
    /** Per month; null when no fee is recorded. */
    monthly_fee: number | null;
    /** Some of its contracts have no fee, or it has no contract. */
    fee_missing: boolean;
    /** business_units.code, in the order of the branches. */
    takes: string[];
    missing: string[];
    /** At most two, each a key of PITCH_WORDS. */
    ideas: string[];
  }[];
}
/** Founder and Business Head, "Pitch next". "none" for everybody else. */
export const loadCrossSell = (rows = 6) =>
  readBlock<CrossSell>("home_cross_sell", rows);

/** The words of private.pitch_ideas. Before them stands the name of the branch: the code before the colon. */
export const PITCH_WORDS: Readonly<Record<string, string>> = {
  "studio:social_content":
    "short videos and static posts for their social calendar",
  "studio:ad_creatives": "ad creatives to replace tired ads",
  "studio:campaign_creatives": "creatives for their ad campaigns",
  "ai_studio:chatbot_or_landing_page": "a chatbot or a landing page",
  "tech:crm": "a CRM of their own",
  "agency:seo": "SEO",
};

export interface FeeMonth {
  /** The first day of the month, YYYY-MM-DD. */
  month: string;
  /** The day the fees are of: the last of the month, or today. */
  as_of: string;
  /** business_units.code, or "other": fees not split by branch. */
  unit_code: string;
  unit_name: string | null;
  /** null: no running contract line of the branch has a monthly fee. */
  amount: number | null;
  fees: number;
  /** How many of `fees` have no fee recorded at all. */
  missing: number;
  /** false: before the first client contract. Show "No data". */
  known: boolean;
  /** The month ended before the panel was opened: contracts that had ended by then may not be in it. */
  before_panel: boolean;
}
/** Founder and Business Head, "Monthly fees by branch": by month, then by branch. Empty for everybody else. */
export async function loadFeeMonths(months = 6): Promise<FeeMonth[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("home_fee_months", {
    p_months: months,
  });
  return error ? null : ((data ?? []) as unknown as FeeMonth[]);
}

export interface BrandCardRow {
  id: string;
  slug: string;
  name: string;
  kind: EnumValue<"brand_kind">;
  status: EnumValue<"brand_status">;
  /** null: not reviewed in the last 8 days. */
  health: EnumValue<"health"> | null;
  health_at: string | null;
  category: string | null;
  account_manager_id: string | null;
  account_manager: string | null;
  /** business_units.code of the branches that work for it today. */
  units: string[];
  links: {
    id: string;
    kind: EnumValue<"link_kind">;
    label: string | null;
    url: string;
  }[];
  /** null: I do not read its ad accounts, or it has none. Only accounts in rupees count, in every number. */
  ads: {
    accounts: number;
    /** Accounts in another currency: in no number here. */
    other_currency: number;
    /** Of the accounts read in the last 3 hours; null when none was. */
    spend_today: number | null;
    /** The oldest of those readings. */
    spend_at: string | null;
    not_read: number;
    /** The daily caps together; null when an account has none (no_cap). */
    cap: number | null;
    no_cap: number;
    /**
     * The last 7 whole days of the accounts that sell, Meta and Google each by
     * itself (docs/02 F12); `counted` of `accounts` were read and are in it.
     */
    sales:
      | {
          platform: EnumValue<"ad_platform">;
          accounts: number;
          counted: number;
          spend: number | null;
          revenue: number | null;
          roas: number | null;
        }[]
      | null;
    /** The same of the accounts that bring leads; `cost` is per lead, in paise. */
    leads:
      | {
          platform: EnumValue<"ad_platform">;
          accounts: number;
          counted: number;
          spend: number | null;
          leads: number | null;
          cost: number | null;
        }[]
      | null;
  } | null;
  /** This month's posts. null: I do not read its content. */
  content: { planned: number; published: number } | null;
}
export interface BrandCards {
  total: number;
  rows: BrandCardRow[];
}
/** Block 8, and /brands. Without `rows`: 12 for an Employee or Account Manager, else 6. */
export async function loadBrandCards(
  options: { rows?: number; brandIds?: string[] } = {},
): Promise<BrandCards | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("home_brands_cards", {
    p_rows: options.rows,
    p_brand_ids: options.brandIds,
  });
  return error ? null : (data as unknown as BrandCards | null);
}

/** How today's daily update of somebody stands. */
export type UpdateState =
  | "submitted"
  | "late"
  /** Asked for today, and there is still time. */
  | "due"
  | "missing"
  | "off"
  | "leave"
  | "not_due"
  /** No daily update is asked of them. */
  | "not_asked"
  /** I do not read their updates. */
  | "not_shown";

export interface DepartmentRow {
  id: string;
  code: string;
  name: string;
  unit_code: string;
  unit_name: string;
  /** null: "To confirm". */
  lead_id: string | null;
  lead_name: string | null;
  people: number;
  open: number;
  overdue: number;
  blocked: number;
  /** The lead's; null without a lead. */
  update_state: UpdateState | null;
  /** The day of the lead's last update, YYYY-MM-DD. */
  last_update: string | null;
  /** Overdue and blocked together: 3 or more red, 1 or 2 amber. */
  health: EnumValue<"health">;
}
/** Block 14 and /departments: the departments of my scope, in the order of the menu. Empty for roles without any. */
export async function loadDepartments(): Promise<DepartmentRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("departments_overview");
  return error ? null : ((data ?? []) as unknown as DepartmentRow[]);
}

export interface TeamRow {
  person_id: string;
  name: string;
  role: EnumValue<"app_role">;
  designation: string | null;
  is_lead: boolean;
  brands: number;
  open: number;
  overdue: number;
  blocked: number;
  update_state: UpdateState;
  last_update: string | null;
  /** false: somebody of another line; the counts are the tasks I can open. */
  reads_work: boolean;
}
/** /departments: the people of one department, its lead first. Empty for a department outside my scope. */
export async function loadDepartmentTeam(
  departmentId: string,
): Promise<TeamRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("department_team", {
    p_department_id: departmentId,
  });
  return error ? null : ((data ?? []) as unknown as TeamRow[]);
}
