import { requireMe } from "@/lib/auth/require-me";
import {
  type HomeContext,
  HomeKpis,
  MyAlertsSection,
  MyTasksSection,
  TeamUpdatesSection,
} from "./sections";
import { Slot } from "./Slot";
import { ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";
import { UnitGrid } from "./UnitGrid";

/**
 * The Founder and Business Head home (docs/04 §2): the four units with their
 * KPIs, health, alerts, overdue work, pipeline and fees; what waits for a
 * decision; what changed in the last 7 days; the work across the company and
 * the decisions that are late; then their own work and KPIs. Each section
 * loads on its own with one call. Both are exempt from daily updates (Q-12),
 * so there is no "today's update" card here.
 */
export async function LeadershipHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  return (
    <div className="flex flex-col gap-9" data-home="leadership">
      <Slot>
        <UnitGrid ctx={ctx} />
      </Slot>
      {/* The database answers only the tiles of the person's role, so a role pointed at this layout gets no more. */}
      {ROLE_SECTIONS[ctx.me.role].map((id) => (
        <Slot key={id}>
          <TileSection ctx={ctx} id={id} />
        </Slot>
      ))}
      <Slot>
        <TeamUpdatesSection ctx={ctx} />
      </Slot>
      <div className="grid grid-cols-1 gap-x-5 gap-y-9 lg:grid-cols-2">
        <Slot>
          <MyAlertsSection ctx={ctx} />
        </Slot>
        <Slot>
          <TileSection ctx={ctx} id="mine" />
        </Slot>
      </div>
      <Slot>
        <MyTasksSection ctx={ctx} />
      </Slot>
      <Slot>
        <HomeKpis ctx={ctx} />
      </Slot>
    </div>
  );
}
