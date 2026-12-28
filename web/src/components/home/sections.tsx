import { CalendarCheck2 } from "lucide-react";
import Link from "next/link";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { loadScorecard } from "@/app/(app)/kpis/_components/scorecard-data";
import { ScorecardTiles } from "@/app/(app)/kpis/_components/ScorecardTiles";
import {
  DecisionBadges,
  DecisionNeededBy,
} from "@/app/(app)/decisions/_components/DecisionTable";
import {
  loadDecisionRemarkKeys,
  loadDecisions,
} from "@/app/(app)/decisions/_lib/data";
import { loadRecordAlerts } from "@/app/(app)/decisions/_lib/registers";
import {
  blockerLabel,
  loadBlockers,
} from "@/app/(app)/tasks/_components/BlockerData";
import {
  BlockerBadges,
  BlockerScope,
  BlockerStateText,
} from "@/app/(app)/tasks/_components/BlockerList";
import {
  handoffLabel,
  handoffState,
  loadHandoffs,
} from "@/app/(app)/tasks/_components/HandoffData";
import {
  HandoffBadges,
  HandoffDue,
} from "@/app/(app)/tasks/_components/HandoffList";
import { loadAlertBadges } from "@/app/(app)/tasks/_shared/alert-badges";
import { STATUS_WORDS, isDayStatus } from "@/app/(app)/updates/_lib/board";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import { type Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  LIST_ROWS,
  loadMyAlerts,
  loadMyTasks,
  loadMyUpdateToday,
  loadSection,
  loadTeamTasks,
} from "./data";
import {
  countBySeverity,
  countTasks,
  nextTasks,
  plural,
  sortAlerts,
} from "./model";
import {
  AlertRows,
  CountTile,
  HomeSection,
  NotLoaded,
  RowList,
  TaskRows,
  TileRow,
} from "./parts";
import { tileHref } from "./tiles";

/**
 * The home sections (P1-T19), each a Server Component that reads its own
 * data as the signed-in person. The role homes compose them. Every section
 * calls requireMe() first (P1-T08); a section that cannot read its data
 * says so and the rest of the home still shows.
 */

export interface HomeContext {
  me: Me;
  /** The request's time, so every count and "overdue" on the page agrees. */
  now: Date;
  /** Today in Asia/Kolkata, YYYY-MM-DD. */
  today: string;
}

// ---------------------------------------------------------------- my tasks

