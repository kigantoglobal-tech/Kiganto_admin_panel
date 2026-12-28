import { Cols } from "@/components/data/Cols";
import { LatestChanges } from "@/components/live/LatestChanges";
import { requireMe } from "@/lib/auth/require-me";
import {
  AlertsSection,
  BrandsSection,
  CallsSection,
  MeetingsSection,
  ScorecardSection,
  WorkSection,
} from "./Blocks";
import { CrossSell } from "./CrossSell";
import { DecisionCards } from "./DecisionCards";
import { DepartmentGaps } from "./DepartmentTable";
import type { HomeContext, HomeLayout } from "./model";
import { MoreForYou } from "./MoreForYou";
import { RevenueChart } from "./RevenueChart";
import { Slot } from "./Slot";
import { DECIDES, ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";
import { UnitCards } from "./UnitCards";

/**
 * The home below its strip, in the order of the prototype (P:1262-1288): for
 * the Founder and the Business Head the branches, fees and alerts, pitch and
 * calls; for everybody else their brands, alerts and calls. Then the work and
 * the next meetings, decisions, departments, the scorecard, and last what the
 * prototype does not have. Each block loads on its own and is left out when
 * the database gives the person nothing of it.
 */
export async function WorkHome({
  ctx,
  layout,
}: {
  ctx: HomeContext;
  layout: Exclude<HomeLayout, "admin">;
}) {
  const me = await requireMe();
  const company = layout === "leadership";
  return (
    <div className="flex min-w-0 flex-col gap-9" data-home={layout}>
      {company ? (
        <>
          <Slot>
            <UnitCards />
          </Slot>
          <Cols
            equal
            main={
              <Slot>
                <RevenueChart />
              </Slot>
            }
            side={
              <Slot>
                <AlertsSection rows={5} always />
              </Slot>
            }
          />
          <Slot>
            <CrossSell />
          </Slot>
          <Slot>
            <CallsSection ctx={ctx} title="Sales calls today and tomorrow" />
          </Slot>
        </>
      ) : (
        <>
          <Slot quiet>
            <BrandsSection ctx={ctx} />
          </Slot>
          <Slot quiet>
            <AlertsSection rows={8} />
          </Slot>
          <Slot quiet>
            <CallsSection ctx={ctx} title="Calls today and tomorrow" />
          </Slot>
        </>
      )}
      <Cols
        equal
        main={
          <Slot>
            <WorkSection ctx={ctx} />
          </Slot>
        }
        side={
          <Slot>
            <MeetingsSection ctx={ctx} />
          </Slot>
        }
      />
      <Slot quiet>
        <DecisionCards ctx={ctx} />
      </Slot>
      {ROLE_SECTIONS[me.role]
        .filter((id) => DECIDES.has(id))
        .map((id) => (
          <Slot key={id} quiet>
            <TileSection ctx={ctx} id={id} />
          </Slot>
        ))}
      {layout === "personal" ? null : (
        <Slot quiet>
          <DepartmentGaps ctx={ctx} />
        </Slot>
      )}
      <Slot>
        <ScorecardSection ctx={ctx} />
      </Slot>
      {company ? (
        <Slot>
          <LatestChanges now={ctx.now} />
        </Slot>
      ) : null}
      <MoreForYou ctx={ctx} layout={layout} />
    </div>
  );
}
