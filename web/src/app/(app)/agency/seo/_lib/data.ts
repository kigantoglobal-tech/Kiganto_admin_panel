import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
  type PersonRef,
} from "@/app/(app)/decisions/_lib/registers";
import type { ChipLink } from "@/components/data/LinkChips";
import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import { isTop } from "@/lib/top";
import {
  type IssueFilter,
  type IssueStatus,
  type KeywordFilter,
  type Numbers,
  OPEN_STATUSES,
  type SiteRights,
} from "./model";

/**
 * SEO reads, as the signed-in person (G-04, G-05): the policies decide every
 * row. null means the database could not answer, which is not "nothing".
 */

export const LIST_LIMIT = 300;
/** The API gives 1,000 rows at most; the first ones from A to Z. */
export const KEYWORD_LIMIT = 1000;

export interface BrandRef {
  id: string;
  slug: string;
  name: string;
}

export interface Site {
  id: string;
  brand_id: string;
  brand: BrandRef | null;
  domain: string;
  gsc_property: string | null;
  ga4_property_id: string | null;
  owner_id: string | null;
  owner: PersonRef | null;
  gsc_synced_at: string | null;
  gsc_error: string | null;
  ga4_synced_at: string | null;
  ga4_error: string | null;
}
/** An open issue the client's month is about, for the next action of a website. */
export interface PriorityIssue {
  id: string;
  title: string;
  due_on: string | null;
  owner_id: string | null;
  owner: PersonRef | null;
}
export interface SiteRow extends Site {
  numbers: Numbers | null;
  /** Open and marked as priority, the oldest first. */
  priorities: PriorityIssue[];
  /** The brand's saved links to Search Console and Google Analytics. */
  links: ChipLink[];
}

const SITE =
  "id, brand_id, domain, gsc_property, ga4_property_id, owner_id, gsc_synced_at, gsc_error, ga4_synced_at, ga4_error, " +
  `brand:brands(id, slug, name), owner:people!seo_sites_owner_id_fkey(${PERSON_EMBED})`;
const SITE_ROW =
  `${SITE}, tools:brands(links:brand_links(id, kind, label, url)), ` +
  `priorities:seo_issues(id, title, due_on, owner_id, owner:people!seo_issues_owner_id_fkey(${PERSON_EMBED}))`;
type RawRow = Raw<Site> & {
  tools: { links: ChipLink[] } | null;
  priorities: Raw<PriorityIssue>[];
};
type Raw<T> = Omit<T, "owner"> & { owner: PersonEmbed | null };
const withOwner = <T extends { owner: PersonRef | null }>(row: Raw<T>) =>
  ({ ...row, owner: person(row.owner) }) as T;

/** One brand's, one site's, or all the reader sees. */
export type Scope = { brand: string } | { site: string } | null;

/** The sites the reader sees, each with its 28 days. null: could not be read. */
export async function loadSites(scope: Scope): Promise<SiteRow[] | null> {
  await requireMe();
  const supabase = await createClient();
  const brand = scope && "brand" in scope ? scope.brand : null;
  const site = scope && "site" in scope ? scope.site : null;
  let query = supabase
    .from("seo_sites")
    .select(SITE_ROW)
    .in("tools.links.kind", ["search_console", "google_analytics"])
    .is("tools.links.archived_at", null)
    .eq("priorities.priority", true)
    .in("priorities.status", [...OPEN_STATUSES])
    .order("found_on", { referencedTable: "priorities", nullsFirst: false })
    .order("created_at", { referencedTable: "priorities" });
  if (brand) query = query.eq("brand_id", brand);
  if (site) query = query.eq("id", site);
  const [sites, numbers] = await Promise.all([
    query.order("domain").limit(LIST_LIMIT),
    supabase.rpc("seo_overview", {
      p_brand_id: brand ?? undefined,
      p_site_id: site ?? undefined,
    }),
  ]);
  if (sites.error || !sites.data || numbers.error || !numbers.data) return null;
  const bySite = new Map(
    (numbers.data as Numbers[]).map((n) => [n.site_id, n]),
  );
  return (sites.data as unknown as RawRow[]).map(
    ({ tools, priorities, ...row }) => ({
      ...withOwner<Site>(row),
      numbers: bySite.get(row.id) ?? null,
      priorities: priorities.map((issue) => withOwner<PriorityIssue>(issue)),
      links: tools?.links ?? [],
    }),
  );
}

