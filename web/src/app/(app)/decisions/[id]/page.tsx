import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { tasksAccess } from "@/app/(app)/tasks/_lib/access";
import { requireMe } from "@/lib/auth/require-me";
import { formatDateTime } from "@/lib/format";
import { DecideForm } from "../_components/DecisionForms";
import { DecisionBadges, DecisionNeededBy } from "../_components/DecisionTable";
import {
  decisionsAccess,
  loadDecision,
  loadFollowUpTasks,
  loadDecisionRemarkKeys,
} from "../_lib/data";
import { ageText, istToday, loadRecordAlerts, UUID } from "../_lib/registers";

export const metadata: Metadata = { title: "Decision · Kiganto OS" };

function NotFound() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-semibold">Decision</h1>
      <NoAccess
        title="This decision is not available"
        actions={
          <Link
            href="/decisions"
            className={buttonVariants({ variant: "outline" })}
          >
            Back to decisions
          </Link>
        }
      >
        It does not exist, or it was raised by someone else. Decisions are read
        by the Founder, the Business Head and the person who raised them.
      </NoAccess>
    </div>
  );
}

function Block({ label, text }: { label: string; text: string | null }) {
  return (
    <div className="flex flex-col gap-1">
      <h2 className="text-muted-foreground text-sm font-medium">{label}</h2>
      <p className="text-sm whitespace-pre-wrap">
        {text?.trim() || "Not written"}
      </p>
    </div>
  );
}

/** One decision: what is asked, by when, for whom; the Founder or Business Head decides here. */
export default async function DecisionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const me = await requireMe();
  const { id } = await params;
  if (!UUID.test(id)) return <NotFound />;
  const row = await loadDecision(id);
  if (row === "error") {
    return (
      <ErrorState description="The decision could not be loaded. Try again in a moment." />
    );
  }
  if (!row) return <NotFound />;
  const today = istToday();
  const [alerts, remarks, tasks] = await Promise.all([
    loadRecordAlerts("decision", [row.id]),
    loadDecisionRemarkKeys([row]),
    loadFollowUpTasks(row.id),
  ]);
  const canDecide = decisionsAccess(me.role) === "decide";
  return (
    <div className="flex flex-col gap-5" data-decision-id={row.id}>
      <div>
        <Link
          href="/decisions"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to decisions
        </Link>
        <div className="mt-1 flex flex-wrap items-center gap-2">
          <h1 className="text-2xl font-semibold">{row.title}</h1>
          <StatusChip enumName="decision_status" value={row.status} />
          <DecisionBadges
            row={row}
            remark={remarks.get(row.id)}
            alerts={alerts}
          />
        </div>
      </div>
      <dl className="grid max-w-2xl grid-cols-[10rem_1fr] gap-x-4 gap-y-2 text-sm">
        <dt className="text-muted-foreground">Decider</dt>
        <dd>{row.decider?.name ?? "Not named"}</dd>
        <dt className="text-muted-foreground">Raised by</dt>
        <dd>
          {row.owner?.name ?? "Someone"}, {formatDateTime(row.created_at)} (
          {ageText(row.created_at)} ago)
        </dd>
        <dt className="text-muted-foreground">Needed by</dt>
        <dd>
          <DecisionNeededBy row={row} today={today} />
        </dd>
        <dt className="text-muted-foreground">Brand</dt>
        <dd>{row.brand?.name ?? "No brand"}</dd>
        <dt className="text-muted-foreground">Decided</dt>
        <dd>
          {row.decided_at
            ? formatDateTime(row.decided_at)
            : row.status === "decided"
              ? "Decided, time not recorded"
              : "Not yet"}
        </dd>
      </dl>
      <div className="grid max-w-3xl grid-cols-1 gap-4">
        <Block label="Context" text={row.context} />
        <Block label="Options considered" text={row.options} />
        <Block label="Recommendation" text={row.recommendation} />
        <Block label="Impact if delayed" text={row.impact_if_delayed} />
        {row.status === "decided" ? (
          <Block label="Decision" text={row.decision} />
        ) : null}
      </div>
      {row.status === "decided" || tasks === null || tasks.length > 0 ? (
        <section
          aria-labelledby="follow-up-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="follow-up-heading" className="text-lg font-semibold">
            Follow-up tasks
          </h2>
          {tasks === null ? (
            <p role="status" className="text-muted-foreground text-sm">
              The tasks could not be loaded. Try again in a moment.
            </p>
          ) : tasks.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No task that you can see follows from this decision yet.
            </p>
          ) : (
            <ul className="flex flex-col gap-2 text-sm">
              {tasks.map((task) => (
                <li
                  key={task.id}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <Link
                    href={`/tasks/${encodeURIComponent(task.key)}`}
                    className="text-link underline-offset-4 hover:underline"
                  >
                    {task.key} · {task.title}
                  </Link>
                  <StatusChip enumName="task_status" value={task.status} />
                  <span className="text-muted-foreground">
                    {task.assignee?.name ?? "Someone"}, due{" "}
                    {formatDateTime(task.due_at)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {row.status === "decided" && tasksAccess(me.role) === "work" ? (
            <Link
              href={`/tasks/new?decision=${row.id}`}
              className={buttonVariants({
                variant: "outline",
                className: "w-fit",
              })}
            >
              Create follow-up task
            </Link>
          ) : null}
        </section>
      ) : null}
      {canDecide ? (
        <section
          aria-labelledby="decide-heading"
          className="flex flex-col gap-3"
        >
          <h2 id="decide-heading" className="text-lg font-semibold">
            Your decision
          </h2>
          <DecideForm
            id={row.id}
            current={{
              status: row.status,
              decision: row.decision,
              required_by: row.required_by,
              updated_at: row.updated_at,
            }}
          />
        </section>
      ) : (
        <p className="text-muted-foreground text-sm">
          The Founder or the Business Head decides this. You will see the answer
          here.
        </p>
      )}
    </div>
  );
}
