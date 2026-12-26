import {
  formatKpiValue,
  linePath,
  measuredText,
  type PastPeriod,
  periodText,
} from "../_lib/model";

/**
 * The last periods of a KPI (docs/02 F19 step 4): a line, and beside it the
 * same numbers as a table, which is what a screen reader reads. A period
 * without a number is a gap in the line, never a 0 (G-10); a hollow dot is a
 * number from incomplete data; the dashed line is the target. Each dot has its
 * period and value as a tooltip. Drawn by hand: no chart library.
 */
export function KpiTrend({
  name,
  unit,
  past,
}: {
  name: string;
  unit: string;
  past: readonly PastPeriod[];
}) {
  const numbers = past.flatMap((p) => [
    ...(p.value === null ? [] : [p.value]),
    ...(p.target === null ? [] : [p.target]),
  ]);
  const known = past.filter((p) => p.value !== null);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {known.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {past.some((p) => p.split)
            ? "These are several numbers of different kinds, so there is no one line to draw."
            : "There is no number to draw yet. The table shows what was measured."}
        </p>
      ) : (
        <Chart name={name} unit={unit} past={past} numbers={numbers} />
      )}
      <div
        role="region"
        aria-label={`Periods of ${name}`}
        tabIndex={0}
        className="focus-visible:ring-ring/50 relative overflow-x-auto rounded-xl border outline-none focus-visible:ring-3"
      >
        <table
          className="w-full text-[13px]"
          aria-label={`${name}, period by period, newest first`}
        >
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Period
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Value
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                Target
              </th>
            </tr>
          </thead>
          <tbody>
            {[...past].reverse().map((p) => (
              <tr key={p.start} className="border-t">
                <td className="px-3 py-1.5">{periodText(p.start, p.end)}</td>
                <td className="px-3 py-1.5 tabular-nums">{valueOf(p, unit)}</td>
                <td className="px-3 py-1.5 tabular-nums">
                  {p.target === null ? "None" : formatKpiValue(p.target, unit)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function valueOf(p: PastPeriod, unit: string): string {
  const mark = p.failed
    ? "could not be calculated"
    : p.complete
      ? null
      : "data incomplete";
  if (p.value === null)
    return mark
      ? mark[0].toUpperCase() + mark.slice(1)
      : p.split
        ? "Several numbers"
        : "Nothing due";
  const text = measuredText(p.value, unit, p.num, p.den);
  return mark ? `${text}, ${mark}` : text;
}

const W = 400;
const H = 190;
/** The number stays inside the picture: right of a dot near the left edge, else left of it. */
function labelAnchor(x: number, periods: number): "start" | "middle" | "end" {
  if (periods === 1) return "middle";
  return x < W / 3 ? "start" : "end";
}

const PAD = { left: 12, right: 16, top: 24, bottom: 28 };

function Chart({
  name,
  unit,
  past,
  numbers,
}: {
  name: string;
  unit: string;
  past: readonly PastPeriod[];
  numbers: readonly number[];
}) {
  // From 0, so that a small change does not look like a big one.
  const top = Math.max(...numbers, 0) || 1;
  const step =
    past.length > 1 ? (W - PAD.left - PAD.right) / (past.length - 1) : 0;
  const x = (i: number) => (past.length > 1 ? PAD.left + i * step : W / 2);
  const y = (v: number) =>
    H - PAD.bottom - (v / top) * (H - PAD.top - PAD.bottom);
  const path = (pick: (p: PastPeriod) => number | null) =>
    linePath(past, pick, x, y);
  const lastValue = past.findLastIndex((p) => p.value !== null);
  const lastTarget = past.findLastIndex((p) => p.target !== null);
  const last = past[lastValue];
  const target = lastTarget < 0 ? null : past[lastTarget].target;
  return (
    <figure className="bg-card flex flex-col gap-2 rounded-xl border p-3">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`${name}: ${past.length} ${past.length === 1 ? "period" : "periods"}, the latest number is ${valueOf(last, unit)}. The table has every number.`}
        className="h-auto w-full max-w-xl"
      >
        <line
          x1={PAD.left}
          x2={W - PAD.right}
          y1={H - PAD.bottom}
          y2={H - PAD.bottom}
          className="stroke-border"
        />
        <path
          d={path((p) => p.target)}
          fill="none"
          strokeWidth={1.5}
          strokeDasharray="5 4"
          className="stroke-muted-foreground"
        />
        {past.map((p, i) =>
          // A target of one period alone is a point, which a line does not show.
          p.target === null ? null : (
            <line
              key={p.start}
              x1={x(i) - 8}
              x2={x(i) + 8}
              y1={y(p.target)}
              y2={y(p.target)}
              strokeWidth={1.5}
              className="stroke-muted-foreground"
            />
          ),
        )}
        <path
          d={path((p) => p.value)}
          fill="none"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="stroke-primary"
        />
        {past.map((p, i) =>
          p.value === null ? null : (
            <g key={p.start}>
              <circle
                cx={x(i)}
                cy={y(p.value)}
                r={4}
                strokeWidth={2}
                className={
                  p.complete && !p.failed
                    ? "fill-primary stroke-primary"
                    : "fill-card stroke-primary"
                }
              />
              <circle cx={x(i)} cy={y(p.value)} r={12} fill="transparent">
                <title>{`${periodText(p.start, p.end)}: ${valueOf(p, unit)}`}</title>
              </circle>
            </g>
          ),
        )}
        <text
          x={Math.min(x(lastValue), W - PAD.right)}
          y={y(last.value!) - 10}
          textAnchor={labelAnchor(x(lastValue), past.length)}
          className="fill-foreground text-[14px] font-semibold"
        >
          {formatKpiValue(last.value!, unit)}
        </text>
        <text
          x={PAD.left}
          y={H - 8}
          className="fill-muted-foreground text-[13px]"
        >
          {periodText(past[0].start, past[0].start)}
        </text>
        {past.length > 1 ? (
          <text
            x={W - PAD.right}
            y={H - 8}
            textAnchor="end"
            className="fill-muted-foreground text-[13px]"
          >
            {periodText(past.at(-1)!.end, past.at(-1)!.end)}
          </text>
        ) : null}
      </svg>
      <figcaption className="text-muted-foreground text-xs">
        {target === null
          ? "No target was set in these periods."
          : `The dashed line is the target, ${formatKpiValue(target, unit)} in the period ${periodText(past[lastTarget].start, past[lastTarget].end)}.`}{" "}
        A hollow dot is a number from incomplete data.
      </figcaption>
    </figure>
  );
}
