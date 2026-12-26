import { ChartColumn } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { KpiTile } from "@/components/data/KpiTile";
import type { Scorecard } from "../_lib/model";

/** The KPI tiles of one scorecard (docs/09 §5), on /kpis and on the person's Overview. */
export function ScorecardTiles({
  scorecard,
  pageKey,
  headingLevel = 2,
}: {
  scorecard: Scorecard;
  pageKey: string;
  headingLevel?: 2 | 3;
}) {
  if (scorecard.tiles.length === 0) {
    return (
      <EmptyState
        title="No KPIs on this scorecard yet"
        icon={ChartColumn}
        headingLevel={headingLevel}
      >
        {scorecard.scope.type === "person"
          ? `KPIs show here once they are set for ${scorecard.name}'s role.`
          : `KPIs show here once one is measured for ${scorecard.name}.`}
      </EmptyState>
    );
  }
  return (
    <ul
      className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      aria-label={`KPIs of ${scorecard.name}`}
    >
      {scorecard.tiles.map((row) => (
        <KpiTile
          key={row.code}
          row={row}
          scope={scorecard.scope}
          ownerName={scorecard.name}
          finished={scorecard.finished}
          pageKey={pageKey}
        />
      ))}
    </ul>
  );
}
