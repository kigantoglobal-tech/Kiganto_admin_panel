import { MessageCircleWarning } from "lucide-react";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { keyId } from "@/components/threads/model";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { AlertBadge } from "../../../tasks/_shared/AlertBadge";
import type { AlertBadgeCount } from "../../../tasks/_shared/alert-badges";
import {
  ACTIVE_LIMIT,
  CLOSED_LIMIT,
  type IssuesLoad,
  loadIssues,
} from "./IssuesData";
import {
  IssueActions,
  IssueFocus,
  IssueLogForm,
  IssueNotices,
} from "./IssuesForms";
import {
  closersText,
  type IssueRow,
  NO_LOGIN,
  responseText,
  roundText,
  shortSummary,
} from "./IssuesModel";

interface Brand {
  id: string;
  slug: string;
  name: string;
}

/**
 * Client issues of one brand (P2-T07, docs/02 F14): log, assign, answer,
 * resolve, reopen, with the time each must be answered by. Everyone who can
 * open the brand reads them; the brand's writers (`mayEdit`, can_edit_brand)
 * change them (docs/04 §3), and the others are told who that is.
 * `issueParam` is the page's ?issue=<id>: that issue is outlined and brought
 * into view (the client_issue_sla alert links here).
 */
export async function IssuesSection({
  brand,
  mayEdit,
  issueParam,
}: {
  brand: Brand;
  mayEdit: boolean;
  issueParam?: string;
}) {
  await requireMe();
  const focus = issueParam?.toLowerCase();
  const load = await loadIssues(brand.id, mayEdit, focus);
  return (
    <section
      id="issues"
      aria-labelledby="issues-heading"
      className="flex flex-col gap-4"
      data-issues={load.state}
    >
      <div className="flex flex-col gap-1">
        <h2 id="issues-heading" className="text-lg font-semibold">
          Client issues
        </h2>
        <p className="text-muted-foreground max-w-2xl text-sm">
          Questions and complaints from {brand.name}, and when each must be
          answered. The time counts working hours only.
        </p>
      </div>
      {load.state === "no_access" ? (
        <NoAccess title="You do not have access to these issues">
          Client issues are shown to the people who can open the brand.
        </NoAccess>
      ) : load.state === "error" ? (
        <ErrorState description="The client issues could not be loaded. Try again in a moment." />
      ) : (
        <Lists brand={brand} load={load} focus={focus} />
      )}
    </section>
  );
}

function Lists({
  brand,
  load,
  focus,
}: {
  brand: Brand;
  load: Extract<IssuesLoad, { state: "ok" }>;
  focus?: string;
}) {
  const now = new Date();
  const item = (issue: IssueRow) => (
    <IssueItem
      key={issue.id}
      brand={brand}
      issue={issue}
      alert={load.alerts.get(issue.id)}
      focused={issue.id === focus}
      now={now}
      load={load}
    />
  );
  const focused = [...load.active, ...load.closed].some((i) => i.id === focus);
  return (
    <IssueNotices>
      {load.canWrite ? (
        <IssueLogForm
          brandId={brand.id}
          owners={load.owners}
          departments={load.departments}
          defaultOwner={load.accountManager?.id ?? null}
        />
      ) : (
        <p className="text-muted-foreground max-w-2xl text-sm" data-closers="">
          {closersText(load.accountManager?.name ?? null)}
        </p>
      )}
      {focus && !focused ? (
        <p role="status" className="text-muted-foreground text-sm">
          The issue in the link is not on this brand.
        </p>
      ) : null}
      {load.active.length === 0 ? (
        <EmptyState
          title="No open client issues"
          headingLevel={3}
          icon={MessageCircleWarning}
        >
          {load.canWrite
            ? "Log one when the client asks or complains about something."
            : "They appear here when the brand's Account Manager logs one."}
        </EmptyState>
      ) : (
        <ul aria-label="Open client issues" className="flex flex-col gap-3">
          {load.active.map(item)}
        </ul>
      )}
      {load.activeCut ? (
        <p className="text-muted-foreground text-sm">
          Only the first {ACTIVE_LIMIT} open issues are shown.
        </p>
      ) : null}
      {load.closed.length > 0 ? (
        <details open={load.closed.some((i) => i.id === focus)}>
          <summary className="cursor-pointer text-sm font-medium">
            Resolved and cancelled issues
          </summary>
          <ul
            aria-label="Resolved and cancelled client issues"
            className="mt-3 flex flex-col gap-3"
          >
            {load.closed.map(item)}
          </ul>
          {load.closedCut ? (
            <p className="text-muted-foreground mt-3 text-sm">
              Only the {CLOSED_LIMIT} changed most recently are shown.
            </p>
          ) : null}
        </details>
      ) : null}
      {focus && focused ? <IssueFocus elementId={`issue-${focus}`} /> : null}
    </IssueNotices>
  );
}

