import Link from "next/link";
import {
  loadCoverage,
  loadEntries,
  loadKnown,
} from "@/app/(app)/admin/audit/_lib/load";
import { readSearch } from "@/app/(app)/admin/audit/_lib/search";
import { actionText } from "@/app/(app)/admin/audit/_lib/words";
import {
  healthSummary,
  integrationsAccess,
} from "@/app/(app)/admin/integrations/_lib/integrations";
import { loadIntegrations } from "@/app/(app)/admin/integrations/_lib/load";
import { loadRunsSummary } from "@/app/(app)/admin/sync-runs/_lib/load";
import { readsSyncRuns } from "@/app/(app)/admin/sync-runs/_lib/runs";
import { readsAudit } from "@/app/(app)/admin/audit/_lib/access";
import { Cols } from "@/components/data/Cols";
import { Figure } from "@/components/data/Figures";
import { requireMe } from "@/lib/auth/require-me";
import { APP_ROLES } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { AlertsSection, ScorecardSection } from "./Blocks";
import { loadRecords } from "./data";
import type { HomeContext } from "./model";
import { MoreForYou, QuietRow } from "./MoreForYou";
import { HomeSection, NotLoaded } from "./parts";
import { Slot } from "./Slot";
import { recordHref, tileHref } from "./tiles";

/** So many rows a list of this home shows. */
const ROWS = 6;
const GROWS = "h-full [&>*:last-child]:grow";
const SMALL = "text-muted-foreground text-[13px]";

/**
 * Two cells of the Portal Admin's strip (P:1291). Sign-ins of unknown accounts
 * are not recorded, and the links of brands are not theirs to read: the
 * strip has who never signed in, and the connections, in their place.
 */
export async function AdminFigures() {
  const me = await requireMe();
  if (integrationsAccess(me.role) === "none") return null;
  const { connections, health } = await loadIntegrations();
  const state = connections ? healthSummary(connections, health) : null;
  return (
    <>
      <Figure
        data-tile="Integration health"
        label="Connections"
        href="/admin/integrations"
        words={state?.text}
        tone={state?.tone === "neutral" ? undefined : state?.tone}
        note={
          state && state.connected > 0
            ? `${state.connected} ${state.connected === 1 ? "source" : "sources"} set up`
            : undefined
        }
      />
      <Figure
        value={APP_ROLES.length}
        label="Roles defined"
        href="/admin/role-profiles"
      />
    </>
  );
}

