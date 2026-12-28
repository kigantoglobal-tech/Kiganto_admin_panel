import { StackedBarChart } from "@/components/data/BarChart";
import { requireMe } from "@/lib/auth/require-me";
import { formatRupees, formatRupeesCompact } from "@/lib/format";
import { BRANCHES, shortName } from "@/lib/units";
import { type FeeMonth, loadFeeMonths } from "./data";
import { plural } from "./model";
import { HomeSection, NotLoaded } from "./parts";

const MONTH = new Intl.DateTimeFormat("en-GB", {
  month: "long",
  year: "numeric",
  timeZone: "UTC",
});

/**
 * What a branch's fees of a month are in the chart: nothing ran, so ₹0; fees
 * without any amount recorded, so not known (G-10).
 */
const amountOf = (row: FeeMonth | undefined): number | null =>
  !row ? null : row.fees === 0 ? 0 : row.amount;

/** The rows of the database as columns: one for each month, also one without a number. */
export function feeColumns(rows: readonly FeeMonth[]) {
  const months = [...new Set(rows.map((row) => row.month))].sort();
  return months.map((month, at) => {
    const own = rows.filter((row) => row.month === month);
    const label = MONTH.format(new Date(`${month}T00:00:00Z`));
    return {
      key: month,
      label,
      short: label.slice(0, 3),
      now: at === months.length - 1,
      parts: own.some((row) => row.known)
        ? Object.fromEntries(
            BRANCHES.map(({ code }) => [
              code,
              amountOf(own.find((row) => row.unit_code === code)),
            ]),
          )
        : null,
    };
  });
}

/** Under the chart: how the numbers are made, and what is not in them. */
export function feeNotes(rows: readonly FeeMonth[]): string[] {
  const last = rows.reduce((a, row) => (row.month > a ? row.month : a), "");
  const now = rows.filter((row) => row.month === last);
  const missing = now.reduce((sum, row) => sum + row.missing, 0);
  const apart = now.find((row) => row.unit_code === "other")?.amount ?? null;
  return [
    "Monthly fees of the contracts that ran on the last day of each month, this month today, at today's fees. These are not invoices.",
    ...(missing > 0
      ? [`${plural(missing, "fee")} of this month without an amount.`]
      : []),
    ...(apart
      ? [
          `${formatRupees(apart)} a month is not split by branch and is not in the columns.`,
        ]
      : []),
    ...(rows.some((row) => row.known && row.before_panel)
      ? [
          "Months before the panel was opened may lack contracts that had ended by then.",
        ]
      : []),
  ];
}

/** Monthly fees by branch, the last months as columns (P:1286). The Founder's and the Business Head's only. */
export async function RevenueChart() {
  await requireMe();
  const rows = await loadFeeMonths(6);
  if (rows?.length === 0) return null;
  const bars = rows ? feeColumns(rows) : [];
  const last = bars.at(-1)?.parts;
  return (
    <HomeSection
      id="fees"
      title="Monthly fees by branch, last six months"
      className="h-full [&>*:last-child]:grow"
    >
      {!rows ? (
        <NotLoaded what="The monthly fees" />
      ) : (
        <>
          <StackedBarChart
            label="Monthly fees by branch"
            heads={["Month", "Total"]}
            series={BRANCHES.map(({ code }) => {
              const fee = last?.[code] ?? null;
              return {
                key: code,
                label: shortName(code),
                colour: code,
                note:
                  fee === null
                    ? "not known"
                    : `${formatRupeesCompact(fee)} a month`,
              };
            })}
            bars={bars}
            format={(value) => formatRupees(value)}
            short={(value) => formatRupeesCompact(value)}
          />
          <p className="text-muted-foreground mt-auto text-[13px]">
            {feeNotes(rows).join(" ")}
          </p>
        </>
      )}
    </HomeSection>
  );
}
