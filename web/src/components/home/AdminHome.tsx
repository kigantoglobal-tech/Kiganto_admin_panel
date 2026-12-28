import Link from "next/link";
import {
  healthSummary,
  integrationsAccess,
} from "@/app/(app)/admin/integrations/_lib/integrations";
import { loadIntegrations } from "@/app/(app)/admin/integrations/_lib/load";
import { loadRunsSummary } from "@/app/(app)/admin/sync-runs/_lib/load";
import { readsSyncRuns } from "@/app/(app)/admin/sync-runs/_lib/runs";
import { requireMe } from "@/lib/auth/require-me";
import { Figure } from "@/components/data/Figures";
import { HomeSection, TileRow } from "./parts";
import { type HomeContext, MyAlertsSection, MyTasksSection } from "./sections";
import { Slot } from "./Slot";
import { ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";

const NOT_LOADED = { text: "Not loaded", tone: "neutral" } as const;

/**
 * The Portal Admin home (docs/04 §2): integration health, sync runs,
 * imports, and people who are not set up. ("Users without a role" cannot
 * exist: people.role is required and nobody signs in without a person.) The Portal Admin sees no business
 * records (docs/04 §1), so there are no updates or team work here. Under D9
 * they may still be assigned a task ("own": My tasks only), so v1 shows
 * their own tasks, the alerts the engine raised for them (access requests
 * among them) and the imports page. The two tiles read what the integrations
 * and sync runs pages read (P3-T01); a role that may not open a page (a
 * Portal Admin may set any home_page) gets no tile for it.
 */
export async function AdminHome({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  const [integrations, runs] = await Promise.all([
    integrationsAccess(me.role) === "none" ? undefined : loadIntegrations(),
    readsSyncRuns(me.role) ? loadRunsSummary(ctx.now) : undefined,
  ]);
  const health = integrations?.connections
    ? healthSummary(integrations.connections, integrations.health)
    : NOT_LOADED;
  return (
    <div className="flex flex-col gap-9" data-home="admin">
      <div className="grid grid-cols-1 gap-x-5 gap-y-9 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Slot>
          <MyTasksSection ctx={ctx} />
        </Slot>
        <Slot>
          <MyAlertsSection ctx={ctx} />
        </Slot>
      </div>
      <HomeSection id="admin-tools" title="Portal tools" card={false}>
        {integrations !== undefined || runs !== undefined ? (
          <TileRow label="Integrations and sync runs">
            {integrations !== undefined ? (
              <Figure
                data-tile="Integration health"
                label="Integration health"
                href="/admin/integrations"
                words={health.text}
                tone={health.tone}
                note={
                  "connected" in health && health.connected > 0
                    ? `${health.connected} ${health.connected === 1 ? "source" : "sources"} set up`
                    : undefined
                }
              />
            ) : null}
            {runs !== undefined ? (
              <Figure
                data-tile="Sync runs"
                label="Sync runs"
                href="/admin/sync-runs"
                {...(runs === null
                  ? { words: NOT_LOADED.text, tone: NOT_LOADED.tone }
                  : !runs.any
                    ? { words: "No sync has run yet", tone: "neutral" }
                    : runs.failed > 0
                      ? {
                          words: `${runs.failed} failed in the last 24 hours`,
                          tone: "attention",
                        }
                      : {
                          words: "None failed in the last 24 hours",
                          tone: "ok",
                        })}
              />
            ) : null}
          </TileRow>
        ) : null}
        <p className="text-sm">
          <Link
            href="/admin/imports"
            className="text-link underline underline-offset-4"
          >
            Open imports
          </Link>{" "}
          to load units, departments, sectors, services and sign-in domains from
          a file. HR, Finance, the Business Head and the heads load the rest.
        </p>
      </HomeSection>
      {ROLE_SECTIONS[me.role]
        .filter((id) => id === "people-setup")
        .map((id) => (
          <Slot key={id}>
            <TileSection ctx={ctx} id={id} />
          </Slot>
        ))}
    </div>
  );
}
