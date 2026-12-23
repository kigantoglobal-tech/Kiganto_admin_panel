import { LayoutDashboard } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { requireMe } from "@/lib/auth/require-me";
import { loadScorecard } from "./kpis/_components/scorecard-data";
import { ScorecardTiles } from "./kpis/_components/ScorecardTiles";

/**
 * Placeholder home inside the app shell, replaced by P1-T19 (the role home
 * router, docs/04 §2). Like every page under (app), it calls requireMe()
 * first: the layout's check does not stop this page from rendering.
 * P1-T10 adds the person's KPI tiles as the Overview, so a KPI's chat is the
 * same here and on the scorecard in Performance (N19).
 */
export default async function HomePage() {
  const me = await requireMe();
  const scorecard = await loadScorecard(me.person.id);
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Home</h1>
      {scorecard && scorecard.tiles.length > 0 ? (
        <section
          aria-labelledby="overview-kpis"
          className="flex flex-col gap-3"
        >
          <h2 id="overview-kpis" className="text-lg font-semibold">
            Your KPIs
          </h2>
          <ScorecardTiles
            scorecard={scorecard}
            pageKey="performance"
            headingLevel={3}
          />
        </section>
      ) : null}
      <EmptyState title="Your home page is on its way" icon={LayoutDashboard}>
        Your tasks, alerts and KPIs will show here. Until then, use the menu or
        search with Ctrl K (⌘K on a Mac) to open a page.
      </EmptyState>
    </div>
  );
}
