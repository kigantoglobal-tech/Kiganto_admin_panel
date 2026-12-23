import { ChartColumn } from "lucide-react";
import Link from "next/link";
import { NoAccess } from "@/components/data/NoAccess";
import { PageRemarksBar } from "@/components/threads/PageRemarksBar";
import { requireMe } from "@/lib/auth/require-me";
import { loadScorecard } from "./_components/scorecard-data";
import { ScorecardTiles } from "./_components/ScorecardTiles";

/**
 * Performance: a person's KPI scorecard (docs/09 §3 Performance). Without
 * `?person=` it is the viewer's own. A thin page for the remarks UI
 * (P1-T10, N19, N20); the full Performance page comes later.
 */
export default async function KpisPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const me = await requireMe();
  const params = await searchParams;
  const personId =
    typeof params.person === "string" ? params.person : me.person.id;
  const scorecard = await loadScorecard(personId);
  if (!scorecard) {
    return (
      <NoAccess
        title="You do not have access to this scorecard"
        actions={
          <Link
            href="/kpis"
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Open your own scorecard
          </Link>
        }
      />
    );
  }
  const own = scorecard.person.id === me.person.id;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <h1 className="flex items-center gap-2 text-2xl font-semibold">
          <ChartColumn aria-hidden="true" className="size-6" />
          {own ? "Your scorecard" : `${scorecard.person.name}'s scorecard`}
        </h1>
        <PageRemarksBar pageKey="performance" />
      </div>
      <ScorecardTiles scorecard={scorecard} pageKey="performance" />
    </div>
  );
}
