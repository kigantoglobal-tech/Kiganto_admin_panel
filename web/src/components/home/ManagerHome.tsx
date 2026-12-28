import { handoffsAccess, tasksAccess } from "@/app/(app)/tasks/_lib/access";
import { requireMe } from "@/lib/auth/require-me";
import { Departments } from "./Departments";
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
import { Slot } from "./Slot";
import { ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";

/**
 * The manager home (docs/04 §2). First what is the role's own: the
 * departments side by side for the Digital Marketing Head and the Operations
 * Head, the pipeline for the Head of Sales, reviews, quality control and
 * capacity for the Team Lead. Then the team's work (not for the Head of
 * Sales, whose /tasks is My tasks only under D9), updates, blockers and
 * handoffs, and the person's own tasks, update, alerts and KPIs.
 */
export async function ManagerHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const role = ctx.me.role;
  const oversees =
    role === "digital_marketing_head" || role === "operations_head";
  // D9: an "own" role (the Head of Sales) opens only My tasks, so it gets no
  // team work counts it could not open.
  const teamWork = tasksAccess(role) !== "own";
  const handoffs = handoffsAccess(role);
  return (
    <div className="flex flex-col gap-9" data-home="manager">
      {oversees ? (
        <Slot>
          <Departments
            title={
              role === "operations_head"
                ? "Delivery by department"
                : "Agency departments"
            }
          />
        </Slot>
      ) : null}
      {ROLE_SECTIONS[role].map((id) => (
        <Slot key={id}>
          <TileSection ctx={ctx} id={id} />
        </Slot>
      ))}
      {teamWork ? (
        <Slot>
          <TeamWorkSection ctx={ctx} />
        </Slot>
      ) : null}
      <div className="grid grid-cols-1 gap-x-5 gap-y-9 lg:grid-cols-2">
        <Slot>
          <TeamUpdatesSection ctx={ctx} />
        </Slot>
        {handoffs ? (
          <Slot>
            <HandoffsSection ctx={ctx} />
          </Slot>
        ) : null}
      </div>
      {/* The two heads have theirs by age, above. */}
      {handoffs && !oversees ? (
        <Slot>
          <BlockersSection ctx={ctx} scope="all" />
        </Slot>
      ) : null}
      <div className="grid grid-cols-1 gap-x-5 gap-y-9 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Slot>
          <MyTasksSection ctx={ctx} />
        </Slot>
        <div className="flex flex-col gap-9">
          <Slot>
            <MyUpdateSection ctx={ctx} />
          </Slot>
          <Slot>
            <MyAlertsSection ctx={ctx} />
          </Slot>
        </div>
      </div>
      <Slot>
        <TileSection ctx={ctx} id="mine" />
      </Slot>
      <Slot>
        <DecisionsSection ctx={ctx} who="owner" />
      </Slot>
      <Slot>
        <HomeKpis ctx={ctx} />
      </Slot>
    </div>
  );
}
