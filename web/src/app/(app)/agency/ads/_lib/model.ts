import type { AppRole, EnumValue } from "@/lib/enums";
import { formatDate, formatRupees, MISSING_LABEL } from "@/lib/format";
import type { PersonEmbed } from "@/app/(app)/decisions/_lib/registers";
import { TOP_ROLES } from "@/lib/top";

/**
 * Rules of the Ads pages with no reads in them (P3-T04, docs/02 F12). Which
 * days were read, today's spend against the cap and the month's pace come
 * from the database (public.ads_accounts, the same numbers the alerts use);
 * here sums are only added up and divided (G-11).
 */

export type Platform = EnumValue<"ad_platform">;

export const PLATFORM: Record<Platform, string> = {
  meta: "Meta",
  google: "Google Ads",
};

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
const WRITERS: readonly AppRole[] = [
  ...TOP_ROLES,
  "digital_marketing_head",
  "team_lead",
  "employee",
];

/** docs/04 §3 "Content, ads, ...": who has an Ads page at all. RLS decides every row. */
export function adsAccess(role: AppRole): boolean {
  return READERS.includes(role);
}

/** Who enters an ad account on a brand they work on; the policy decides. */
export function entersAccounts(role: AppRole): boolean {
  return WRITERS.includes(role);
}

/** Heads of more than one department ask in the name of Performance ads; the others in that of their own. */
export const asksForAds = (role: AppRole): boolean =>
  [...TOP_ROLES, "digital_marketing_head", "operations_head"].includes(role);

/** Who can ask Studio for a new ad: who files handoffs (public.can_write_handoff), and not Studio itself. */
export function asksStudio(role: AppRole, department?: string | null): boolean {
  return (
    (WRITERS.includes(role) ||
      role === "operations_head" ||
      role === "account_manager") &&
    (asksForAds(role) || department !== "studio")
  );
}

// ------------------------------------------------------------------ rows

/** One row of ad_accounts, as the pages read it. */
export interface Account {
  id: string;
  brand_id: string;
  platform: Platform;
  external_id: string;
  name: string | null;
  currency: string | null;
  time_zone: string | null;
  connection_status: EnumValue<"connection_status"> | null;
  objective: EnumValue<"ad_objective"> | null;
  daily_cap: number | null;
  monthly_budget: number | null;
  roas_floor: number | null;
  cpl_target: number | null;
  cpa_target: number | null;
  owner_id: string | null;
  last_synced_at: string | null;
  last_error: string | null;
  history_read_at: string | null;
  archived_at: string | null;
  /** null: the brand is not shared with this person. */
  brand: {
    slug: string;
    name: string;
    /** Its Account Manager, when the reader may know who that is. */
    manager?: PersonEmbed | null;
  } | null;
  owner: string | null;
}

/** public.ads_accounts: what is known of the account now. */
export interface AccountState {
  ad_account_id: string;
  /** The date in the account's own time zone. */
  today: string;
  /** The newest whole day that was read. */
  last_day: string | null;
  fresh: boolean;
  up_to_date: boolean;
  spend_today: number | null;
  spend_at: string | null;
  cap_pct: number | null;
  budget: number | null;
  budget_from: "account" | "plan" | null;
  /** The platform's share of the brand's approved plan of this month. */
  plan_amount: number | null;
  platform_accounts: number;
  month_spend: number | null;
  pace_days: number | null;
  pace_pct: number | null;
  needs_check: boolean;
  last_check_on: string | null;
  next_check_on: string | null;
  /** By the limits of the alert rules; null: neither. */
  cap_state: "near" | "over" | null;
  pace_state: "slow" | "fast" | null;
}

/** Sums over whole days; null: not known, never 0 (G-10). */
export interface Sums {
  spend: number | null;
  impressions: number | null;
  clicks: number | null;
  results: number | null;
  leads: number | null;
  purchases: number | null;
  revenue: number | null;
}

export type Period = "yesterday" | "last_7" | "last_30" | "month";

