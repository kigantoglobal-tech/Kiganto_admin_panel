import { cache } from "react";
import { loadAccounts } from "@/app/(app)/agency/ads/_lib/data";
import {
  type Platform,
  type Row,
  type Sums,
  accountLabel,
  addUp,
  costPer,
  inRupees,
  roas,
} from "@/app/(app)/agency/ads/_lib/model";
import { capPct } from "@/app/(app)/agency/ads/_lib/today";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";

/** "Ads today" of one brand (prototype P:1316). */

/** The brand's ad accounts, read once for one page: Quick access and Ads today both need them. */
export const brandAccounts = cache((brandId: string) =>
  loadAccounts("last_7", brandId),
);

/** What was read of today, by account. */
export type TodaySums = ReadonlyMap<string, Sums>;

/** Today's rows, each account by its own date. Null: could not be loaded. */
export async function loadToday(
  rows: readonly Row[],
): Promise<TodaySums | null> {
  await requireMe();
  const days = rows.flatMap((row) => (row.state ? [row.state.today] : []));
  if (days.length === 0) return new Map();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("ad_metrics_daily")
    .select(
      "ad_account_id, date, spend, impressions, clicks, results, leads, purchases, revenue",
    )
    .in(
      "ad_account_id",
      rows.map((row) => row.account.id),
    )
    .is("campaign_id", null)
    .gte("date", days.toSorted()[0]);
  if (error) return null;
  const today = new Map(
    rows.map((row) => [row.account.id, row.state?.today ?? null]),
  );
  return new Map(
    (
      (data ?? []) as unknown as (Sums & {
        ad_account_id: string;
        date: string;
      })[]
    )
      .filter((one) => today.get(one.ad_account_id) === one.date)
      .map(({ ad_account_id, ...sums }) => [ad_account_id, sums]),
  );
}

export interface PlatformToday {
  platform: Platform;
  /** null: not known, see `why`. The platforms count differently, so they are never added up. */
  results: number | null;
  cost: number | null;
  /** Of the accounts that sell, in hundredths; undefined when none does. */
  roas: number | null | undefined;
  /** Why results are not known. null: they are. */
  why: Why | null;
  /** The same for ROAS; "no_spend": known, but nothing to divide by. */
  whyRoas: Why | "no_spend" | null;
}
/** Not loaded by this page, not read by us in the last hours, or not said by the platform. */
export type Why = "failed" | "not_read" | "not_known";

export interface AdsToday {
  /** Paise, of the accounts read in the last hours; null when none was. */
  spend: number | null;
  /** The accounts whose spend of today is not in the sum, by name. */
  notRead: string[];
  /** The state of the accounts could not be loaded. */
  failed: boolean;
  /** The oldest of the readings in the sum. */
  at: string | null;
  /** Spend over the daily caps, whole percent; null without a cap to compare with. */
  capPct: number | null;
  cap: number | null;
  /** Read accounts without a cap: not in the percentage. */
  noCap: number;
  capState: "near" | "over" | null;
  platforms: PlatformToday[];
  /** Accounts in another currency: not in these figures. */
  otherCurrency: number;
}

/** Sums over sums (G-11); what was not read is counted, never 0 (G-10). Null: no account. */
export function adsToday(
  all: readonly Row[],
  today: TodaySums | null,
): AdsToday | null {
  const live = all.filter((row) => !row.account.archived_at);
  if (live.length === 0) return null;
  const rows = live.filter((row) => inRupees(row.account));
  const read = rows.filter(
    (row) => row.state?.fresh && row.state.spend_today !== null,
  );
  const sum = (some: readonly Row[]) =>
    some.reduce((total, row) => total + (row.state?.spend_today ?? 0), 0);
  const capped = read.filter((row) => row.account.daily_cap);
  const cap = capped.reduce((n, row) => n + (row.account.daily_cap ?? 0), 0);
  const states = read.map((row) => row.state?.cap_state);
  const platforms = (["meta", "google"] as const).flatMap((platform) => {
    const mine = rows.filter((row) => row.account.platform === platform);
    if (mine.length === 0) return [];
    /** One account not read makes the whole not known. */
    const sums = (some: readonly Row[]) => {
      const known = some.map((row) => sumsOf(row, today));
      return known.includes(null) ? null : addUp(known as Sums[]);
    };
    const everything = sums(mine);
    const sales = mine.filter((row) => row.account.objective === "sales");
    const sold = sums(sales);
    const why = (some: readonly Row[]): Why =>
      today === null || some.some((row) => row.state === null)
        ? "failed"
        : some.some((row) => !row.state?.fresh)
          ? "not_read"
          : "not_known";
    const ratio = sold ? roas(sold) : null;
    const results = everything?.results ?? null;
    const one: PlatformToday = {
      platform,
      results,
      why: results === null ? why(mine) : null,
      // Sales and leads are not the same result: no cost over both.
      cost:
        everything &&
        new Set(mine.map((row) => row.account.objective)).size === 1
          ? costPer(everything.spend, everything.results)
          : null,
      roas: sales.length === 0 ? undefined : ratio,
      whyRoas:
        sales.length === 0 || ratio !== null
          ? null
          : sold && sold.revenue !== null && sold.spend !== null
            ? "no_spend"
            : why(sales),
    };
    return [one];
  });
  return {
    spend: read.length > 0 ? sum(read) : null,
    notRead: rows
      .filter((row) => !read.includes(row))
      .map((row) => accountLabel(row.account)),
    failed: rows.some((row) => row.state === null),
    at: read.map((row) => row.state?.spend_at ?? "").sort()[0] || null,
    capPct: cap > 0 ? capPct({ amount: cap, spent: sum(capped) }) : null,
    cap: cap > 0 ? cap : null,
    noCap: read.length - capped.length,
    capState: states.includes("over")
      ? "over"
      : states.includes("near")
        ? "near"
        : null,
    platforms,
    otherCurrency: live.length - rows.length,
  };
}

const NOTHING: Sums = {
  spend: 0,
  impressions: 0,
  clicks: 0,
  results: 0,
  leads: 0,
  purchases: 0,
  revenue: 0,
};

/** No row for today on an account that was read and spent nothing: nothing ran, and that is known. */
function sumsOf(row: Row, today: TodaySums | null): Sums | null {
  if (!today || !row.state?.fresh) return null;
  return (
    today.get(row.account.id) ?? (row.state.spend_today === 0 ? NOTHING : null)
  );
}