/** Where the prototype has pending sign-ins: the people who work here and never signed in. */
export async function NeverSignedIn({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadRecords("people-setup", "not_signed_in", 0);
  if (loaded === "none") return null;
  const more = loaded ? loaded.total - ROWS : 0;
  return (
    <HomeSection
      id="never-signed-in"
      title="Never signed in"
      className={GROWS}
      seeAll={{ href: "/admin/people-roles", label: "Access mapping" }}
    >
      {!loaded ? (
        <NotLoaded what="The people" />
      ) : loaded.rows.length === 0 ? (
        <p className={SMALL}>Everybody who works here has signed in.</p>
      ) : (
        <ul
          role="list"
          aria-label="People who never signed in"
          className="-my-2.5 divide-y"
        >
          {loaded.rows.slice(0, ROWS).map((row) => {
            const href = recordHref(row.path);
            const name = row.label ?? "Somebody";
            return (
              <li
                key={row.id}
                className="flex flex-wrap items-baseline justify-between gap-x-2.5 py-2.5 text-sm"
              >
                {href ? (
                  <Link
                    href={href}
                    className="min-w-0 font-medium wrap-anywhere underline-offset-4 hover:underline"
                  >
                    {name}
                  </Link>
                ) : (
                  <span className="min-w-0 font-medium wrap-anywhere">
                    {name}
                  </span>
                )}
                <span className={SMALL}>
                  {row.at
                    ? `Joined ${formatDate(row.at, { now: ctx.now })}`
                    : "Joining date not entered"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {more > 0 ? (
        <p className={SMALL}>
          <Link
            href={tileHref("people-setup", "not_signed_in")}
            className="text-link underline underline-offset-4"
          >
            {more} more
          </Link>
        </p>
      ) : null}
    </HomeSection>
  );
}

/** The newest entries of the audit log the person may read (P:1292). */
export async function RecentChanges({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  if (!readsAudit(me.role)) return null;
  const coverage = await loadCoverage();
  const loaded = await loadEntries(
    readSearch({}),
    null,
    coverage?.tables ?? [],
  );
  const entries = loaded?.entries.slice(0, ROWS) ?? [];
  const known = await loadKnown(entries);
  return (
    <HomeSection
      id="recent-changes"
      title="Recent changes"
      className={GROWS}
      seeAll={{ href: "/admin/audit", label: "Audit log" }}
    >
      {!loaded ? (
        <NotLoaded what="The audit log" />
      ) : entries.length === 0 ? (
        <p className={SMALL}>Nothing was changed yet.</p>
      ) : (
        <ul
          role="list"
          aria-label="The newest entries of the audit log"
          className="-my-2.5 divide-y"
        >
          {entries.map((entry) => (
            <li key={entry.id} className="py-2.5 text-sm wrap-anywhere">
              <div className={SMALL}>
                {formatDateTime(entry.at, { now: ctx.now })} ·{" "}
                {entry.actor_id
                  ? (known.names.get(entry.actor_id) ?? "Someone")
                  : "A system job or a release"}
              </div>
              {actionText(entry).replace(/^./, (first) => first.toUpperCase())}
            </li>
          ))}
        </ul>
      )}
    </HomeSection>
  );
}

/** The last sync runs in words. Left out for a role that may not open them (any home_page may be set for a role). */
export async function SyncRuns({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  if (!readsSyncRuns(me.role)) return null;
  const runs = await loadRunsSummary(ctx.now);
  return (
    <QuietRow id="sync-runs" title="Sync runs">
      <Link
        href="/admin/sync-runs"
        data-tile="Sync runs"
        className="inline-flex min-h-6 items-center underline-offset-4 hover:underline"
      >
        {runs === null
          ? "Not loaded"
          : !runs.any
            ? "No sync has run yet"
            : runs.failed > 0
              ? `${runs.failed} failed in the last 24 hours`
              : "None failed in the last 24 hours"}
      </Link>
    </QuietRow>
  );
}

/**
 * The Portal Admin's home (docs/04 §2, P:1290), below its strip: who never
 * signed in beside the newest changes, alerts, the scorecard, and the lines
 * of sync runs, imports, people to set up and their own tasks. They see no
 * business records (docs/04 §1). "Users without a role" cannot exist:
 * people.role is required and nobody signs in without a person.
 */
export async function AdminHome({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  return (
    <div className="flex min-w-0 flex-col gap-9" data-home="admin">
      <Cols
        equal
        main={
          <Slot>
            <NeverSignedIn ctx={ctx} />
          </Slot>
        }
        side={
          <Slot>
            <RecentChanges ctx={ctx} />
          </Slot>
        }
      />
      <Slot quiet>
        <AlertsSection rows={8} />
      </Slot>
      <Slot quiet>
        <ScorecardSection ctx={ctx} />
      </Slot>
      <MoreForYou ctx={ctx} layout="admin">
        <Slot quiet>
          <SyncRuns ctx={ctx} />
        </Slot>
        <QuietRow id="imports" title="Imports">
          <p className={SMALL}>
            <Link
              href="/admin/imports"
              className="text-link underline underline-offset-4"
            >
              Open imports
            </Link>{" "}
            to load units, departments, sectors, services and sign-in domains
            from a file. HR, Finance, the Business Head and the heads load the
            rest.
          </p>
        </QuietRow>
      </MoreForYou>
    </div>
  );
}
