import Link from "next/link";
import {
  healthSummary,
  integrationsAccess,
  type Tone,
} from "@/app/(app)/admin/integrations/_lib/integrations";
import { loadIntegrations } from "@/app/(app)/admin/integrations/_lib/load";
import { loadRunsSummary } from "@/app/(app)/admin/sync-runs/_lib/load";
import { readsSyncRuns } from "@/app/(app)/admin/sync-runs/_lib/runs";
import { requireMe } from "@/lib/auth/require-me";
import { cn } from "@/lib/utils";
import { HomeSection, TileRow } from "./parts";
import { type HomeContext, MyAlertsSection, MyTasksSection } from "./sections";
import { Slot } from "./Slot";
import { ROLE_SECTIONS } from "./tiles";
import { TileSection } from "./TileSection";

const TONES: Readonly<Record<Tone, string>> = {
  ok: "text-status-ok",
  attention: "text-status-attention",
  critical: "text-status-critical",
  neutral: "text-muted-foreground",
};

/** A state in words with its page: the same words and data as the page itself. */
function StateTile({
  label,
  href,
  text,
  note,
  tone,
}: {
  label: string;
  href: string;
  text: string;
  note?: string;
  tone: Tone;
}) {
  return (
    <Link
      href={href}
      data-tile={label}
      className="hover:bg-muted focus-visible:ring-ring/50 flex min-w-[7.5rem] flex-1 flex-col gap-0.5 rounded-lg border px-3 py-2 outline-none focus-visible:ring-3"
    >
      <span className={cn("text-base font-medium", TONES[tone])}>{text}</span>{" "}
      <span className="text-sm">{label}</span>{" "}
      {note ? (
        <span className="text-muted-foreground text-xs">{note}</span>
      ) : null}
    </Link>
  );
}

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
    <div className="flex flex-col gap-4" data-home="admin">
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Slot>
          <MyTasksSection ctx={ctx} />
        </Slot>
        <Slot>
          <MyAlertsSection ctx={ctx} />
        </Slot>
      </div>
      <HomeSection id="admin-tools" title="Portal tools">
        {integrations !== undefined || runs !== undefined ? (
          <TileRow label="Integrations and sync runs">
            {integrations !== undefined ? (
              <StateTile
                label="Integration health"
                href="/admin/integrations"
                text={health.text}
                tone={health.tone}
                note={
                  "connected" in health && health.connected > 0
                    ? `${health.connected} ${health.connected === 1 ? "source" : "sources"} set up`
                    : undefined
                }
              />
            ) : null}
            {runs !== undefined ? (
              <StateTile
                label="Sync runs"
                href="/admin/sync-runs"
                {...(runs === null
                  ? NOT_LOADED
                  : !runs.any
                    ? { text: "No sync has run yet", tone: "neutral" }
                    : runs.failed > 0
                      ? {
                          text: `${runs.failed} failed in the last 24 hours`,
                          tone: "attention",
                        }
                      : {
                          text: "None failed in the last 24 hours",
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
