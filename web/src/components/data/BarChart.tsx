import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import { ScrollRegion } from "./ScrollRegion";

/**
 * Bar charts in plain HTML, no chart library. The axis always starts at 0. A
 * place without a number is a gap with a dash and its reason in words, never a
 * 0 (G-10); a real 0 is a thin line on the axis. The same numbers are in a
 * table under "Show as a table", for the keyboard and for screen readers; a
 * bar says its number on hover as well.
 *
 * Up to seven bars carry their name and number under them; more than that have
 * an axis instead, and the first and the last name.
 */
interface Place {
  key: string;
  /** In full, as the table shows it: "Sat 26 Dec". */
  label: string;
  /** Under the bar, where there is little room: "26", "Dec", "Today". */
  short?: string;
  /** Why there is no number: "Not read". Without it, "No data". */
  missing?: string;
  /** Still running, so the number can grow: today, this month. */
  now?: boolean;
}

export interface ChartBar extends Place {
  /** null: there is no number. Never pass 0 for that. */
  value: number | null;
}

export interface StackedBar extends Place {
  /** By key of the series. A part that is null or left out is not known; null for all of them: no number at all. */
  parts: Readonly<Record<string, number | null>> | null;
}

/**
 * The colours of the four branches, by the code of the unit: the hues of the
 * menu, in steps that any two of them stay apart for colour-blind readers too
 * and are 3:1 or more on a card (measured in P5-A0-build.md; the menu's own
 * steps do not, side by side).
 */
const BRANCH_FILL = {
  agency: "bg-[#2f5bff] dark:bg-[#4a6cf5]",
  studio: "bg-[#d64a7c]",
  ai_studio: "bg-[#d6781c] dark:bg-[#d98511]",
  tech: "bg-[#176325] dark:bg-[#1d7a35]",
} as const;

export interface ChartSeries {
  key: string;
  /** The name in the legend and in the head of the table. */
  label: string;
  colour: keyof typeof BRANCH_FILL;
  /** After the name in the legend, e.g. "₹4,20,000 a month". */
  note?: string;
}

interface Common {
  /** What is drawn, e.g. "Spend, last 14 days". Names the picture and the table; the page writes its own heading. */
  label: string;
  /** The heads of the table: what one bar is, and what its number is: ["Day", "Spend"]. */
  heads: readonly [string, string];
  /** The number in full, for the table: (v) => formatRupees(v). */
  format: (value: number) => string;
  /** The number where there is little room. Without it, `format`. */
  short?: (value: number) => string;
  /** A dashed line across, such as the daily cap. */
  limit?: { label: string; value: number } | null;
  className?: string;
}

/** One number a bar. */
export function BarChart({
  bars,
  ...common
}: Common & { bars: readonly ChartBar[] }) {
  return (
    <Chart
      {...common}
      series={null}
      columns={bars.map(({ value, ...place }) => ({
        ...place,
        total: value,
        parts: null,
        without: [],
      }))}
    />
  );
}

/** Several parts on top of each other; the bar is their sum. */
export function StackedBarChart({
  bars,
  series,
  ...common
}: Common & {
  bars: readonly StackedBar[];
  /** From the bottom to the top. */
  series: readonly ChartSeries[];
}) {
  return (
    <Chart
      {...common}
      series={series}
      columns={bars.map(({ parts, ...place }) => {
        const values = series.map((s) => parts?.[s.key] ?? null);
        const known = values.filter((v) => v !== null);
        return {
          ...place,
          total: known.length === 0 ? null : known.reduce((a, b) => a + b, 0),
          parts: values,
          without:
            known.length === 0
              ? []
              : series.filter((_, i) => values[i] === null).map((s) => s.label),
        };
      })}
    />
  );
}

interface Column extends Place {
  total: number | null;
  /** In the order of the series; null for a chart of one number. */
  parts: readonly (number | null)[] | null;
  /** The parts that are not known, so the sum is without them. */
  without: readonly string[];
}

