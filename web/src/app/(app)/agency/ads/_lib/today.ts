import { formatDate, formatTime } from "@/lib/format";
import {
  type Account,
  addUp,
  brandName,
  floorOf,
  inRupees,
  measures,
  type Platform,
  PLATFORM,
  roas,
  type Row,
  type Sums,
  type Total,
} from "./model";

/**
 * The board of today on /agency/ads and on the page of one platform (docs/02
 * F12), with no reads in it. An account counts only while it was read in the
 * last hours, so an old number never looks like today's (G-10), as on the
 * brand cards of the home. Meta and Google Ads count results differently:
 * only their spend is ever added up, results and ratios stand side by side.
 */

/** One row of ad_metrics_daily for a whole account. */
export interface DayNumbers extends Sums {
  ad_account_id: string;
  date: string;
}

export interface Now extends Row {
  /** Spent today so far; null: not read, or not in rupees. */
  spent: number | null;
  /** Today's numbers so far; null: not known. */
  sums: Sums | null;
  /** The last 7 whole days; null: could not be loaded. */
  week: Total | null;
  /** Its state or its numbers of today could not be loaded: not the same as not read by us. */
  failed: boolean;
}

const NOTHING_RAN: Sums = {
  spend: 0,
  impressions: 0,
  clicks: 0,
  results: 0,
  leads: 0,
  purchases: 0,
  revenue: 0,
};

/** `day`: today's row; null when there is none, "failed" when that could not be read. */
export function nowOf(
  row: Row,
  day: DayNumbers | null | "failed",
  week: Total | null,
): Now {
  const { account: a, state } = row;
  const live =
    a.archived_at === null &&
    a.connection_status === "connected" &&
    state?.fresh === true;
  const spent = live ? state.spend_today : null;
  const sums =
    day === "failed" || !live
      ? null
      : inRupees(a)
        ? // Read today and no row: nothing ran, and that is known.
          spent === null
          ? null
          : (day ?? NOTHING_RAN)
        : day;
  return {
    ...row,
    spent,
    sums,
    week,
    failed: state === null || (live && day === "failed"),
  };
}

export interface Today {
  /** In use and in rupees; only these are counted. */
  accounts: number;
  /** Of them read today: only these are in the sums. */
  read: number;
  /** In another currency, so left out. */
  foreign: number;
  spent: number | null;
  /** The oldest of the readings. */
  at: string | null;
  /** The accounts that have a cap: what they may spend a day, and did. */
  cap: { amount: number; spent: number } | null;
  noCap: number;
  /** null: nothing read, or a number of one account is not known. */
  sums: Sums | null;
  /** The accounts that are judged by ROAS. */
  sales: Sums | null;
  salesAccounts: number;
  /** The accounts that were not read today: in none of the sums. */
  unread: readonly Account[];
  /** Something of one of them could not be loaded. */
  failed: boolean;
  /** Those in the sums have different objectives: spend over results says nothing. */
  mixed: boolean;
}

export function todayOf(all: readonly Now[]): Today {
  const used = all.filter((row) => row.account.archived_at === null);
  const mine = used.filter((row) => inRupees(row.account));
  const read = mine.filter((row) => row.spent !== null);
  const capped = read.filter((row) => row.account.daily_cap !== null);
  const sales = read.filter((row) => measures(row.account.objective).sales);
  const add = (rows: readonly Now[]) =>
    rows.length > 0 && rows.every((row) => row.sums !== null)
      ? addUp(rows.map((row) => row.sums!))
      : null;
  const total = (rows: readonly Now[]) =>
    rows.reduce((sum, row) => sum + (row.spent ?? 0), 0);
  return {
    accounts: mine.length,
    read: read.length,
    foreign: used.length - mine.length,
    spent: read.length === 0 ? null : total(read),
    at: read.flatMap((row) => row.state?.spend_at ?? []).sort()[0] ?? null,
    cap:
      capped.length === 0
        ? null
        : {
            amount: capped.reduce(
              (sum, row) => sum + row.account.daily_cap!,
              0,
            ),
            spent: total(capped),
          },
    noCap: mine.filter((row) => row.account.daily_cap === null).length,
    sums: add(read),
    sales: add(sales),
    salesAccounts: mine.filter((row) => measures(row.account.objective).sales)
      .length,
    unread: mine.filter((row) => row.spent === null).map((row) => row.account),
    failed: mine.some((row) => row.failed),
    mixed: objectives(read).length > 1,
  };
}

/** Of the cap, in whole percent, cut: 99.9 is not yet the cap. */
export const capPct = (cap: { amount: number; spent: number }): number =>
  Math.floor((cap.spent * 100) / cap.amount);

export const ofPlatform = (
  rows: readonly Now[],
  platform: Platform,
): readonly Now[] => rows.filter((row) => row.account.platform === platform);

/**
 * A sales account under its floor over the last 7 whole days. Not by today:
 * the sales of a day are counted late, so every morning would look bad.
 */
export function lowRoas({ account: a, week }: Now): boolean {
  if (a.objective !== "sales" || !week?.complete) return false;
  const ratio = roas(week);
  return ratio !== null && ratio < floorOf(a);
}

export interface Verdict {
  word: string;
  tone: "ok" | "attention" | "critical" | "neutral";
  /** The pill itself is red. */
  alarm?: boolean;
  note: string | null;
}