export const PERIODS: readonly { id: Period; label: string }[] = [
  { id: "yesterday", label: "Yesterday" },
  { id: "last_7", label: "Last 7 days" },
  { id: "last_30", label: "Last 30 days" },
  { id: "month", label: "This month" },
];

export const periodOf = (value: string | undefined): Period =>
  PERIODS.find((p) => p.id === value)?.id ?? "last_7";
export const periodLabel = (period: Period): string =>
  PERIODS.find((p) => p.id === period)!.label;

/** One row of public.ads_totals. */
export interface Total extends Sums {
  ad_account_id: string;
  campaign_id: string | null;
  period: Period;
  first_day: string;
  last_day: string;
  /** Every day of the period was read. */
  complete: boolean;
}

export interface Row {
  account: Account;
  /** null: could not be worked out. */
  state: AccountState | null;
  total: Total | null;
}

// ------------------------------------------------------------------ sums and ratios

const KEYS = [
  "spend",
  "impressions",
  "clicks",
  "results",
  "leads",
  "purchases",
  "revenue",
] as const;

/** Adds sums up. One that is not known makes the whole not known, never smaller. */
export function addUp(rows: readonly Sums[]): Sums {
  return Object.fromEntries(
    KEYS.map((key) => [
      key,
      rows.length === 0 || rows.some((row) => row[key] === null)
        ? null
        : rows.reduce((sum, row) => sum + Number(row[key]), 0),
    ]),
  ) as unknown as Sums;
}

const ZERO = BigInt(0);
const TWO = BigInt(2);
const HUNDRED = BigInt(100);

/** Revenue over spend in hundredths, cut (1.999 is 1.99): under a floor never looks like at it. */
export function roas(s: Pick<Sums, "revenue" | "spend">): number | null {
  if (s.revenue === null || !s.spend) return null;
  return Number((BigInt(s.revenue) * HUNDRED) / BigInt(s.spend));
}

/**
 * Spend for each one, in whole paise; null when there is none to divide by.
 * A count can have a fraction: platforms model a part of the conversions.
 */
export function costPer(
  spend: number | null,
  count: number | null,
): number | null {
  if (spend === null || count === null) return null;
  const by = BigInt(Math.round(count * 100));
  if (by <= ZERO) return null;
  return Number((BigInt(spend) * HUNDRED + by / TWO) / by);
}

/** Clicks for each 100 impressions, in hundredths of a percent. */
export function ctr(s: Pick<Sums, "clicks" | "impressions">): number | null {
  if (s.clicks === null || !s.impressions) return null;
  const by = BigInt(s.impressions);
  return Number((BigInt(s.clicks) * HUNDRED * HUNDRED + by / TWO) / by);
}

const NONE = "—";
const decimals = (value: number) =>
  `${Math.floor(value / 100)}.${String(value % 100).padStart(2, "0")}`;

export const roasText = (value: number | null): string =>
  value === null ? NONE : `${decimals(value)}×`;
export const pctText = (value: number | null): string =>
  value === null ? NONE : `${decimals(value)}%`;
export const countText = (value: number | null): string =>
  value === null
    ? NONE
    : value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export const costText = (paise: number | null): string => formatRupees(paise);

/** The account's ROAS floor in hundredths; 2 without one, as its alert has it. */
export const floorOf = (a: Pick<Account, "roas_floor">): number =>
  Math.round((a.roas_floor ?? 2) * 100);

/** ROAS and cost per purchase are for sales accounts, cost per lead for leads; without an objective, all of them. */
export function measures(objective: Account["objective"]) {
  return {
    sales: objective === null || objective === "sales",
    leads: objective === null || objective === "leads",
  };
}

export interface Group {
  platform: Platform;
  currency: string;
  accounts: number;
  /** Accounts whose days were all read; only these are in the sums. */
  counted: number;
  all: Sums;
  /** The accounts with the objective sales, and how many. */
  sales: Sums;
  salesAccounts: number;
  leads: Sums;
  leadsAccounts: number;
}

/**
 * Totals of the accounts, one for each platform and currency: Meta and Google
 * count conversions differently, and rupees and dollars do not add up. An
 * account that was not read to the end of the period is left out, and the
 * page says how many were counted.
 */
