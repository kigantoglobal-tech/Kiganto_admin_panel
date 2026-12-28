import type { ChipLink } from "@/components/data/LinkChips";
import type { AppRole, EnumValue } from "@/lib/enums";
import { formatDate } from "@/lib/format";

/**
 * The SEO rules as the pages show them (docs/02 F13, docs/04 §3). The database
 * decides (20261226170000_31_seo.sql). A position is better the lower it is:
 * 3 is better than 8.
 */

export const BASE = "/agency/seo";
export const DAYS = 28;

/** Who reads the module at all; which sites is up to RLS. */
const READERS: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
  "employee",
];
export const seoAccess = (role: AppRole): boolean => READERS.includes(role);

export interface SiteRights {
  /** Adds keywords and issues, and works on them. */
  write: boolean;
  /** Every writer but the Employee: the site, targets, priorities, owners, due dates (spec @tl). */
  lead: boolean;
}

// ---------------------------------------------------------------- numbers

/** public.seo_overview, one site. Null: no data yet, which is not 0 (G-10). */
export interface Numbers {
  site_id: string;
  search_to: string | null;
  search_days: number;
  clicks: number | null;
  impressions: number | null;
  avg_position: number | null;
  clicks_before: number | null;
  impressions_before: number | null;
  avg_position_before: number | null;
  visits_to: string | null;
  visits_days: number;
  sessions: number | null;
  conversions: number | null;
  sessions_before: number | null;
  conversions_before: number | null;
  keywords: number;
  keywords_at_target: number;
  keywords_unknown: number;
  issues_open: number;
  issues_overdue: number;
}

export type Better = "higher" | "lower";
export type Change = "better" | "worse" | "same";

/** What a move means. null: nothing to compare with. */
export function change(
  now: number | null,
  before: number | null,
  better: Better,
): Change | null {
  if (now === null || before === null) return null;
  if (now === before) return "same";
  return now > before === (better === "higher") ? "better" : "worse";
}

/** The change in whole percent, with its sign; null: nothing to compare with, or it was 0. */
export function percentText(
  now: number | null,
  before: number | null,
): string | null {
  if (now === null || before === null || before === 0 || now === before)
    return null;
  const percent = Math.round(((now - before) / before) * 100);
  return `${percent > 0 ? "+" : percent < 0 ? "\u2212" : ""}${Math.abs(percent)}%`;
}

const whole = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 });
const oneDecimal = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });
export const countText = (n: number): string => whole.format(n);
/** Google can share a key event between visits, so there can be parts of one. */
export const partsText = (n: number): string => oneDecimal.format(n);
export const positionText = (n: number): string => n.toFixed(1);

// ---------------------------------------------------------------- sources

export type SourceState =
  "not_set" | "waiting" | "no_access" | "lost" | "failing" | "read";

const NO_ACCESS = ["http_403", "http_404"];

/** One source of one site, from what the sync wrote on it. */
export function sourceState(
  property: string | null,
  syncedAt: string | null,
  error: string | null,
): SourceState {
  if (!property) return "not_set";
  if (error && NO_ACCESS.includes(error))
    return syncedAt ? "lost" : "no_access";
  if (!syncedAt) return error ? "failing" : "waiting";
  return error ? "failing" : "read";
}

export const SOURCE_TEXT: Readonly<Record<SourceState, string>> = {
  not_set: "Not set up",
  waiting: "Not read yet",
  no_access: "Google gives no access yet",
  lost: "Access was removed",
  failing: "The last read failed",
  read: "Connected",
};

/**
 * Where Search Console and Google Analytics open for one website. The property entered on the website is exact, so it
 * goes first; without one, what is saved among the brand's links, which can be about another website of the brand.
 */
export function toolLinks(site: {
  id: string;
  gsc_property: string | null;
  ga4_property_id: string | null;
  links: readonly ChipLink[];
}): ChipLink[] {
  const built = (kind: ChipLink["kind"], url: string): ChipLink[] => [
    { id: `${site.id}:${kind}`, kind, url },
  ];
  const saved = (kind: ChipLink["kind"]) =>
    site.links.filter((link) => link.kind === kind);
  return [
    ...(site.gsc_property
      ? built(
          "search_console",
          `https://search.google.com/search-console?resource_id=${encodeURIComponent(site.gsc_property)}`,
        )
      : saved("search_console")),
    ...(site.ga4_property_id
      ? built(
          "google_analytics",
          `https://analytics.google.com/analytics/web/#/p${encodeURIComponent(site.ga4_property_id)}/reports`,
        )
      : saved("google_analytics")),
  ];
}

// ---------------------------------------------------------------- keywords

export interface KeywordState {
  target_position: number;
  current_position: number | null;
  active: boolean;
}

