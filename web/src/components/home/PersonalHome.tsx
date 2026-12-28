import { requireMe } from "@/lib/auth/require-me";
import { handoffsAccess } from "@/app/(app)/tasks/_lib/access";
import type { AppRole } from "@/lib/enums";
import { showsUpdateStatusBoard } from "./model";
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
} from "./sections";
import { Slot } from "./Slot";
import { ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";

/** Roles that raise decisions (docs/04 §3 "Decisions": raise). */
const RAISES_DECISIONS: readonly AppRole[] = [
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
];

export function raisesDecisions(role: AppRole): boolean {
  return RAISES_DECISIONS.includes(role);
}

/**
 * The personal home (docs/04 §2: Employee, Sales executive, Sales Ops,
 * Account Manager, HR, Talent, Finance): my tasks today and this week, my
 * daily update and alerts; then what is the role's own (brands and
 * deliverables, leads and follow-ups, joiners and leave, hiring, billing);
 * remarks and meetings; my blockers and handoffs (the roles that open those
 * pages, handoffsAccess) and my KPIs. HR also sees "submitted or missing" for
 * everyone, never what an update says.
 */
export async function PersonalHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const role = ctx.me.role;
  return (
    <div className="flex flex-col gap-9" data-home="personal">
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
      {ROLE_SECTIONS[role].map((id) => (
        <Slot key={id}>
          <TileSection ctx={ctx} id={id} />
        </Slot>
      ))}
      <Slot>
        <TileSection ctx={ctx} id="mine" />
      </Slot>
      {showsUpdateStatusBoard(role) ? (
        <Slot>
          <TeamUpdatesSection ctx={ctx} statusOnly />
        </Slot>
      ) : null}
      {/* HR, Talent and Finance do not open /blockers or /handoffs (P1-T16). */}
      {handoffsAccess(role) ? (
        <div className="grid grid-cols-1 gap-x-5 gap-y-9 lg:grid-cols-2">
          <Slot>
            <BlockersSection ctx={ctx} scope="mine" />
          </Slot>
          <Slot>
            <HandoffsSection ctx={ctx} />
          </Slot>
        </div>
      ) : null}
      {raisesDecisions(role) ? (
        <Slot>
          <DecisionsSection ctx={ctx} who="owner" />
        </Slot>
      ) : null}
      <Slot>
        <HomeKpis ctx={ctx} />
      </Slot>
    </div>
  );
}