export function groups(rows: readonly Row[]): Group[] {
  const map = new Map<string, Row[]>();
  for (const row of rows) {
    if (row.account.archived_at) continue;
    const key = `${row.account.platform === "meta" ? 0 : 1}:${row.account.currency ?? "?"}`;
    map.set(key, [...(map.get(key) ?? []), row]);
  }
  return [...map.entries()]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([key, all]) => {
      const read = all.filter((row) => row.total?.complete);
      const of = (objective: string) =>
        read.filter((row) => row.account.objective === objective);
      const sums = (some: Row[]) => addUp(some.map((row) => row.total!));
      return {
        platform: all[0].account.platform,
        currency: key.slice(2),
        accounts: all.length,
        counted: read.length,
        all: sums(read),
        sales: sums(of("sales")),
        salesAccounts: of("sales").length,
        leads: sums(of("leads")),
        leadsAccounts: of("leads").length,
      };
    });
}

// ------------------------------------------------------------------ words

/** "123-456-7890" for Google Ads, as it shows it; Meta's number as it is. */
export function accountNumber(
  a: Pick<Account, "platform" | "external_id">,
): string {
  return a.platform === "google"
    ? a.external_id.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1-$2-$3")
    : a.external_id;
}

export function accountLabel(
  a: Pick<Account, "platform" | "external_id" | "name">,
): string {
  return a.name ?? `${PLATFORM[a.platform]} ${accountNumber(a)}`;
}

export const brandName = (a: Pick<Account, "brand">): string =>
  a.brand?.name ?? "A brand not shared with you";

/** Entered, but the platform has not let us in yet. */
export function awaited(
  a: Pick<Account, "connection_status" | "last_synced_at">,
): boolean {
  return a.connection_status === "request_sent" && a.last_synced_at === null;
}

export const inRupees = (a: Pick<Account, "currency">): boolean =>
  a.currency === "INR";

/** The platform does not let us read the account as it should: somebody has to act. */
export const needsFixing = (
  a: Pick<Account, "connection_status" | "archived_at">,
): boolean => a.archived_at === null && a.connection_status !== "connected";

/** What to do about an account that is not connected. The panel cannot reconnect it (docs/08, F5). */
export function whatToDo(
  a: Pick<Account, "connection_status" | "platform">,
): string | null {
  const share =
    a.platform === "meta"
      ? "share it with Kiganto as a partner in Business settings"
      : "accept the request of Kiganto's manager account";
  switch (a.connection_status) {
    case "connected":
      return null;
    case "token_expired":
      return `Kiganto's own connection to ${PLATFORM[a.platform]} has to be renewed. The Portal Admin does that.`;
    case "access_removed":
      return `Our access was taken away. Ask the client to ${share} again.`;
    case "payment_issue":
      return "The platform reports a payment problem. Only the client can solve it.";
    case "disconnected":
      return `Closed or switched off at ${PLATFORM[a.platform]}. Ask the client why.`;
    default:
      return `Waiting for the client to ${share}.`;
  }
}

/** Why there are no sums for this account and period, or null when there are (G-10). */
export function whyNoTotal(
  a: Account,
  total: Total | null,
  state: AccountState | null,
): string | null {
  if (a.last_synced_at === null) return "Nothing read yet";
  if (!total) return "Could not be loaded";
  if (total.complete) return null;
  if (total.first_day > total.last_day) return "No whole day yet";
  if (!a.history_read_at && state?.up_to_date)
    return "The first 35 days are still being read";
  return state?.last_day
    ? `Data incomplete, read to ${formatDate(state.last_day)}`
    : "Data incomplete";
}

/** Money of an account that is read, or why there is none. */
export function moneyText(
  a: Pick<Account, "currency">,
  paise: number | null,
): string {
  if (paise !== null) return formatRupees(paise, { paise: "never" });
  return inRupees(a)
    ? MISSING_LABEL.incomplete
    : `Not shown: the account is in ${a.currency ?? "an unknown currency"}`;
}

