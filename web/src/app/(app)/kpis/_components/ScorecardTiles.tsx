import { ChartColumn } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { KpiTile } from "@/components/data/KpiTile";
import { humanizeEnumValue, roleLabel } from "@/lib/enums";
import { cn } from "@/lib/utils";
import type { KpiRow, Scorecard } from "../_lib/model";

/**
 * The KPI tiles of one scorecard (docs/09 §5), on /kpis and on the person's
 * Overview. `groups`: the KPIs of the role and those of the department each
 * under a heading of their own ("Team Lead scorecard", "SEO department KPIs").
 */
export function ScorecardTiles({
  scorecard,
  pageKey,
  headingLevel = 2,
  groups = false,
}: {
  scorecard: Scorecard;
  pageKey: string;
  headingLevel?: 2 | 3 | 4;
  groups?: boolean;
}) {
  const name = scorecard.name;
  if (scorecard.tiles.length === 0) {
    return (
      <EmptyState
        title="No KPIs on this scorecard yet"
        icon={ChartColumn}
        headingLevel={headingLevel === 4 ? 3 : headingLevel}
      >
        {scorecard.scope.type === "person"
          ? `KPIs show here once they are set for ${name}'s role.`
          : `KPIs show here once one is measured for ${name}.`}
      </EmptyState>
    );
  }
  const Heading = `h${headingLevel}` as const;
  const parts = groups ? groupsOf(scorecard.tiles) : [];
  if (parts.length === 0)
    return (
      <Tiles
        rows={scorecard.tiles}
        label={`KPIs of ${name}`}
        scorecard={scorecard}
        pageKey={pageKey}
      />
    );
  return (
    <div className="flex min-w-0 flex-col gap-5">
      {parts.map((part) => (
        <div key={part.title} className="flex min-w-0 flex-col gap-2.5">
          <Heading className="text-base font-semibold">{part.title}</Heading>
          <Tiles
            rows={part.rows}
            label={`${part.title} of ${name}`}
            scorecard={scorecard}
            pageKey={pageKey}
          />
        </div>
      ))}
    </div>
  );
}

/** In the order of the scorecard: the role, the department, what was measured in an earlier role. */
export function groupsOf(
  tiles: readonly KpiRow[],
): { title: string; rows: KpiRow[] }[] {
  const parts = new Map<string, KpiRow[]>();
  for (const row of tiles) {
    const title =
      row.source === "earlier"
        ? "From an earlier role"
        : row.department_code
          ? `${humanizeEnumValue(row.department_code)} department KPIs`
          : row.role
            ? `${roleLabel(row.role)} scorecard`
            : "Scorecard";
    parts.set(title, [...(parts.get(title) ?? []), row]);
  }
  return [...parts].map(([title, rows]) => ({ title, rows }));
}

function Tiles({
  rows,
  label,
  scorecard,
  pageKey,
}: {
  rows: readonly KpiRow[];
  label: string;
  scorecard: Scorecard;
  pageKey: string;
}) {
  const shown = rows.filter((row) => !row.hidden);
  const agreed = shown.filter((row) => row.target !== null).length;
  return (
    <ul
      aria-label={label}
      className={cn(
        "grid auto-rows-fr grid-cols-1 gap-3 min-[560px]:grid-cols-2",
        // Four beside each other when that leaves no gap, as in the design.
        (rows.length + 1) % 4 === 0
          ? "min-[1100px]:grid-cols-4"
          : "min-[1100px]:grid-cols-3",
      )}
    >
      {rows.map((row) => (
        <KpiTile
          key={row.code}
          row={row}
          scope={scorecard.scope}
          ownerName={scorecard.name}
          finished={scorecard.finished}
          pageKey={pageKey}
        />
      ))}
      {shown.length > 0 ? (
        <li
          data-kpi-targets=""
          className="flex min-w-0 flex-col gap-2 rounded-xl border border-dashed p-4"
        >
          <span className="flex items-start justify-between gap-2">
            <span className="text-soft min-h-10 text-[13px] leading-5 font-medium">
              Targets agreed
            </span>
            <span className="text-muted-foreground rounded-full border px-2 text-[11px] leading-[18px]">
              Setup
            </span>
          </span>
          <span className="flex min-h-11 items-center text-[30px] leading-none font-semibold tracking-[-1px] tabular-nums">
            {agreed} of {shown.length}
          </span>
          <span className="text-muted-foreground mt-auto text-xs">
            {agreed < shown.length
              ? "Set once baselines are confirmed"
              : "Every KPI has one"}
          </span>
        </li>
      ) : null}
    </ul>
  );
}
