import { KpiChip } from "@/components/data/KpiTile";
import { humanizeEnumValue } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { formatKpiValue, targetText } from "@/app/(app)/kpis/_lib/model";
import {
  kpiParts,
  kpiWords,
  periodLine,
  periodsText,
  type ReviewKpi,
  type ReviewKpis as Kpis,
} from "../../_lib/reviews";

const TH = "px-3 py-2 font-medium";
const TD = "px-3 py-2 align-top";

/** The KPI numbers of a review: frozen when it was shared, as they stand now for a draft. */
export function ReviewKpis({ kpis }: { kpis: Kpis }) {
  if (kpis.kpis === null)
    return (
      <p className="text-muted-foreground text-sm">
        No KPI numbers were kept with this review.
      </p>
    );
  if (kpis.kpis.length === 0)
    return (
      <p className="text-muted-foreground text-sm">
        There are no KPIs on this person&apos;s scorecard.
      </p>
    );
  return (
    <>
      <p className="text-muted-foreground max-w-prose text-sm">
        {kpis.live
          ? "As they stand now. They are frozen when the review is shared."
          : `As they were on ${formatDateTime(kpis.taken_at ?? null)}, when the review was shared. The KPI pages may say something else by now.`}
      </p>
      {/* relative: the screen-reader text inside must not widen the page. */}
      <div className="relative overflow-x-auto rounded-xl border">
        <table
          className="w-full text-[13px]"
          aria-label="KPI numbers of the period"
        >
          <thead className="bg-muted/40 text-muted-foreground text-left">
            <tr>
              <th scope="col" className={TH}>
                KPI
              </th>
              <th scope="col" className={TH}>
                Latest in the period
              </th>
              <th scope="col" className={TH}>
                Target
              </th>
              <th scope="col" className={TH}>
                Weight
              </th>
              <th scope="col" className={TH}>
                Whole period
              </th>
            </tr>
          </thead>
          <tbody>
            {kpis.kpis.map((kpi) => (
              <KpiLine key={kpi.code} kpi={kpi} />
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function KpiLine({ kpi }: { kpi: ReviewKpi }) {
  const words = kpiWords(kpi);
  const parts = kpiParts(kpi);
  const periods = periodsText(kpi);
  return (
    <tr className="border-t" data-review-kpi={kpi.code}>
      <th scope="row" className={`${TD} min-w-40 text-left font-normal`}>
        <span className="font-medium">{kpi.name}</span>
        <span className="text-muted-foreground block text-xs">
          {kpi.code}
          {!kpi.hidden && kpi.listed === false ? " · from an earlier role" : ""}
        </span>
      </th>
      <td className={TD}>
        <span
          className={
            words.missing
              ? "text-muted-foreground"
              : "font-semibold tabular-nums"
          }
        >
          {words.value}
        </span>
        {kpi.running ? (
          <span className="block text-xs">still running</span>
        ) : null}
        {words.note ? (
          <span className="block text-xs">{words.note}</span>
        ) : null}
        {parts?.map((p, i) => (
          <span key={i} className="block text-xs">
            {humanizeEnumValue(p.key)}, {humanizeEnumValue(p.by).toLowerCase()}:{" "}
            {formatKpiValue(p.num, p.unit ?? "count")}
          </span>
        ))}
        {words.verdict ? (
          <span className="mt-1 block">
            <KpiChip {...words.verdict} />
          </span>
        ) : null}
      </td>
      <td className={TD}>
        {kpi.hidden
          ? "Not shown to you"
          : targetText({
              target: kpi.target ?? null,
              unit: kpi.unit ?? "",
              direction: kpi.direction ?? "up",
            })}
      </td>
      <td className={TD}>
        {kpi.hidden ? "Not shown to you" : (kpi.weight ?? "No weight")}
      </td>
      <td className={TD}>
        {periods === null ? (
          <span className="text-muted-foreground">
            {kpi.hidden ? "Not shown to you" : "Nothing more to show"}
          </span>
        ) : (
          <details>
            <summary className="text-link w-fit cursor-pointer">
              {periods}
              <span className="sr-only">, {kpi.name}</span>
            </summary>
            <ul className="mt-1 flex flex-col gap-0.5 text-xs">
              {kpi.periods?.map((p) => (
                <li key={p.end}>{periodLine(kpi, p)}</li>
              ))}
            </ul>
          </details>
        )}
      </td>
    </tr>
  );
}