/** One word for a brand or an account today; the cap by the limits of the alerts. */
export function verdict(rows: readonly Now[]): Verdict {
  const names = (some: readonly Now[]) =>
    rows.length === 1
      ? null
      : [...new Set(some.map((row) => PLATFORM[row.account.platform]))]
          .sort()
          .reverse()
          .join(" and ");
  const at = (cap: "over" | "near") =>
    rows.filter((row) => row.spent !== null && row.state?.cap_state === cap);
  const over = at("over");
  if (over.length > 0)
    return {
      word: "Over cap",
      tone: "critical",
      alarm: true,
      note: names(over),
    };
  const near = at("near");
  if (near.length > 0)
    return { word: "Near cap", tone: "attention", note: names(near) };
  const low = rows.filter(lowRoas);
  if (low.length > 0)
    return { word: "Low ROAS", tone: "critical", note: "Last 7 days" };
  const mine = rows.filter((row) => inRupees(row.account));
  const unread = mine.filter((row) => row.spent === null).length;
  if (mine.some((row) => row.state === null))
    return { word: "Could not be loaded", tone: "neutral", note: null };
  if (mine.length === 0)
    return {
      word: "Not in rupees",
      tone: "neutral",
      note: "Money is not converted",
    };
  if (unread > 0)
    return {
      word: "Not read today",
      tone: "neutral",
      note: mine.length === 1 ? null : `${unread} of ${mine.length} accounts`,
    };
  if (mine.some((row) => row.account.objective === "sales" && !row.week))
    return {
      word: "Not known",
      tone: "neutral",
      note: "The last 7 days could not be loaded",
    };
  return { word: "On track", tone: "ok", note: null };
}

export interface BrandNow {
  id: string;
  /** null: not shared with the reader. */
  slug: string | null;
  name: string;
  rows: readonly Now[];
  all: Today;
}

/** One line a brand, in the order of the rows. */
export function brandsNow(rows: readonly Now[]): BrandNow[] {
  const map = new Map<string, Now[]>();
  for (const row of rows)
    if (row.account.archived_at === null)
      map.set(row.account.brand_id, [
        ...(map.get(row.account.brand_id) ?? []),
        row,
      ]);
  return [...map].map(([id, mine]) => ({
    id,
    slug: mine[0].account.brand?.slug ?? null,
    name: brandName(mine[0].account),
    rows: mine,
    all: todayOf(mine),
  }));
}

/** "1 of 2 accounts not read today", when the sums are only a part (G-10). */
export const partNote = (today: Today): string | null =>
  today.read > 0 && today.read < today.accounts
    ? `${today.accounts - today.read} of ${today.accounts} accounts not read today`
    : null;

/** "As of 10:05 am. 2 of 14 accounts not read today: Demo Foods (Meta)", or null. */
export function readNote(today: Today): string | null {
  const part = partNote(today);
  const names = [
    ...new Set(
      today.unread.map(
        (a) => `${brandName(a)} (${a.platform === "meta" ? "Meta" : "Google"})`,
      ),
    ),
  ];
  const more = names.length - 3;
  const parts = [
    today.at === null ? null : `As of ${formatTime(today.at)}`,
    part &&
      `${part}: ${names.slice(0, 3).join(", ")}${more > 0 ? ` and ${more} more` : ""}`,
  ].filter(Boolean);
  return parts.length > 0 ? parts.join(". ") : null;
}

// ------------------------------------------------------------------ day by day

export interface SpendDay {
  date: string;
  label: string;
  value: number | null;
  /** Why there is no number. */
  missing: string;
}

/** What one account spent on one day; null: not known. */
function spentOn(
  row: Now,
  spend: ReadonlyMap<string, number | null>,
  day: string,
): number | null {
  const { account: a, state } = row;
  if (!state) return null;
  if (day === state.today) return row.spent;
  if (state.last_day === null || day > state.last_day) return null;
  const found = spend.get(`${a.id} ${day}`);
  // Without a row it did not run, once the first 35 days were read; before that nobody knows.
  return found === undefined ? (a.history_read_at ? 0 : null) : found;
}

/** The spend of these accounts together on each of the days. One that is not known makes the day not known. */
export function spendDays(
  rows: readonly Now[],
  days: readonly {
    ad_account_id: string;
    date: string;
    spend: number | null;
  }[],
  dates: readonly string[],
): SpendDay[] {
  const spend = new Map(
    days.map((day) => [`${day.ad_account_id} ${day.date}`, day.spend]),
  );
  return dates.map((date) => {
    const values = rows.map((row) => spentOn(row, spend, date));
    const known = values.filter((value) => value !== null);
    const whole = rows.length > 0 && known.length === rows.length;
    return {
      date,
      label: formatDate(date),
      value: whole ? known.reduce((a, b) => a + b, 0) : null,
      missing:
        known.length > 0
          ? `Read for ${known.length} of ${rows.length} accounts`
          : "Not read",
    };
  });
}

/** The accounts whose money is shown at all. */
export const inMoney = (rows: readonly Now[]): readonly Now[] =>
  rows.filter((row) => inRupees(row.account));

export const objectives = (rows: readonly Now[]): Account["objective"][] => [
  ...new Set(rows.map((row) => row.account.objective)),
];