/**
 * SEO-04: at the target or above it. null: no position. Either there never was
 * one, or Search Console did not find the website lately; the sync empties the
 * position then and last_checked_on keeps the day it was last found.
 */
export function atTarget(k: KeywordState): boolean | null {
  return k.current_position === null
    ? null
    : k.current_position <= k.target_position;
}

export const KEYWORD_FILTERS = [
  { id: "all", label: "All tracked" },
  { id: "below", label: "Below target" },
  { id: "none", label: "No position" },
  { id: "priority", label: "Priority" },
  { id: "off", label: "Taken off" },
] as const;
export type KeywordFilter = (typeof KEYWORD_FILTERS)[number]["id"];

export function keywordMatches(
  k: KeywordState & { priority: boolean | null },
  filter: KeywordFilter,
): boolean {
  if (filter === "off") return !k.active;
  if (!k.active) return false;
  if (filter === "below") return atTarget(k) === false;
  if (filter === "none") return atTarget(k) === null;
  return filter === "all" || k.priority === true;
}

/** Why there is no position, for a keyword without one. */
export const noPosition = (lastSeen: string | null): string =>
  lastSeen ? `Not found since ${formatDate(lastSeen)}` : "No position yet";

/** Rows without a value come after the others, whichever way the list goes. */
function nullsLast(a: number | null, b: number | null, way: 1 | -1): number {
  if (a === null || b === null) return a === b ? 0 : a === null ? 1 : -1;
  return (a - b) * way;
}

export const KEYWORD_SORTS = [
  { id: "position", label: "Best position first" },
  { id: "gap", label: "Furthest below target first" },
  { id: "keyword", label: "A to Z" },
] as const;
export type KeywordSort = (typeof KEYWORD_SORTS)[number]["id"];

export function sortKeywords<T extends KeywordState & { keyword: string }>(
  rows: readonly T[],
  sort: KeywordSort,
): T[] {
  const below = (k: T) =>
    k.current_position === null ? null : k.current_position - k.target_position;
  return [...rows].sort(
    (a, b) =>
      (sort === "position"
        ? nullsLast(a.current_position, b.current_position, 1)
        : sort === "gap"
          ? nullsLast(below(a), below(b), -1)
          : 0) || a.keyword.localeCompare(b.keyword),
  );
}

// ---------------------------------------------------------------- sites

export const SITE_SORTS = [
  { id: "brand", label: "By brand" },
  { id: "position", label: "Best position first" },
  { id: "clicks", label: "Most clicks first" },
] as const;
export type SiteSort = (typeof SITE_SORTS)[number]["id"];

export function sortSites<
  T extends {
    domain: string;
    brand: { name: string } | null;
    numbers: Numbers | null;
  },
>(rows: readonly T[], sort: SiteSort): T[] {
  const position = (s: T) => s.numbers?.avg_position ?? null;
  const clicks = (s: T) => s.numbers?.clicks ?? null;
  /** A brand the reader cannot open has no name here; it goes last. */
  const byBrand = (a: T, b: T) =>
    a.brand && b.brand
      ? a.brand.name.localeCompare(b.brand.name)
      : Number(!a.brand) - Number(!b.brand);
  return [...rows].sort(
    (a, b) =>
      (sort === "position"
        ? nullsLast(position(a), position(b), 1)
        : sort === "clicks"
          ? nullsLast(clicks(a), clicks(b), -1)
          : 0) ||
      byBrand(a, b) ||
      a.domain.localeCompare(b.domain),
  );
}

// ---------------------------------------------------------------- issues

export type IssueStatus = EnumValue<"seo_issue_status">;
export const OPEN_STATUSES: readonly IssueStatus[] = ["open", "in_progress"];
export const isOpen = (status: IssueStatus | null): boolean =>
  status === null || OPEN_STATUSES.includes(status);

export const ISSUE_FILTERS = [
  { id: "open", label: "Open" },
  { id: "overdue", label: "Overdue" },
  { id: "mine", label: "Mine" },
  { id: "month", label: "Agreed this month" },
  { id: "closed", label: "Closed" },
] as const;
export type IssueFilter = (typeof ISSUE_FILTERS)[number]["id"];

/** Past its due day and not done. No due date is not overdue. */
export const isOverdue = (
  issue: { status: IssueStatus | null; due_on: string | null },
  today: string,
): boolean =>
  isOpen(issue.status) && issue.due_on !== null && issue.due_on < today;

/** A day so many days later, or earlier. */
export const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** "2026-12-01" as "Dec 2026". */
export const monthText = (day: string): string =>
  new Intl.DateTimeFormat("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${day}T00:00:00Z`));

/** The database's rule for a page address: http or https, a host, no user name or password (G-07). */
export const WEB_LINK = /^https?:\/\/[^/?#@\s\\]+([/?#]\S*)?$/i;