/** Round steps from 0 to at least `highest`, at most five; whole numbers get whole steps. */
export function steps(highest: number, whole: boolean): number[] {
  if (highest <= 0) return [0];
  const raw = highest / 4;
  const power = 10 ** Math.floor(Math.log10(raw));
  const nice = ([1, 2, 5].find((m) => m * power >= raw) ?? 10) * power;
  const step = whole ? Math.max(1, Math.round(nice)) : nice;
  const count = Math.ceil(highest / step - 1e-9);
  return Array.from({ length: count + 1 }, (_, i) =>
    Number((i * step).toPrecision(12)),
  );
}

const reason = (column: Column) => column.missing ?? "No data";
const soFar = (column: Column) => (column.now ? ", so far" : "");

function Chart({
  label,
  heads,
  format,
  short = format,
  limit = null,
  columns,
  series,
  className,
}: Common & {
  columns: readonly Column[];
  series: readonly ChartSeries[] | null;
}) {
  const known = columns.filter((c) => c.total !== null);
  const below = columns.some((c) =>
    [c.total, ...(c.parts ?? [])].some((v) => v !== null && v < 0),
  );
  const drawn = known.length > 0 && !below;
  return (
    <figure
      data-bar-chart=""
      className={cn("flex min-w-0 flex-col gap-3", className)}
    >
      {drawn ? (
        <Drawing
          {...{ label, format, short, limit, columns, series }}
          known={known}
        />
      ) : (
        <p className="text-muted-foreground text-sm">
          {below
            ? "Some of these numbers are below zero, which this chart does not draw. The table has all of them."
            : "There is no number to draw yet."}
        </p>
      )}
      {columns.length > 0 ? (
        <details open={below} className="text-sm">
          <summary className="text-link w-fit cursor-pointer py-1 text-[13px] font-medium">
            Show as a table<span className="sr-only">: {label}</span>
          </summary>
          <Numbers {...{ label, heads, format, limit, columns, series }} />
        </details>
      ) : null}
    </figure>
  );
}