function IssueItem({
  brand,
  issue,
  alert,
  focused,
  now,
  load,
}: {
  brand: Brand;
  issue: IssueRow;
  alert?: AlertBadgeCount;
  focused: boolean;
  now: Date;
  load: Extract<IssuesLoad, { state: "ok" }>;
}) {
  const response = responseText(issue, now);
  // Known to the brand's writers only, who can pick someone else.
  const noLogin = load.owners.some(
    (o) => o.id === issue.owner?.id && !o.hasLogin,
  );
  // An issue is not a remark record type: its remarks sit on the brand,
  // anchored to the issue (docs/03 §1 anchors), like a blocker's.
  const anchor = `client_issue:${issue.id}`;
  return (
    <li
      id={`issue-${issue.id}`}
      data-issue={issue.status}
      data-remark-anchor={keyId({
        recordType: "brand",
        recordId: brand.id,
        pageKey: null,
        anchor,
      })}
      className={cn(
        "group/badge bg-card flex flex-col gap-3 rounded-xl border p-4",
        focused && "ring-ring ring-2",
      )}
    >
      <div className="flex flex-wrap items-start gap-2">
        <h3 className="min-w-0 flex-1 basis-60 text-sm font-medium break-words whitespace-pre-line">
          {issue.summary}
        </h3>
        <StatusChip enumName="severity" value={issue.severity} />
        <StatusChip enumName="issue_status" value={issue.status} />
        <AlertBadge label="this issue" count={alert} />
        <ThreadBadge
          recordType="brand"
          recordId={brand.id}
          anchor={anchor}
          label={`${brand.name} · client issue: ${shortSummary(issue.summary)}`}
          startPageKey={`brand:${brand.slug}`}
          goTo={`/brands/${encodeURIComponent(brand.slug)}?issue=${issue.id}`}
        />
      </div>
      <p
        data-late={response.late}
        className={cn(
          "text-sm",
          response.late
            ? "text-status-critical font-medium"
            : "text-muted-foreground",
        )}
      >
        {response.text}
      </p>
      <dl className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-sm">
        <Fact label="Who answers">
          {issue.owner?.name ?? "Not assigned"}
          {noLogin ? `, ${NO_LOGIN}` : ""}
        </Fact>
        <Fact label="Department">
          {issue.department?.name ?? "No department"}
        </Fact>
        <Fact label="Raised">
          {formatDateTime(issue.raised_on, { now })}
          {issue.channel
            ? `, ${enumLabel("contact_channel", issue.channel)}`
            : ""}
        </Fact>
        {issue.reopened_at ? (
          <Fact label="Reopened">
            {formatDateTime(issue.reopened_at, { now })}
          </Fact>
        ) : null}
        {issue.resolved_at ? (
          <Fact label="Resolved">
            {formatDateTime(issue.resolved_at, { now })}
          </Fact>
        ) : null}
      </dl>
      {issue.earlier_rounds.length > 0 ? (
        <details className="text-sm">
          <summary className="w-fit cursor-pointer font-medium">
            Before it was reopened
          </summary>
          <ol className="text-muted-foreground mt-2 flex flex-col gap-1">
            {issue.earlier_rounds.map((round, index) => (
              <li key={round.opened_at}>
                {roundText(round, index === 0, now)}
              </li>
            ))}
          </ol>
        </details>
      ) : null}
      {!load.canWrite &&
      issue.owner?.id === load.meId &&
      (issue.status === "open" || issue.status === "responded") ? (
        <p className="text-sm" data-owner-note="">
          You answer this one. Tell{" "}
          {load.accountManager?.name ?? "the brand's Account Manager"} when the
          client has {issue.responded_at ? "a solution" : "an answer"}, so they
          can record it.
        </p>
      ) : null}
      {load.canWrite ? (
        <IssueActions
          issue={issue}
          owners={load.owners}
          departments={load.departments}
        />
      ) : null}
    </li>
  );
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex gap-1.5">
      <dt>{label}:</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}