/** Clicks of each day the reader sees; a day that was not read is not in it. null: could not be read. */
export async function loadClicks(
  siteId: string,
  from: string,
  to: string,
): Promise<Map<string, number> | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seo_metrics_daily")
    .select("date, clicks")
    .eq("site_id", siteId)
    .gte("date", from)
    .lte("date", to)
    .not("clicks", "is", null)
    .limit(100);
  if (error || !data) return null;
  return new Map(data.map((day) => [day.date, Number(day.clicks)]));
}

/** What this person may do on a site, as the database answers it. null: it could not say. */
export async function loadSiteRights(
  siteId: string,
): Promise<SiteRights | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("can_edit_seo_site", {
    p_site_id: siteId,
  });
  if (error) return null;
  const write = data === true;
  return { write, lead: write && me.role !== "employee" };
}

/** Who sees Add website: the lead side of docs/04 §3. */
export async function canAddSites(): Promise<boolean> {
  const me = await requireMe();
  return (
    isTop(me.role) ||
    me.role === "digital_marketing_head" ||
    me.role === "team_lead"
  );
}

// ---------------------------------------------------------------- keywords

export interface SiteRef {
  id: string;
  domain: string;
  gsc_property: string | null;
  brand_id: string;
  brand: BrandRef | null;
}
const SITE_REF =
  "site:seo_sites!inner(id, domain, gsc_property, brand_id, brand:brands(id, slug, name))";

export interface Keyword {
  id: string;
  site: SiteRef;
  keyword: string;
  target_position: number;
  current_position: number | null;
  last_checked_on: string | null;
  url: string | null;
  priority: boolean | null;
  active: boolean;
}
const KEYWORD = `id, keyword, target_position, current_position, last_checked_on, url, priority, active, ${SITE_REF}`;

export async function loadKeywords(
  scope: Scope,
  /** "below" compares two columns, which the API cannot: keywordMatches does it. */
  filter: KeywordFilter,
): Promise<Keyword[] | null> {
  await requireMe();
  const supabase = await createClient();
  let query = supabase
    .from("seo_keywords")
    .select(KEYWORD)
    .eq("active", filter !== "off");
  if (filter === "priority") query = query.eq("priority", true);
  if (filter === "none") query = query.is("current_position", null);
  if (scope && "brand" in scope) query = query.eq("site.brand_id", scope.brand);
  if (scope && "site" in scope) query = query.eq("site_id", scope.site);
  const { data, error } = await query.order("keyword").limit(KEYWORD_LIMIT);
  if (error || !data) return null;
  return data as unknown as Keyword[];
}

export async function loadKeyword(
  id: string,
): Promise<Keyword | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seo_keywords")
    .select(KEYWORD)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data as unknown as Keyword | null;
}

// ---------------------------------------------------------------- issues

export interface Issue {
  id: string;
  site: SiteRef;
  title: string;
  severity: EnumValue<"severity"> | null;
  priority: boolean | null;
  agreed_for_month: string | null;
  status: IssueStatus | null;
  owner_id: string | null;
  owner: PersonRef | null;
  due_on: string | null;
  found_on: string | null;
  fixed_on: string | null;
}
const ISSUE =
  "id, title, severity, priority, agreed_for_month, status, owner_id, due_on, found_on, fixed_on, " +
  `${SITE_REF}, owner:people!seo_issues_owner_id_fkey(${PERSON_EMBED})`;

/** Open ones by due day (none last); closed ones, the latest change first. */
export async function loadIssues(
  scope: Scope,
  filter: IssueFilter,
  today: string,
): Promise<Issue[] | null> {
  const me = await requireMe();
  const supabase = await createClient();
  let query = supabase.from("seo_issues").select(ISSUE);
  if (scope && "brand" in scope) query = query.eq("site.brand_id", scope.brand);
  if (scope && "site" in scope) query = query.eq("site_id", scope.site);
  if (filter === "month")
    query = query.eq("agreed_for_month", `${today.slice(0, 7)}-01`);
  else
    query = query.in(
      "status",
      filter === "closed" ? ["fixed", "wont_fix"] : [...OPEN_STATUSES],
    );
  if (filter === "overdue") query = query.lt("due_on", today);
  if (filter === "mine") query = query.eq("owner_id", me.person.id);
  const { data, error } = await (
    filter === "closed"
      ? query.order("updated_at", { ascending: false })
      : query
          .order("due_on", { ascending: true, nullsFirst: false })
          .order("created_at")
  ).limit(LIST_LIMIT);
  if (error || !data) return null;
  return (data as unknown as Raw<Issue>[]).map((row) => withOwner<Issue>(row));
}

export async function loadIssue(id: string): Promise<Issue | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("seo_issues")
    .select(ISSUE)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data ? withOwner<Issue>(data as unknown as Raw<Issue>) : null;
}