function Drawing({
  label,
  format,
  short,
  limit,
  columns,
  known,
  series,
}: {
  label: string;
  format: (value: number) => string;
  short: (value: number) => string;
  limit: { label: string; value: number } | null;
  columns: readonly Column[];
  known: readonly Column[];
  series: readonly ChartSeries[] | null;
}) {
  const totals = known.map((c) => c.total!);
  const most = Math.max(...totals, limit?.value ?? 0);
  const ticks = steps(
    most,
    [...totals, limit?.value ?? 0].every(Number.isInteger),
  );
  const top = ticks.at(-1) || 1;
  const height = (value: number) => `${(value / top) * 100}%`;
  const dense = columns.length > 7;
  const highest = known.find((c) => c.total === Math.max(...totals))!;
  const latest = known.at(-1)!;
  const said = (c: Column) => `${c.label}${soFar(c)}, ${format(c.total!)}`;
  const highestText = `Highest: ${said(highest)}`;
  const marked = columns.some((c) => c.now);

  const summary = [
    label,
    `${known.length} of ${columns.length} have a number`,
    highestText,
    `Latest: ${said(latest)}`,
    ...(limit ? [`${limit.label}: ${format(limit.value)}`] : []),
    "The table has every number",
  ].join(". ");

  return (
    <>
      <div role="img" aria-label={`${summary}.`} className="flex gap-2 pt-2">
        {dense ? (
          <div
            data-axis=""
            className={cn(
              "text-muted-foreground flex h-40 flex-col text-right text-xs tabular-nums",
              ticks.length > 1 ? "justify-between" : "justify-end",
            )}
          >
            {ticks.toReversed().map((tick) => (
              <span key={tick} className="flex h-0 items-center justify-end">
                {short(tick)}
              </span>
            ))}
          </div>
        ) : null}
        <div className="relative min-w-0 flex-1">
          <div
            className={cn(
              "pointer-events-none absolute inset-x-0 top-0 flex h-40 flex-col",
              dense && ticks.length > 1 ? "justify-between" : "justify-end",
            )}
          >
            {(dense ? ticks.toReversed() : [0]).map((tick) => (
              <span
                key={tick}
                className={cn(
                  "h-0 border-t",
                  tick === 0 ? "border-input" : "border-border",
                )}
              />
            ))}
          </div>
          <div
            className={cn(
              "relative flex",
              series && !dense ? "gap-1.5 sm:gap-3" : "gap-0.5",
            )}
          >
            {columns.map((c) => (
              <div
                key={c.key}
                data-bar={c.key}
                data-value={c.total ?? "none"}
                title={hoverText(c, format, series)}
                className="hover:bg-muted flex min-w-0 flex-1 flex-col items-center rounded-sm"
              >
                <div className="flex h-40 w-full items-end justify-center">
                  {c.total === null ? (
                    <span className="text-muted-foreground pb-1 text-xs">
                      –
                    </span>
                  ) : c.parts && c.total > 0 ? (
                    <div
                      data-height=""
                      className={cn(
                        "flex min-h-0.5 w-full flex-col-reverse gap-0.5",
                        dense ? "max-w-6" : "max-w-24",
                      )}
                      style={{ height: height(c.total) }}
                    >
                      {c.parts.map((part, i) =>
                        part ? (
                          <span
                            key={series![i].key}
                            data-part={series![i].key}
                            className={cn(
                              "forced-color-adjust-none last:rounded-t-sm",
                              BRANCH_FILL[series![i].colour],
                            )}
                            // Of 100, because parts that add up to less than 1 would not fill the bar.
                            style={{ flex: `${(part / c.total!) * 100} 1 0` }}
                          />
                        ) : null,
                      )}
                    </div>
                  ) : (
                    <div
                      data-height=""
                      className={cn(
                        "min-h-0.5 w-full rounded-t-sm forced-color-adjust-none",
                        dense ? "max-w-6" : "max-w-12",
                        marked && !c.now ? "bg-tertiary/80" : "bg-primary",
                      )}
                      style={{ height: height(c.total) }}
                    />
                  )}
                </div>
                {dense ? null : (
                  <div className="text-muted-foreground w-full pt-1.5 text-center text-xs">
                    {c.short ?? c.label}
                    <span
                      className={cn(
                        "block",
                        c.total !== null && "text-foreground font-medium",
                      )}
                    >
                      {c.total === null
                        ? reason(c)
                        : `${short(c.total)}${c.without.length > 0 ? "*" : ""}`}
                    </span>
                    {c.now && c.total !== null ? (
                      <span className="block">so far</span>
                    ) : null}
                  </div>
                )}
              </div>
            ))}
          </div>
          {limit ? (
            <div className="pointer-events-none absolute inset-x-0 top-0 h-40">
              <span
                data-limit=""
                className="border-foreground/70 absolute inset-x-0 border-t-[1.5px] border-dashed"
                style={{ bottom: height(limit.value) }}
              />
            </div>
          ) : null}
          {dense ? (
            <div className="text-muted-foreground flex justify-between gap-2 pt-1.5 text-xs">
              <span>{columns[0].short ?? columns[0].label}</span>
              <span>{columns.at(-1)!.short ?? columns.at(-1)!.label}</span>
            </div>
          ) : null}
        </div>
      </div>
      <figcaption className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-[13px]">
        {series?.map((s) => (
          <Key
            key={s.key}
            mark={
              <span
                className={cn(
                  "size-2.5 rounded-[2px] forced-color-adjust-none",
                  BRANCH_FILL[s.colour],
                )}
              />
            }
          >
            {s.label}
            {s.note ? ` ${s.note}` : null}
          </Key>
        ))}
        {dense ? <span>{highestText}</span> : null}
        {dense
          ? known
              .filter((c) => c.now)
              .map((c) => (
                <Key
                  key={c.key}
                  mark={
                    series ? null : (
                      <span className="bg-primary size-2.5 rounded-[2px] forced-color-adjust-none" />
                    )
                  }
                >
                  {said(c)}
                </Key>
              ))
          : null}
        {limit ? (
          <Key
            mark={
              <span className="border-foreground/70 w-4 border-t-[1.5px] border-dashed" />
            }
          >
            {limit.label} {format(limit.value)}
          </Key>
        ) : null}
        {dense
          ? gaps(columns).map((text) => (
              <Key key={text} mark={<span>–</span>}>
                {text}
              </Key>
            ))
          : null}
        {known.some((c) => c.without.length > 0) ? (
          <span>
            {dense ? null : "* "}Some sums leave out a part that is not known.
            The table says which.
          </span>
        ) : null}
      </figcaption>
    </>
  );
}

