import type { Words } from "../../_lib/insight-form";

/** Rules of the Budget plan tab with no reads in them (P3-T10, docs/02 F23). */

export interface Split {
  channel: string;
  /** At most two decimals. */
  share_pct: number;
  /** Worked out by the database (private.budget_splits). */
  amount_paise: number;
  reason: string;
}

export interface BudgetPlan {
  id: string;
  /** The first day of the month. */
  month: string;
  total: number;
  splits: Split[];
  status: "draft" | "approved";
  approved_at: string | null;
  created_at: string;
  updated_at: string;
  added_by: string | null;
  changed_by: string | null;
  approved_by: string | null;
}

export const MAX_CHANNELS = 20;
/** As the database: ₹10,000 crore. */
export const MAX_TOTAL_PAISE = 10_000_000_000_000;

const MONTHS =
  "January February March April May June July August September October November December".split(
    " ",
  );

/** "2027-01-01" as "January 2027". */
export function monthName(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}

/** Shares are whole hundredths of a percent here, so no float is ever added up. */
export const WHOLE = 10_000;

/** "33.33" as 3333; null when it is not a share above 0% and up to 100% with at most two decimals. */
export function parseShare(text: string): number | null {
  const match = /^(\d{1,3})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  const share =
    Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return share > 0 && share <= WHOLE ? share : null;
}

/** 3333 as "33.33", 7000 as "70". */
export function shareText(share: number): string {
  const rest = share % 100;
  return `${Math.floor(share / 100)}${
    rest ? `.${String(rest).padStart(2, "0").replace(/0$/, "")}` : ""
  }`;
}

/**
 * The amounts of the shares, in paise, adding up to the total: each rounded
 * down, and the paise left over one each to the largest remainders, the first
 * channel first. The database does the same and stores its own; this shows
 * them while a plan is typed. The shares must make 100%.
 */
export function splitAmounts(
  total: number,
  shares: readonly number[],
): number[] {
  const whole = BigInt(WHOLE);
  const exact = shares.map((share) => BigInt(total) * BigInt(share));
  const amounts = exact.map((e) => Number(e / whole));
  const left = total - amounts.reduce((sum, a) => sum + a, 0);
  exact
    .map((e, index) => ({ index, rest: Number(e % whole) }))
    .sort((a, b) => b.rest - a.rest || a.index - b.index)
    .slice(0, left)
    .forEach(({ index }) => (amounts[index] += 1));
  return amounts;
}

export const BUDGET_WORDS: Words = [
  [
    /budget_plans_brand_id_month/,
    "This month already has a plan. Change that one instead.",
  ],
  [/The shares add up to/, "The shares have to add up to exactly 100%."],
  [/Each channel is in the plan once/, "Each channel can be in the plan once."],
  [
    /This plan is already approved/,
    "This plan is already approved. Reload the page to see by whom.",
  ],
  [
    /A budget plan is approved by/,
    "Only the brand's Account Manager or the Digital Marketing Head approves a budget plan.",
  ],
];