export async function MyTasksSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadMyTasks();
  if (!loaded) {
    return (
      <HomeSection id="my-tasks" title="My tasks">
        <NotLoaded what="Your tasks" />
      </HomeSection>
    );
  }
  const counts = countTasks(loaded.rows, ctx.now, ctx.today);
  const rows = nextTasks(loaded.rows, LIST_ROWS);
  const alerts = await loadAlertBadges(
    "task",
    rows.map((row) => row.id),
  );
  return (
    <HomeSection
      card={false}
      id="my-tasks"
      title="My tasks"
      seeAll={{ href: "/tasks?view=mine", label: "All my tasks" }}
    >
      <TileRow label="My task counts">
        <CountTile
          label="Overdue"
          value={counts.overdue}
          href={tileHref("my-overdue")}
          countKey="my-overdue"
          tone="critical"
          more={loaded.truncated}
        />
        <CountTile
          label="Due later today"
          value={counts.dueToday}
          href={tileHref("my-due-today")}
          countKey="my-due-today"
          tone="attention"
          more={loaded.truncated}
        />
        <CountTile
          label="Due later this week"
          value={counts.dueWeek}
          href={tileHref("my-due-week")}
          countKey="my-due-week"
          more={loaded.truncated}
        />
        <CountTile
          label="Waiting for approval"
          value={counts.waitingApproval}
          href={tileHref("my-waiting-approval")}
          countKey="my-waiting-approval"
          more={loaded.truncated}
        />
        <CountTile
          label="Open in all"
          value={counts.open}
          href={tileHref("my-open")}
          countKey="my-open"
          more={loaded.truncated}
        />
      </TileRow>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No open tasks for you. Tasks assigned to you show here, nearest due
          first.
        </p>
      ) : (
        <TaskRows
          rows={rows}
          alerts={alerts}
          now={ctx.now}
          label="My tasks, nearest due first"
        />
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- my update

function myStatusText(
  status: string | null,
  required: boolean,
  update: { submitted_at: string | null; is_late: boolean | null } | null,
  now: Date,
): string {
  if (update?.submitted_at) {
    return `${update.is_late ? "Submitted late" : "Submitted"} ${formatDateTime(update.submitted_at, { now })}.`;
  }
  if (!required) {
    return "You do not need to submit daily updates. You can still write one.";
  }
  if (status === null) return "Not due today.";
  if (!isDayStatus(status)) return `${STATUS_WORDS.missing}.`;
  if (status === "due") return "Not submitted yet. It is due today.";
  if (status === "missing") return `${STATUS_WORDS.missing}.`;
  return `${STATUS_WORDS[status]}.`;
}

export async function MyUpdateSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadMyUpdateToday(ctx.today);
  const name = ctx.me.person.display_name || ctx.me.person.full_name;
  return (
    <HomeSection id="my-update" title="Today's update">
      {!loaded ? (
        <NotLoaded what="Today's update" />
      ) : (
        <div className="group/badge flex flex-wrap items-center gap-3">
          <p
            className="flex-1 text-sm"
            data-my-update={
              loaded.update?.submitted_at
                ? loaded.update.is_late
                  ? "late"
                  : "submitted"
                : !loaded.required
                  ? "not_required"
                  : (loaded.status ?? "not_due")
            }
          >
            {myStatusText(
              loaded.status,
              loaded.required,
              loaded.update,
              ctx.now,
            )}
          </p>
          <Link
            href="/updates?view=mine"
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <CalendarCheck2 aria-hidden="true" />
            {loaded.update?.submitted_at
              ? "Open today's update"
              : "Write today's update"}
          </Link>
          {loaded.update ? (
            <span
              data-remark-anchor={keyId({
                recordType: "daily_update",
                recordId: loaded.update.id,
                pageKey: null,
                anchor: null,
              })}
            >
              <ThreadBadge
                recordType="daily_update"
                recordId={loaded.update.id}
                label={`${name} · daily update today`}
                startPageKey="updates"
                goTo={`/updates?view=mine&date=${ctx.today}`}
                place="Daily update · Updates"
              />
            </span>
          ) : null}
        </div>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- my alerts

export async function MyAlertsSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const loaded = await loadMyAlerts();
  if (!loaded) {
    return (
      <HomeSection id="my-alerts" title="My open alerts">
        <NotLoaded what="Your alerts" />
      </HomeSection>
    );
  }
  const counts = countBySeverity(loaded.rows);
  const rows = sortAlerts(loaded.rows).slice(0, LIST_ROWS);
  return (
    <HomeSection
      card={false}
      id="my-alerts"
      title="My open alerts"
      description="Alerts the alert engine raised for you that are open, acknowledged or snoozed. They clear themselves when the cause is fixed."
    >
      <TileRow label="My open alerts by severity">
        <CountTile
          label="Critical"
          value={counts.critical}
          href={tileHref("my-alerts", "critical")}
          countKey="my-alerts-critical"
          tone="critical"
          more={loaded.truncated}
        />
        <CountTile
          label="High"
          value={counts.high}
          href={tileHref("my-alerts", "high")}
          countKey="my-alerts-high"
          tone="critical"
          more={loaded.truncated}
        />
        <CountTile
          label="Medium"
          value={counts.medium}
          href={tileHref("my-alerts", "medium")}
          countKey="my-alerts-medium"
          tone="attention"
          more={loaded.truncated}
        />
        <CountTile
          label="Low"
          value={counts.low}
          href={tileHref("my-alerts", "low")}
          countKey="my-alerts-low"
          more={loaded.truncated}
        />
      </TileRow>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No open alerts for you. When a rule finds something that needs you, it
          shows here.
        </p>
      ) : (
        <AlertRows
          rows={rows}
          now={ctx.now}
          label="My open alerts, highest first"
        />
      )}
      <p className="text-sm">
        <Link
          href="/inbox?tab=alerts"
          className="text-link underline underline-offset-4"
        >
          All my alerts, and those escalated to me
        </Link>
      </p>
    </HomeSection>
  );
}

// ---------------------------------------------------------------- blockers

export async function BlockersSection({
  ctx,
  scope,
}: {
  ctx: HomeContext;
  /** mine: raised by me, owned by me or needing me (as /blockers?mine=1); all: every open one I can see. */
  scope: "mine" | "all";
}) {
  await requireMe();
  const rows = await loadBlockers(
    { status: "open", state: "all", mine: scope === "mine" },
    ctx.today,
  );
  const title = scope === "mine" ? "My blockers" : "Open blockers";
  const href = scope === "mine" ? "/blockers?mine=1" : "/blockers";
  if (!rows) {
    return (
      <HomeSection id={`blockers-${scope}`} title={title}>
        <NotLoaded what="Blockers" />
      </HomeSection>
    );
  }
  // Oldest first (loadBlockers' order): the ones waiting longest on top.
  const shown = rows.slice(0, LIST_ROWS);
  const alerts = await loadRecordAlerts(
    "blocker",
    shown.map((row) => row.id),
  );
  return (
    <HomeSection
      card={false}
      id={`blockers-${scope}`}
      title={title}
      seeAll={{ href, label: "All blockers" }}
      description={
        scope === "mine"
          ? "Open blockers you raised, own, or that need you."
          : "Every open blocker you can see, oldest first."
      }
    >
      <TileRow label={`${title} counts`}>
        <CountTile
          label="Open"
          value={rows.length}
          href={href}
          countKey={`blockers-${scope}-open`}
          tone="attention"
          more={rows.length >= 200}
        />
      </TileRow>
      {shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No open blockers. Raise one from a task when something stops the work.
        </p>
      ) : (
        <RowList label={`${title}, oldest first`}>
          {shown.map((row) => (
            <li
              key={row.id}
              data-blocker={row.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
            >
              <Link
                href={`/blockers/${row.id}`}
                className="text-link min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
              >
                {blockerLabel(row)}
              </Link>
              <StatusChip enumName="severity" value={row.severity} />
              <span className="text-muted-foreground text-xs">
                <BlockerScope row={row} />
              </span>
              <span className="text-xs">
                <BlockerStateText row={row} today={ctx.today} />
              </span>
              <BlockerBadges row={row} alerts={alerts} />
            </li>
          ))}
        </RowList>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- handoffs

export async function HandoffsSection({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const rows = await loadHandoffs({ status: "waiting", side: "all" });
  if (!rows) {
    return (
      <HomeSection id="handoffs" title="Handoffs waiting">
        <NotLoaded what="Handoffs" />
      </HomeSection>
    );
  }
  const states = rows.map((row) => handoffState(row, ctx.today));
  const requested = states.filter((s) => s.waitingAcceptance).length;
  const overdue = states.filter((s) => s.overdue).length;
  const shown = rows.slice(0, LIST_ROWS);
  const alerts = await loadRecordAlerts(
    "handoff",
    shown.map((row) => row.id),
  );
  return (
    <HomeSection
      card={false}
      id="handoffs"
      title="Handoffs waiting"
      seeAll={{ href: "/handoffs", label: "All handoffs" }}
      description="Requested or accepted handoffs you can see, nearest agreed date first."
    >
      <TileRow label="Handoff counts">
        <CountTile
          label="Waiting for acceptance"
          value={requested}
          href="/handoffs?status=requested"
          countKey="handoffs-requested"
          tone="attention"
          more={rows.length >= 200}
        />
        <CountTile
          label="Past the agreed date"
          value={overdue}
          href={tileHref("handoffs-overdue")}
          countKey="handoffs-overdue"
          tone="critical"
          more={rows.length >= 200}
        />
      </TileRow>
      {shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No handoffs waiting. Work passed between departments shows here until
          it is done.
        </p>
      ) : (
        <RowList label="Handoffs waiting, nearest agreed date first">
          {shown.map((row) => (
            <li
              key={row.id}
              data-handoff={row.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
            >
              <Link
                href={`/handoffs/${row.id}`}
                className="text-link min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
              >
                {handoffLabel(row)}
              </Link>
              <StatusChip enumName="handoff_status" value={row.status} />
              <span className="text-xs">
                <HandoffDue row={row} today={ctx.today} />
              </span>
              <HandoffBadges row={row} alerts={alerts} />
            </li>
          ))}
        </RowList>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- decisions

export async function DecisionsSection({
  ctx,
  who,
}: {
  ctx: HomeContext;
  /** decider: waiting for my decision (Founder, Business Head); owner: ones I raised that are still open. */
  who: "decider" | "owner";
}) {
  await requireMe();
  const rows = await loadDecisions({ status: "open", who });
  const title =
    who === "decider" ? "Decisions waiting for you" : "My decisions waiting";
  const href = `/decisions?who=${who}`;
  if (!rows) {
    return (
      <HomeSection id={`decisions-${who}`} title={title}>
        <NotLoaded what="Decisions" />
      </HomeSection>
    );
  }
  const shown = rows.slice(0, LIST_ROWS);
  const overdue = rows.filter((row) => row.required_by < ctx.today).length;
  const [alerts, remarks] = await Promise.all([
    loadRecordAlerts(
      "decision",
      shown.map((row) => row.id),
    ),
    loadDecisionRemarkKeys(shown),
  ]);
  return (
    <HomeSection
      card={false}
      id={`decisions-${who}`}
      title={title}
      seeAll={{ href, label: "All decisions" }}
    >
      <TileRow label={`${title} counts`}>
        <CountTile
          label="Open"
          value={rows.length}
          href={href}
          countKey={`decisions-${who}-open`}
          tone="attention"
          more={rows.length >= 200}
        />
        <CountTile
          label="Past the needed-by date"
          value={overdue}
          href={tileHref(`decisions-${who}-overdue`)}
          countKey={`decisions-${who}-overdue`}
          tone="critical"
          more={rows.length >= 200}
        />
      </TileRow>
      {shown.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          {who === "decider"
            ? "Nothing is waiting for your decision."
            : "None of the decisions you raised is waiting."}
        </p>
      ) : (
        <RowList label={`${title}, nearest needed-by date first`}>
          {shown.map((row) => (
            <li
              key={row.id}
              data-decision={row.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"
            >
              <Link
                href={`/decisions/${row.id}`}
                className="text-link min-w-0 flex-1 truncate font-medium underline-offset-4 hover:underline"
              >
                {row.title}
              </Link>
              <span className="text-xs">
                Needed by <DecisionNeededBy row={row} today={ctx.today} />
              </span>
              <span className="text-muted-foreground text-xs">
                {who === "decider"
                  ? `Raised by ${row.owner?.name ?? "someone you cannot see"}`
                  : `For ${row.decider?.name ?? "the decider"}`}
              </span>
              <DecisionBadges
                row={row}
                remark={remarks.get(row.id)}
                alerts={alerts}
              />
            </li>
          ))}
        </RowList>
      )}
    </HomeSection>
  );
}

// ---------------------------------------------------------------- team

export async function TeamUpdatesSection({
  ctx,
  statusOnly = false,
}: {
  ctx: HomeContext;
  /** HR: submitted or missing for everyone, never the content (docs/04 §6). */
  statusOnly?: boolean;
}) {
  await requireMe();
  // Counted in the database: read as rows, the API would cut the board at a thousand without a word.
  const answer = await loadSection(["board", "board-missing-7d"]);
  const title = statusOnly ? "Updates today, everyone" : "Team updates today";
  const href = statusOnly ? "/updates?view=status" : "/updates?view=team";
  if (!answer) {
    return (
      <HomeSection id="team-updates" title={title}>
        <NotLoaded what="The update board" />
      </HomeSection>
    );
  }
  const today = answer.tiles.board;
  const week = answer.tiles["board-missing-7d"];
  // Not a number of this role: somebody pointed it at another home.
  if (!today || !week) return null;
  const of = (key: string) => today.keys[key]?.n ?? 0;
  const from = addDays(ctx.today, -6);
  return (
    <HomeSection
      card={false}
      id="team-updates"
      title={title}
      seeAll={{
        href: `${href}&from=${from}`,
        label: statusOnly ? "Submitted or missing" : "Team view",
      }}
      description={
        today.n === 0
          ? undefined
          : `${plural(today.n, "person", "people")} must submit today. Holidays, weekly offs and approved leave are not counted.`
      }
    >
      {today.n === 0 && week.n === 0 ? (
        <p className="text-muted-foreground text-sm">
          Nobody in your line must submit a daily update today. People who must
          submit show here.
        </p>
      ) : (
        <TileRow label={`${title} counts`}>
          <CountTile
            label="Submitted"
            value={of("submitted")}
            href={tileHref("board", "submitted")}
            countKey="board-submitted"
          />
          <CountTile
            label="Submitted late"
            value={of("late")}
            href={tileHref("board", "late")}
            countKey="board-late"
            tone="attention"
          />
          <CountTile
            label="Due today, not yet in"
            value={of("due")}
            href={tileHref("board", "due")}
            countKey="board-due"
          />
          <CountTile
            label={STATUS_WORDS.missing}
            value={of("missing")}
            href={tileHref("board", "missing")}
            countKey="board-missing"
            tone="critical"
          />
          <CountTile
            label={`${STATUS_WORDS.missing}, last 7 days`}
            value={week.n}
            href={tileHref("board-missing-7d")}
            countKey="board-missing-7d"
            tone="critical"
          />
        </TileRow>
      )}
    </HomeSection>
  );
}

export async function TeamWorkSection({
  ctx,
  title = "Team work",
}: {
  ctx: HomeContext;
  title?: string;
}) {
  await requireMe();
  const loaded = await loadTeamTasks(ctx.now);
  if (!loaded) {
    return (
      <HomeSection id="team-work" title={title}>
        <NotLoaded what="Team tasks" />
      </HomeSection>
    );
  }
  const ids = [...loaded.overdue.rows, ...loaded.review.rows].map((r) => r.id);
  const alerts = await loadAlertBadges("task", ids);
  return (
    <HomeSection
      card={false}
      id="team-work"
      title={title}
      description="Tasks of other people that you can see, in your scope."
      seeAll={{ href: "/tasks?view=team", label: "Team tasks" }}
    >
      <TileRow label={`${title} counts`}>
        <CountTile
          label="Overdue"
          value={loaded.overdue.count}
          href={tileHref("team-overdue")}
          countKey="team-overdue"
          tone="critical"
        />
        <CountTile
          label="Reviews waiting"
          value={loaded.review.count}
          href={tileHref("team-review")}
          countKey="team-review"
          tone="attention"
        />
      </TileRow>
      <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Overdue, oldest first</h3>
          {loaded.overdue.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">Nothing overdue.</p>
          ) : (
            <TaskRows
              rows={loaded.overdue.rows}
              alerts={alerts}
              now={ctx.now}
              label="Team tasks overdue"
              showAssignee
            />
          )}
        </div>
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Waiting for review</h3>
          {loaded.review.rows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              Nothing is waiting for review.
            </p>
          ) : (
            <TaskRows
              rows={loaded.review.rows}
              alerts={alerts}
              now={ctx.now}
              label="Team tasks waiting for review"
              showAssignee
            />
          )}
        </div>
      </div>
    </HomeSection>
  );
}

// ---------------------------------------------------------------- KPIs

/** The person's KPI tiles (P1-T10 Overview): the same chat here as on the scorecard (N19). */
export async function HomeKpis({ ctx }: { ctx: HomeContext }) {
  await requireMe();
  const scorecard = await loadScorecard(ctx.me.person.id);
  return (
    <section
      aria-labelledby="overview-kpis"
      data-home-section="kpis"
      className={cn("flex flex-col gap-3")}
    >
      <h2 id="overview-kpis" className="text-lg font-semibold">
        Your KPIs
      </h2>
      {/* G-10: a scorecard that could not be read says so, never vanishes. */}
      {!scorecard || scorecard === "error" ? (
        <NotLoaded what="Your KPIs" />
      ) : scorecard.tiles.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No KPIs are defined for your role yet. They show here once they are.
        </p>
      ) : (
        <ScorecardTiles
          scorecard={scorecard}
          pageKey="performance"
          headingLevel={3}
        />
      )}
    </section>
  );
}
