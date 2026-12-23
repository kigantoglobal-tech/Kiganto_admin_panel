import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { loadUnitGrid } from "./data";
import { plural } from "./model";
import { CountTile, NotAvailableTile, NotLoaded, TileRow } from "./parts";
import type { HomeContext } from "./sections";

/**
 * The Founder and Business Head four-unit grid (docs/04 §2), symmetric:
 * Agency, Studio, AI Studio and Tech as cards. P1-T19 fills only the work
 * counts that exist today (overdue tasks; open alerts by severity, from the
 * alert engine's rows). Health, pipeline, revenue booked and the unit KPI
 * scorecards are P4's: each is a placeholder that says so, never a number.
 *
 * A unit is not a remark record type (spec threads.record_type), so a unit
 * card's remarks sit on the Founder and Business Head's own page "reviews"
 * (threads.pages(), link "/"), anchored to the unit: unit:<code>.
 */

const P4_NOTE = "Fills in when unit KPIs are measured.";

export async function UnitGrid({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const grid = await loadUnitGrid(ctx.now);
  return (
    <section
      aria-labelledby="home-units"
      data-home-section="units"
      className="flex flex-col gap-3"
    >
      <div className="flex flex-col gap-1">
        <h2 id="home-units" className="text-lg font-semibold">
          Business units
        </h2>
        <p className="text-muted-foreground text-sm">
          Work counts across each unit. Health, pipeline and revenue show here
          once they are measured.
        </p>
      </div>
      {!grid ? (
        <NotLoaded what="The unit counts" />
      ) : grid.units.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No business units are set up yet.
        </p>
      ) : (
        <>
          <ul
            aria-label="Business units"
            className="grid gap-3 md:grid-cols-2 2xl:grid-cols-4"
          >
            {grid.units.map((unit) => {
              const alertsOpen =
                unit.alerts.critical +
                unit.alerts.high +
                unit.alerts.medium +
                unit.alerts.low;
              const anchor = `unit:${unit.code}`;
              return (
                <li
                  key={unit.code}
                  data-unit={unit.code}
                  data-remark-anchor={keyId({
                    recordType: "page",
                    recordId: null,
                    pageKey: "reviews",
                    anchor,
                  })}
                  className="bg-card group/badge flex flex-col gap-3 rounded-xl border p-4"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <h3 className="text-base font-semibold">{unit.name}</h3>
                      {unit.tagline ? (
                        <p className="text-muted-foreground text-xs">
                          {unit.tagline}
                        </p>
                      ) : null}
                    </div>
                    <ThreadBadge
                      recordType="page"
                      recordId={null}
                      pageKey="reviews"
                      anchor={anchor}
                      label={unit.name}
                      startPageKey="reviews"
                      goTo="/"
                      place="Business units · Home"
                    />
                  </div>
                  <TileRow label={`${unit.name} work`}>
                    {/* No link: /tasks has no unit filter yet (P1-T14's page), and the
                        team view would list every unit's tasks under this
                        unit's number. TODO(P1-T14): link /tasks?view=team&unit=<code>
                        once the task list filters by unit. */}
                    <CountTile
                      label="Overdue tasks"
                      value={unit.overdueTasks}
                      countKey={`unit-${unit.code}-overdue`}
                      tone="critical"
                      more={grid.truncated}
                    />
                    <CountTile
                      label="Open alerts"
                      value={alertsOpen}
                      countKey={`unit-${unit.code}-alerts`}
                      tone="attention"
                      more={grid.truncated}
                    />
                  </TileRow>
                  <p
                    className="text-muted-foreground text-xs"
                    data-unit-alerts={unit.code}
                  >
                    Open alerts by severity: {unit.alerts.critical} critical,{" "}
                    {unit.alerts.high} high, {unit.alerts.medium} medium,{" "}
                    {unit.alerts.low} low.
                  </p>
                  <TileRow label={`${unit.name} measures not available yet`}>
                    <NotAvailableTile label="Health" note={P4_NOTE} />
                    <NotAvailableTile label="Pipeline" note={P4_NOTE} />
                    <NotAvailableTile label="Revenue booked" note={P4_NOTE} />
                  </TileRow>
                </li>
              );
            })}
          </ul>
          {grid.alertsOutsideUnits > 0 ? (
            <p className="text-muted-foreground text-xs" data-alerts-outside="">
              {plural(grid.alertsOutsideUnits, "open alert")} belong to shared
              functions or to no department, so they are not in a unit card.
            </p>
          ) : null}
        </>
      )}
    </section>
  );
}

/** KPI scorecards by unit (docs/04 §2, below the grid): P4. */
export function UnitScorecardsPlaceholder() {
  return (
    <section
      aria-labelledby="home-unit-kpis"
      data-home-section="unit-kpis"
      className="flex flex-col gap-2 rounded-xl border border-dashed p-4"
    >
      <h2 id="home-unit-kpis" className="text-base font-semibold">
        KPI scorecards by unit
      </h2>
      <p className="text-muted-foreground text-sm">
        Not available yet. Each unit&apos;s scorecard shows here once its KPIs
        are measured. Until then, open KPIs for the scorecards that exist.
      </p>
    </section>
  );
}