/** The account in the platform itself; the panel changes nothing there (Q-25). */
export function platformLink(
  a: Pick<Account, "platform" | "external_id">,
  campaign?: string,
): { href: string; label: string } {
  if (a.platform === "meta")
    return {
      href: `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(a.external_id)}${
        campaign ? `&selected_campaign_ids=${encodeURIComponent(campaign)}` : ""
      }`,
      label: "Open in Ads Manager",
    };
  // Google has no link to an account by its number: it wants an id of its own ("ocid") that neither its API nor
  // the panel has. So this opens its list of accounts, and the page says which number to choose there.
  return { href: "https://ads.google.com/", label: "Open Google Ads" };
}

/** Meta's and Google's words for a campaign or an ad, in plain ones. */
export function statusWords(status: string | null): string {
  if (!status) return "Not known yet";
  const words = status.toLowerCase().replaceAll("_", " ");
  if (words === "active" || words === "enabled") return "Active";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const isGone = (status: string | null): boolean =>
  ["archived", "deleted", "removed"].includes((status ?? "").toLowerCase());

/** An ad's signs of fatigue: shown often to the same people, and fewer of them click. */
export function fatigueText(ad: {
  frequency_7d: number | null;
  ctr_change_pct: number | null;
  fatigued: boolean | null;
}): string {
  if (ad.frequency_7d === null || ad.ctr_change_pct === null)
    return "Not known";
  const change = Math.round(Math.abs(ad.ctr_change_pct));
  const moved =
    change === 0
      ? "CTR unchanged"
      : `CTR ${ad.ctr_change_pct < 0 ? "down" : "up"} ${change}%`;
  return `${ad.fatigued ? "Fatigued: seen" : "Seen"} ${ad.frequency_7d.toFixed(1)} times, ${moved}`;
}

// ------------------------------------------------------------------ forms

/** The number as the database takes it, or what is wrong with what was typed. */
export function readNumber(
  platform: string,
  typed: string,
): { value: string } | { error: string } {
  const text = typed.trim();
  const digits = text.replace(/^act[_=]?/i, "").replace(/[\s-]/g, "");
  const clean = /^[1-9]\d{2,23}$/.test(digits);
  const meant = clean ? `: ${digits}` : "";
  if (/^act/i.test(text))
    return { error: `Leave out "act_" and enter only the digits${meant}.` };
  if (/[\s-]/.test(text))
    return {
      error: `Enter only the digits, without dashes or spaces${meant}.`,
    };
  if (!clean) return { error: "Enter the account's number, only the digits." };
  if (platform === "google" && digits.length !== 10)
    return { error: "A Google Ads account number has 10 digits." };
  return { value: digits };
}

/** Where client accounts usually are. The database takes any real one. */
export const TIME_ZONES: readonly string[] = [
  "Asia/Kolkata",
  "Africa/Johannesburg",
  "Africa/Nairobi",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/New_York",
  "America/Toronto",
  "Asia/Bangkok",
  "Asia/Colombo",
  "Asia/Dhaka",
  "Asia/Dubai",
  "Asia/Hong_Kong",
  "Asia/Kathmandu",
  "Asia/Kuwait",
  "Asia/Qatar",
  "Asia/Riyadh",
  "Asia/Singapore",
  "Asia/Tokyo",
  "Australia/Sydney",
  "Europe/Berlin",
  "Europe/London",
  "Europe/Paris",
  "UTC",
];

export const DETAILS = [
  "brand_id",
  "platform",
  "external_id",
  "time_zone",
] as const;
export const LIMITS = [
  "objective",
  "owner_id",
  "daily_cap",
  "monthly_budget",
  "roas_floor",
  "cpl_target",
  "cpa_target",
] as const;
export const PLAN = ["planned_launch_on", "priority"] as const;
export const STUDIO_LINK = ["studio_item_id"] as const;

/**
 * What a form was filled from, as one text. The sync writes these rows too
 * and moves updated_at every hour, so a save is compared field by field: it
 * is refused only when somebody changed one of the same fields.
 */
export function versionOf(
  row: Partial<Record<string, unknown>>,
  columns: readonly string[],
): string {
  return JSON.stringify(columns.map((column) => row[column] ?? null));
}
