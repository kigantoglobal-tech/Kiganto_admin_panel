import { requireMe } from "@/lib/auth/require-me";
import {
  BlockersSection,
  DecisionsSection,
  HandoffsSection,
  type HomeContext,
  HomeKpis,
  MyAlertsSection,
  MyTasksSection,
  MyUpdateSection,
  TeamUpdatesSection,
  TeamWorkSection,
} from "./sections";

/**
 * The manager home (docs/04 §2: Team Lead, Operations Head, Digital
 * Marketing Head, Head of Sales), work data only: my team's work (overdue,
 * reviews waiting), today's updates (submitted or missing), open blockers in
 * my scope and handoffs waiting, then my own tasks, update and alerts.
 * Department boards, ad spend, pipeline and capacity come with their modules.
 */
export async function ManagerHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  return (
    <div className="flex flex-col gap-4" data-home="manager">
      <TeamWorkSection ctx={ctx} />
      <div className="grid gap-4 lg:grid-cols-2">
        <TeamUpdatesSection ctx={ctx} />
        <HandoffsSection ctx={ctx} />
      </div>
      <BlockersSection ctx={ctx} scope="all" />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <MyTasksSection ctx={ctx} />
        <div className="flex flex-col gap-4">
          <MyUpdateSection ctx={ctx} />
          <MyAlertsSection ctx={ctx} />
        </div>
      </div>
      <DecisionsSection ctx={ctx} who="owner" />
      <HomeKpis ctx={ctx} />
    </div>
  );
}
