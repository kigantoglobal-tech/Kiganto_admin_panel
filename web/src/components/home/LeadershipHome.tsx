import { handoffsAccess, tasksAccess } from "@/app/(app)/tasks/_lib/access";
import { requireMe } from "@/lib/auth/require-me";
import {
  BlockersSection,
  DecisionsSection,
  HandoffsSection,
  type HomeContext,
  HomeKpis,
  MyAlertsSection,
  MyTasksSection,
  TeamUpdatesSection,
  TeamWorkSection,
} from "./sections";
import { UnitGrid, UnitScorecardsPlaceholder } from "./UnitGrid";

/**
 * The Founder and Business Head home (docs/04 §2): the symmetric four-unit
 * grid, then what needs attention (decisions waiting for me, my alerts,
 * overdue work and reviews across the company, blockers, handoffs, today's
 * updates), then my own tasks and KPIs. The unit KPI scorecards are P4's.
 * Founder and Business Head are exempt from daily updates (Q-12), so there
 * is no "today's update" card here.
 */
export async function LeadershipHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const role = ctx.me.role;
  // The Founder ("read") and the Business Head ("work") both keep these; the
  // checks only matter if a Portal Admin points another role at this layout.
  const teamWork = tasksAccess(role) !== "own";
  const handoffs = handoffsAccess(role);
  return (
    <div className="flex flex-col gap-4" data-home="leadership">
      <UnitGrid ctx={ctx} />
      <div className="grid gap-4 lg:grid-cols-2">
        <DecisionsSection ctx={ctx} who="decider" />
        <MyAlertsSection ctx={ctx} />
      </div>
      {teamWork ? (
        <TeamWorkSection ctx={ctx} title="Work across the company" />
      ) : null}
      {handoffs ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <BlockersSection ctx={ctx} scope="all" />
          <HandoffsSection ctx={ctx} />
        </div>
      ) : null}
      <TeamUpdatesSection ctx={ctx} />
      <MyTasksSection ctx={ctx} />
      <UnitScorecardsPlaceholder />
      <HomeKpis ctx={ctx} />
    </div>
  );
}
