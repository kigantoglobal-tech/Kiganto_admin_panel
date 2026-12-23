import Link from "next/link";
import { NoAccess } from "@/components/data/NoAccess";
import { requireMe } from "@/lib/auth/require-me";
import { loadScorecard } from "../_components/scorecard-data";
import { ScorecardTiles } from "../_components/ScorecardTiles";

/**
 * One KPI (FILE_STRUCTURE kpis/[code]): the page a KPI remark's notification
 * opens (threads.record_facts link_path '/kpis/<code>', with ?thread=). It
 * shows the tile on the scorecard of `?person=` or the viewer's own; the
 * remark window opens on top from the link. A thin page for P1-T10.
 */
export default async function KpiPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const [{ code }, query] = await Promise.all([params, searchParams]);
  const personId =
    typeof query.person === "string" ? query.person : me.person.id;
  const scorecard = await loadScorecard(personId);
  const tiles =
    scorecard?.tiles.filter((t) => t.code === decodeURIComponent(code)) ?? [];
  if (!scorecard || tiles.length === 0) {
    return (
      <NoAccess
        title="This KPI is not on a scorecard you can open"
        actions={
          <Link
            href="/kpis"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Open your scorecard
          </Link>
        }
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">
        {tiles[0].name} · {scorecard.person.name}
      </h1>
      <ScorecardTiles
        scorecard={{ ...scorecard, tiles }}
        pageKey="performance"
      />
    </div>
  );
}