function Key({ mark, children }: { mark: ReactNode; children: ReactNode }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      {mark ? (
        <span aria-hidden="true" className="flex shrink-0 items-center">
          {mark}
        </span>
      ) : null}
      <span className="min-w-0">{children}</span>
    </span>
  );
}

/** The places without a number, by reason: named up to three, counted above that. */
function gaps(columns: readonly Column[]): string[] {
  const by = new Map<string, string[]>();
  for (const c of columns)
    if (c.total === null)
      by.set(reason(c), [...(by.get(reason(c)) ?? []), c.label]);
  return [...by].map(
    ([why, names]) =>
      `${why}: ${names.length <= 3 ? names.join("; ") : `${names.length} of ${columns.length}`}`,
  );
}

function hoverText(
  c: Column,
  format: (value: number) => string,
  series: readonly ChartSeries[] | null,
): string {
  if (c.total === null) return `${c.label}: ${reason(c)}`;
  const first = `${c.label}${soFar(c)}: ${format(c.total)}`;
  if (!series || !c.parts) return first;
  const parts = c.parts.map((part, i) => {
    const text = part === null ? reason(c) : format(part);
    return `${series[i].label}: ${text}`;
  });
  return [first, ...parts].join("\n");
}

function Numbers({
  label,
  heads,
  format,
  limit,
  columns,
  series,
}: {
  label: string;
  heads: readonly [string, string];
  format: (value: number) => string;
  limit: { label: string; value: number } | null;
  columns: readonly Column[];
  series: readonly ChartSeries[] | null;
}) {
  const head = "px-3 py-2 font-medium";
  const number = "px-3 py-1.5 text-right tabular-nums";
  return (
    <ScrollRegion label={`${label}, table`} className="mt-2">
      <table className="w-full text-sm" aria-label={label}>
        <thead className="text-muted-foreground border-b text-xs">
          <tr>
            <th scope="col" className={cn(head, "text-left")}>
              {heads[0]}
            </th>
            {series?.map((s) => (
              <th key={s.key} scope="col" className={cn(head, "text-right")}>
                {s.label}
              </th>
            ))}
            <th scope="col" className={cn(head, "text-right")}>
              {heads[1]}
            </th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {columns.map((c) => (
            <tr key={c.key}>
              <th scope="row" className="px-3 py-1.5 text-left font-normal">
                {c.label}
                {soFar(c)}
              </th>
              {c.parts?.map((part, i) => (
                <td key={series![i].key} className={number}>
                  {part === null ? reason(c) : format(part)}
                </td>
              ))}
              <td className={number}>
                {c.total === null
                  ? reason(c)
                  : `${format(c.total)}${c.without.length > 0 ? `, without ${c.without.join(" and ")}` : ""}`}
              </td>
            </tr>
          ))}
        </tbody>
        {limit ? (
          <tfoot className="border-t">
            <tr>
              <th
                scope="row"
                colSpan={1 + (series?.length ?? 0)}
                className="px-3 py-1.5 text-left font-medium"
              >
                {limit.label}
              </th>
              <td className={number}>{format(limit.value)}</td>
            </tr>
          </tfoot>
        ) : null}
      </table>
    </ScrollRegion>
  );
}
