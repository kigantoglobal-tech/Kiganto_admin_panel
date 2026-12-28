import Link from "next/link";
import { loadScorecard } from "@/app/(app)/kpis/_components/scorecard-data";
import { ScorecardTiles } from "@/app/(app)/kpis/_components/ScorecardTiles";
import { CallsTable } from "@/app/(app)/sales/_components/CallsBoard";
import { salesAccess } from "@/app/(app)/sales/_lib/access";
import { loadPlannedCalls } from "@/app/(app)/sales/_lib/data";
import { AlertBadge } from "@/app/(app)/tasks/_shared/AlertBadge";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { AlertLink } from "@/components/alerts/AlertLink";
import { CardGrid } from "@/components/data/Cols";
import { Dot } from "@/components/data/Chip";
import { StatusChip } from "@/components/data/StatusChip";
import { Table, Td, Th } from "@/components/data/Table";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import {
  type AppRole,
  enumLabel,
  enumTone,
  humanizeEnumValue,
  roleLabel,
} from "@/lib/enums";
import { formatDateTime, formatTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { BrandCard } from "./BrandCard";
import {
  loadBrandCards,
  loadHomeAlerts,
  loadHomeMeetings,
  loadHomeWork,
} from "./data";
import { alertHref, dayWords, type HomeContext, plural } from "./model";
import { HomeSection, NotLoaded } from "./parts";
import { tileHref } from "./tiles";

/**
 * The blocks of the prototype's home (P:1262-1282) that everybody may have,
 * each a Server Component that reads its own data as the signed-in person: a
 * block that is not the role's is left out, one that could not be read says
 * so, and the rest of the home still shows (G-10).
 */

/** In two columns the lower card grows, so both end at the same height. */
const GROWS = "h-full [&>*:last-child]:grow";

// ---------------------------------------------------------------- alerts

/**
 * The open alerts the person may read, the critical first (P:1267). Without
 * any it is left out, as in the prototype: the strip says 0 already; `always`
 * where another block stands beside it.
 */
export async function AlertsSection({
  rows,
  always = false,
}: {
  rows: number;
  always?: boolean;
}) {
  await requireMe();
  const loaded = await loadHomeAlerts(rows);
  if (loaded && loaded !== "none" && loaded.total === 0 && !always) return null;
  const more = loaded && loaded !== "none" ? loaded.total - rows : 0;
  return (
    <HomeSection id="alerts" title="Alerts" className={GROWS}>
      {!loaded || loaded === "none" ? (
        <NotLoaded what="The alerts" />
      ) : loaded.total === 0 ? (
        <p className="text-muted-foreground text-[13px]">
          No alerts right now.
        </p>
      ) : (
        <>
          <ul
            role="list"
            aria-label="Open alerts, the critical first"
            className="-my-2.5 divide-y"
          >
            {loaded.rows.map((alert) => {
              const href = alertHref(alert.path ?? "/", null);
              return (
                <li
                  key={alert.id}
                  data-alert={alert.id}
                  data-remark-anchor={keyId({
                    recordType: "alert",
                    recordId: alert.id,
                    pageKey: null,
                    anchor: null,
                  })}
                  className="group/badge flex items-center gap-2 py-2.5"
                >
                  {/* One link for the whole line; "Open" is its look, not a second way in. */}
                  <AlertLink
                    alertId={alert.id}
                    href={href}
                    className="flex min-w-0 flex-1 items-center gap-3 rounded-md"
                  >
                    <span className="min-w-0 flex-1 wrap-anywhere">
                      <Dot
                        tone={enumTone("severity", alert.severity)}
                        className="mr-2 inline-block size-2 align-middle"
                      />
                      <span className="text-sm font-medium">{alert.title}</span>{" "}
                      <span className="text-muted-foreground text-[13px]">
                        {alert.detail ? `${alert.detail} ` : ""}
                        {enumLabel("severity", alert.severity)}
                        {alert.state === "open"
                          ? ""
                          : `, ${enumLabel("alert_state", alert.state).toLowerCase()}`}
                      </span>
                    </span>{" "}
                    <span
                      className={buttonVariants({
                        variant: "outline",
                        size: "sm",
                      })}
                    >
                      Open
                    </span>
                  </AlertLink>
                  <ThreadBadge
                    recordType="alert"
                    recordId={alert.id}
                    label={`Alert: ${alert.title}`}
                    startPageKey="home"
                    goTo={href}
                    place="Alerts"
                  />
                </li>
              );
            })}
          </ul>
          {more > 0 ? (
            <p className="text-muted-foreground mt-2 text-[13px]">
              {more} more in the list of{" "}
              <Link
                href={tileHref("scope-alerts")}
                className="text-link underline underline-offset-4"
              >
                all open alerts
              </Link>
              .
            </p>
          ) : null}
        </>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- brands

/** Who has brands on their home (private.home_tiles 'scope-brands'; the two at the top have the branches instead). */
const HAS_BRANDS: ReadonlySet<AppRole> = new Set([
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "sales_ops",
  "account_manager",
  "team_lead",
  "employee",
]);
const OWN_BRANDS: ReadonlySet<AppRole> = new Set([
  "account_manager",
  "employee",
]);

/** The brands of the person with a link to every account (P:1266). */
export async function BrandsSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const { role } = ctx.me;
  if (!HAS_BRANDS.has(role)) return null;
  const loaded = await loadBrandCards();
  if (loaded?.total === 0) return null;
  const more = loaded ? loaded.total - loaded.rows.length : 0;
  return (
    <HomeSection
      id="brands"
      title={`${OWN_BRANDS.has(role) ? "My brands" : "Brands"}: one click to every account`}
      seeAll={{ href: "/brands", label: "All brands", button: true }}
      card={!loaded}
    >
      {!loaded ? (
        <NotLoaded what="Your brands" />
      ) : (
        <>
          <CardGrid label="Brands">
            {loaded.rows.map((brand) => (
              <BrandCard key={brand.id} brand={brand} />
            ))}
          </CardGrid>
          {more > 0 ? (
            <p className="text-muted-foreground text-[13px]">
              {more} more on the Brands page.
            </p>
          ) : null}
        </>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- calls

/** Sales calls of today and tomorrow, to take where nobody has (P:1268, P:1288). */
export async function CallsSection({
  ctx,
  title,
}: {
  ctx: HomeContext;
  title: string;
}) {
  await requireMe();
  const access = salesAccess(ctx.me.role);
  if (!access.edit) return null;
  const load = await loadPlannedCalls("soon", ctx.now);
  return (
    <HomeSection
      id="calls"
      title={title}
      card={load !== null && load.calls.length === 0}
    >
      {load?.calls.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">
          No calls are planned for today or tomorrow.
        </p>
      ) : (
        <CallsTable load={load} canClaim={access.edit} now={ctx.now} />
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- work

const LEADS_WORK: ReadonlySet<AppRole> = new Set([
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "team_lead",
]);

/** "Needs attention first" of a scope, or my own open tasks, soonest first (P:1269). */
export async function WorkSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadHomeWork();
  const leads =
    loaded && loaded !== "none"
      ? loaded.mode === "attention"
      : LEADS_WORK.has(ctx.me.role);
  const title = leads ? "Needs attention first" : "My work, soonest first";
  if (!loaded || loaded === "none")
    return (
      <HomeSection id="work" title={title} className={GROWS}>
        <NotLoaded what="The tasks" />
      </HomeSection>
    );
  const alerts = await loadAlertBadges(
    "task",
    loaded.rows.map((row) => row.id),
  );
  return (
    <HomeSection
      id="work"
      title={title}
      card={loaded.rows.length === 0}
      className={GROWS}
      seeAll={{
        href: leads ? "/tasks?view=team" : "/tasks?view=mine",
        label: leads ? "Team tasks" : "All my tasks",
      }}
    >
      {loaded.rows.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">
          {leads
            ? "Nothing is blocked, overdue or waiting for your review."
            : "No open tasks for you."}
        </p>
      ) : (
        <Table label={leads ? "Tasks that need attention" : "My tasks"} stack>
          <thead>
            <tr>
              {["ID", "Task", "Owner", "Due", "Status"].map((head) => (
                <Th key={head}>{head}</Th>
              ))}
            </tr>
          </thead>
          <tbody>
            {loaded.rows.map((row) => (
              <tr key={row.id} data-task={row.key} className="group/badge">
                <Td l="ID">
                  <span className="text-muted-foreground font-mono text-xs whitespace-nowrap">
                    {row.key}
                  </span>
                </Td>
                <Td l="Task">
                  <span className="flex flex-wrap items-center gap-x-2">
                    <Link
                      href={`/tasks/${encodeURIComponent(row.key)}`}
                      className="min-w-0 font-medium wrap-anywhere underline-offset-4 hover:underline"
                    >
                      {row.title}
                    </Link>
                    <ThreadBadge
                      recordType="task"
                      recordId={row.id}
                      label={`${row.key} · ${row.title}`}
                      startPageKey="tasks"
                      goTo={`/tasks/${encodeURIComponent(row.key)}`}
                    />
                    <AlertBadge label={row.key} count={alerts.get(row.id)} />
                  </span>
                  <span className="text-muted-foreground block text-[13px]">
                    {[
                      row.department,
                      row.brand,
                      `${enumLabel("priority", row.priority)} priority`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </Td>
                <Td l="Owner">{row.assignee ?? "Not shown to you"}</Td>
                <Td l="Due">
                  <span
                    className={cn(row.overdue && "text-status-critical")}
                    title={formatDateTime(row.due_at, { now: ctx.now })}
                  >
                    {dayWords(row.due_at, ctx.now)}
                    {row.overdue ? (
                      <span className="sr-only">, overdue</span>
                    ) : null}
                  </span>
                </Td>
                <Td l="Status">
                  <StatusChip enumName="task_status" value={row.status} />
                </Td>
              </tr>
            ))}
          </tbody>
        </Table>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- meetings

/** The next meetings, 7 days ahead (P:1270). */
export async function MeetingsSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadHomeMeetings();
  return (
    <HomeSection
      id="meetings"
      title="Coming up"
      className={GROWS}
      seeAll={{ href: "/calendar", label: "Calendar" }}
    >
      {!loaded || loaded === "none" ? (
        <NotLoaded what="Your meetings" />
      ) : loaded.rows.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">
          No meetings in the next 7 days.
        </p>
      ) : (
        <ul
          role="list"
          aria-label="My next meetings"
          className="-my-2.5 divide-y"
        >
          {loaded.rows.map((row) => (
            <li
              key={row.id}
              data-meeting={row.id}
              className="group/badge py-2.5 text-sm"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-2.5">
                <Link
                  href={row.path}
                  className="min-w-0 font-medium wrap-anywhere underline-offset-4 hover:underline"
                >
                  {row.title}
                </Link>
                <span className="text-muted-foreground text-[13px]">
                  {dayWords(row.starts_at, ctx.now)},{" "}
                  {formatTime(row.starts_at)}
                </span>
              </div>
              <div className="text-muted-foreground flex min-h-7 items-center gap-2 text-[13px]">
                {enumLabel("meeting_kind", row.kind)} ·{" "}
                {plural(row.people, "person", "people")}
                <ThreadBadge
                  recordType="meeting"
                  recordId={row.id}
                  label={row.title}
                  startPageKey="calendar"
                  goTo={row.path}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- scorecard

/**
 * The person's KPI tiles (P:1277): those of the role, then those of the
 * department and of an earlier role, each under a heading. The same chats as
 * on /kpis (N19).
 */
export async function ScorecardSection({ ctx }: { ctx: HomeContext }) {
  const me = await requireMe();
  const scorecard = await loadScorecard(ctx.me.person.id);
  const title = `${roleLabel(me.role)} scorecard`;
  if (!scorecard || scorecard === "error") {
    // The Portal Admin may have no scorecard to open.
    if (!scorecard && me.role === "portal_admin") return null;
    return (
      <HomeSection id="kpis" title={title}>
        <NotLoaded what="Your KPIs" />
      </HomeSection>
    );
  }
  const { tiles } = scorecard;
  if (tiles.length === 0) return null;
  const of = (...sources: (typeof tiles)[number]["source"][]) =>
    tiles.filter((tile) => sources.includes(tile.source));
  const code = of("department")[0]?.department_code;
  const department =
    me.department && me.department.code === code
      ? me.department.name
      : humanizeEnumValue(code ?? "");
  const groups = [
    { title: null, rows: of("role", "measured") },
    { title: `${department} department KPIs`, rows: of("department") },
    { title: "From an earlier role", rows: of("earlier") },
  ].filter((group) => group.rows.length > 0);
  return (
    <HomeSection
      id="kpis"
      title={title}
      description="Click a tile to see how it is measured; the speech bubble opens its remarks."
      card={false}
    >
      {groups.map((group) => (
        <div
          key={group.title ?? "role"}
          className="flex min-w-0 flex-col gap-3 not-first:mt-3"
        >
          {group.title ? (
            <h3 className="text-base font-semibold">{group.title}</h3>
          ) : null}
          <ScorecardTiles
            scorecard={{ ...scorecard, tiles: group.rows }}
            pageKey="performance"
            headingLevel={3}
          />
        </div>
      ))}
    </HomeSection>
  );
}
