import { addDays } from "@/app/(app)/updates/_lib/dates";
import { BarChart } from "@/components/data/BarChart";
import { formatRupees, formatRupeesCompact } from "@/lib/format";
import type { Day } from "../_lib/data";
import { inMoney, type Now, spendDays } from "../_lib/today";

const DAYS = 14;

export const chartFrom = (today: string): string => addDays(today, 1 - DAYS);

/**
 * Spend of one account, or of a brand's accounts together, on the last 14
 * days (P:1339). Today is still running. A day that was not read is a gap
 * with its reason, never a 0; the cap is a dashed line when every account has
 * one.
 */
export function SpendChart({
  rows,
  days,
  today,
}: {
  rows: readonly Now[];
  /** null: could not be loaded. */
  days: readonly Day[] | null;
  today: string;
}) {
  const mine = inMoney(rows);
  if (mine.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        Money that is not in rupees is not converted, so it is not drawn.
      </p>
    );
  if (days === null)
    return (
      <p className="text-muted-foreground text-sm">
        The spend of the last days could not be loaded. Try again in a moment.
      </p>
    );
  const caps = mine.flatMap((row) => row.account.daily_cap ?? []);
  const bars = spendDays(
    mine,
    days,
    Array.from({ length: DAYS }, (_, i) => addDays(chartFrom(today), i)),
  );
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <BarChart
        label={`Spend, last ${DAYS} days`}
        heads={["Day", "Spend"]}
        bars={bars.map((day) => ({
          key: day.date,
          label: day.label,
          short: day.date === today ? "Today" : undefined,
          value: day.value,
          missing: day.missing,
          now: day.date === today,
        }))}
        format={(paise) => formatRupees(paise, { paise: "never" })}
        short={(paise) => formatRupeesCompact(paise)}
        limit={
          caps.length === mine.length
            ? {
                label: mine.length === 1 ? "Daily cap" : "Daily caps together",
                value: caps.reduce((a, b) => a + b, 0),
              }
            : null
        }
      />
      {mine.length < rows.length ? (
        <p className="text-muted-foreground text-xs">
          Without {rows.length - mine.length} of {rows.length} accounts: money
          that is not in rupees is not converted.
        </p>
      ) : null}
    </div>
  );
}
