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
 * daily update, my blockers and handoffs (the roles that open those pages,
 * handoffsAccess), my alerts and my KPIs. HR also
 * sees "submitted or missing" for everyone, never what an update says.
 * Work data only (v1): brands, leads, invoices and people come with their
 * modules.
 */
export async function PersonalHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const role = ctx.me.role;
  return (
    <div className="flex flex-col gap-4" data-home="personal">
      <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <MyTasksSection ctx={ctx} />
        <div className="flex flex-col gap-4">
          <MyUpdateSection ctx={ctx} />
          <MyAlertsSection ctx={ctx} />
        </div>
      </div>
      {showsUpdateStatusBoard(role) ? (
        <TeamUpdatesSection ctx={ctx} statusOnly />
      ) : null}
      {/* HR, Talent and Finance do not open /blockers or /handoffs (P1-T16). */}
      {handoffsAccess(role) ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <BlockersSection ctx={ctx} scope="mine" />
          <HandoffsSection ctx={ctx} />
        </div>
      ) : null}
      {raisesDecisions(role) ? (
        <DecisionsSection ctx={ctx} who="owner" />
      ) : null}
      <HomeKpis ctx={ctx} />
    </div>
  );
}
