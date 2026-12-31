import { BackLink } from "@/components/layout/BackLink";
import type { Metadata } from "next";
import Link from "next/link";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { Section } from "@/components/data/Section";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { AlertLink } from "@/components/alerts/AlertLink";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { requireMe } from "@/lib/auth/require-me";
import { isTop } from "@/lib/top";
import { enumLabel } from "@/lib/enums";
import { formatDateTime, MISSING, MISSING_LABEL, oneStop } from "@/lib/format";
import { TaskActions } from "../_components/TaskActions";
import { TaskEditForm } from "../_components/TaskEditForm";
import { TaskHistory } from "../_components/TaskHistory";
import { TaskSowLine } from "../_components/TaskSowLine";
import { EFFORT_LABEL, taskLabel } from "../_components/TaskList";
import { brandText, tasksAccess } from "../_lib/access";
import {
  loadFormOptions,
  loadPeopleNames,
  loadProjectOptions,
  loadSowLines,
  loadTask,
  loadTaskEdit,
  loadTaskOrigin,
  mayEditTask,
} from "../_lib/data";
import { isOpenStatus, movesFor } from "../_lib/moves";
import { namedIn } from "../_lib/opened";
import { editFieldsOf } from "../_lib/schema";
import { AlertBadge } from "../_shared/AlertBadge";
import { loadAlertBadges } from "../_shared/alert-badges";

type Params = Promise<{ key: string }>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { key } = await params;
  return {
    title: `${decodeURIComponent(key).slice(0, 40)} · Tasks · Kiganto OS`,
  };
}

function Fact({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{children}</dd>
    </div>
  );
}

/**
 * /tasks/[key] (docs/09 §4): the task, its status buttons, its reviews and
 * its history (task_events). A task that does not exist and a task the
 * person may not see look the same (no oracle, P1-T04 L-1 class).
 */
export default async function TaskPage({ params }: { params: Params }) {
  const me = await requireMe();
  const access = tasksAccess(me.role);
  const { key: rawKey } = await params;
  const key = decodeURIComponent(rawKey);
  const above = (
    <BackLink
      href="/tasks"
      className="text-link w-fit text-sm underline-offset-4 hover:underline"
    >
      Back to tasks
    </BackLink>
  );
  const load = await loadTask(key);
  if (load.state === "error") {
    return (
      <Page>
        <PageHead
          above={above}
          title={`Task ${key}`}
          lede="One piece of work, with its owner, its due time and its history."
        />
        <ErrorState description="This task could not be loaded. Nothing that was saved is lost. Try again in a moment." />
      </Page>
    );
  }
  if (load.state === "missing") {
    return (
      <Page>
        <PageHead
          title={`Task ${key}`}
          lede="One piece of work, with its owner, its due time and its history."
        />
        <NoAccess
          title="Task not found"
          actions={
            <Link
              href="/tasks"
              className={buttonVariants({ variant: "outline" })}
            >
              Go to tasks
            </Link>
          }
        >
          There is no task {key} that you can see. It may belong to another
          team, or the link may be wrong. Ask the person who sent it, or your
          team lead.
        </NoAccess>
      </Page>
    );
  }

  const { task, events, reviews } = load;
  const now = new Date();
  const [options, names, alerts, edit, origin] = await Promise.all([
    loadFormOptions(),
    loadPeopleNames(namedIn(events)),
    loadAlertBadges("task", [task.id]),
    loadTaskEdit(task),
    loadTaskOrigin(task),
  ]);
  const projects = edit.rights === "all" ? await loadProjectOptions() : [];
  const isAssignee = task.assignee_id === me.person.id;
  const moves = movesFor(me, task);
  // The approvers link it, never its assignee (guard_tasks, P2-T04) unless they
  // are the Business Head or the Founder.
  const mayLink =
    access === "work" &&
    (!isAssignee || isTop(me.role)) &&
    (me.role !== "sales_head" || task.heads === true) &&
    task.brand_id !== null &&
    (await mayEditTask(task.id));
  const sowLines = mayLink ? await loadSowLines(task.brand_id ?? "") : [];
  const overdue =
    isOpenStatus(task.status) &&
    new Date(task.due_at).getTime() < now.getTime();
  const label = taskLabel(task);

  return (
    <Page>
      <PageHead
        above={above}
        title={
          <>
            <span className="tabular-nums">{task.key}</span> {task.title}
          </>
        }
        lede={oneStop(
          `Assigned by ${task.assigner?.name ?? MISSING}. Reviewer: ${task.reviewer?.name ?? "not named yet"}. Due ${formatDateTime(task.due_at, { now })}.`,
        )}
      >
        <div className="group/badge flex flex-wrap items-center gap-2">
          <span data-task-status="">
            <StatusChip enumName="task_status" value={task.status} />
          </span>
          <ThreadBadge
            recordType="task"
            recordId={task.id}
            label={label}
            startPageKey={`task:${task.key}`}
            goTo={`/tasks/${encodeURIComponent(task.key)}`}
            place={task.department ?? undefined}
          />
          <AlertBadge label={task.key} count={alerts.get(task.id)} />
        </div>
      </PageHead>

      {alerts.has(task.id) ? (
        <RecordAlerts
          recordType="task"
          recordId={task.id}
          what="task"
          path={`/tasks/${encodeURIComponent(task.key)}`}
          pageKey="tasks"
        />
      ) : null}

      <Cols
        className="gap-9 lg:gap-x-5"
        main={
          <>
            {task.status === "blocked" ? (
              <p
                role="status"
                className="border-l-status-critical bg-card rounded-xl border border-l-3 px-4 py-3 text-sm wrap-anywhere"
              >
                Blocked: {task.blocked_reason ?? MISSING}. Needed from{" "}
                {task.blocked_needed_from?.name ?? MISSING}.
              </p>
            ) : null}
            {task.status === "cancelled" ? (
              <p
                role="status"
                className="bg-card rounded-xl border px-4 py-3 text-sm wrap-anywhere"
              >
                Cancelled: {task.cancelled_reason ?? MISSING}
              </p>
            ) : null}
            {options === null ? (
              <ErrorState description="The status buttons could not be loaded. Try again in a moment." />
            ) : (
              <TaskActions
                taskId={task.id}
                taskKey={task.key}
                moves={moves}
                people={options.people}
              />
            )}
            <Section id="task-facts" title="Details">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                <Fact label="Assignee">{task.assignee?.name ?? MISSING}</Fact>
                <Fact label="Reviewer">
                  {task.reviewer?.name ?? "No reviewer yet"}
                </Fact>
                <Fact label="Assigned by">
                  {task.assigner?.name ?? MISSING}
                </Fact>
                <Fact label="Due (IST)">
                  <span
                    className={
                      overdue ? "text-status-critical font-medium" : undefined
                    }
                  >
                    {formatDateTime(task.due_at, { now })}
                    {overdue ? " · overdue" : ""}
                  </span>
                </Fact>
                <Fact label="Priority">
                  <StatusChip enumName="priority" value={task.priority} />
                </Fact>
                <Fact label="Effort">{EFFORT_LABEL[task.effort]}</Fact>
                <Fact label="Department">{task.department ?? MISSING}</Fact>
                <Fact label="Brand">
                  {brandText(task.brand_id, task.brand)}
                </Fact>
                <Fact label="Project">
                  {task.project ? (
                    <Link
                      href={`/projects/${encodeURIComponent(task.project.code)}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      {task.project.code} {task.project.name}
                    </Link>
                  ) : task.project_id ? (
                    "Hidden from you"
                  ) : (
                    "No project"
                  )}
                </Fact>
                <Fact label="SOW line">
                  {task.sow_item?.deliverable ??
                    (task.sow_item_id ? "Hidden from you" : "Not linked")}
                </Fact>
                <Fact label="Source">
                  {task.source === "alert" && task.source_ref ? (
                    <AlertLink
                      alertId={task.source_ref}
                      href={`/tasks/${encodeURIComponent(task.key)}?alert=${task.source_ref}`}
                      className="text-link underline underline-offset-4"
                    >
                      {enumLabel("task_source", task.source)}
                    </AlertLink>
                  ) : origin.decision ? (
                    <Link
                      href={`/decisions/${origin.decision.id}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      Decision: {origin.decision.title}
                    </Link>
                  ) : origin.handoff ? (
                    <Link
                      href={`/handoffs/${origin.handoff.id}`}
                      className="text-link underline-offset-4 hover:underline"
                    >
                      Handoff: {origin.handoff.label}
                    </Link>
                  ) : task.source ? (
                    enumLabel("task_source", task.source)
                  ) : (
                    MISSING
                  )}
                </Fact>
                <Fact label="Evidence">
                  {task.deliverable_url &&
                  /^https?:\/\//i.test(task.deliverable_url) ? (
                    <a
                      href={task.deliverable_url}
                      rel="noopener noreferrer"
                      target="_blank"
                      className="text-link break-all underline-offset-4 hover:underline"
                    >
                      {task.deliverable_url}
                    </a>
                  ) : task.deliverable_url ? (
                    <span className="break-all">{task.deliverable_url}</span>
                  ) : (
                    "No link yet"
                  )}
                </Fact>
                <Fact label="First pass">
                  {task.first_pass === null
                    ? MISSING_LABEL.notReviewed
                    : task.first_pass
                      ? "Yes, approved in round 1"
                      : "No, changes were requested"}
                </Fact>
              </dl>
              {sowLines === null ? (
                <p className="text-muted-foreground mt-4 text-sm">
                  The SOW lines could not be loaded, so the task cannot be
                  linked just now. Reload the page in a moment.
                </p>
              ) : sowLines.length > 0 || (mayLink && task.sow_item_id) ? (
                <div className="mt-4">
                  <TaskSowLine
                    task={{ id: task.id, sow_item_id: task.sow_item_id }}
                    lines={sowLines}
                  />
                </div>
              ) : null}
              {task.description ? (
                <div className="mt-4">
                  <h3 className="text-muted-foreground text-xs">
                    Expected outcome
                  </h3>
                  <p className="text-sm whitespace-pre-line">
                    {task.description}
                  </p>
                </div>
              ) : null}
              {task.acceptance_criteria ? (
                <div className="mt-4">
                  <h3 className="text-muted-foreground text-xs">
                    How it will be checked
                  </h3>
                  <p className="text-sm whitespace-pre-line">
                    {task.acceptance_criteria}
                  </p>
                </div>
              ) : null}
            </Section>
            {edit.assignee ? (
              <p role="status" className="rounded-lg border px-3 py-2 text-sm">
                {edit.assignee === "left"
                  ? `${task.assignee?.name ?? "The assignee"} has left. Give the task to somebody else.`
                  : `${task.assignee?.name ?? "The assignee"} cannot open the client of this task. They see the task, not the client's page. Add them to the client's team, or give the task to somebody who is on it.`}
              </p>
            ) : null}
            {edit.rights !== "none" && options !== null ? (
              <details className="bg-card rounded-xl border p-4">
                <summary className="cursor-pointer text-base font-semibold">
                  {edit.rights === "hand_on"
                    ? "Hand the task to somebody else"
                    : "Edit the task"}
                </summary>
                <div className="mt-4 flex flex-col gap-4">
                  {edit.rights === "hand_on" ? (
                    <p className="text-muted-foreground text-sm">
                      Recurring work comes to you as the lead of the department.
                      You can give it to somebody until the work starts.
                      {task.status === "acknowledged"
                        ? " You accepted this one already, so somebody else approves it later."
                        : ""}
                    </p>
                  ) : null}
                  <TaskEditForm
                    taskId={task.id}
                    rights={edit.rights}
                    inReview={
                      task.status === "submitted" ||
                      task.status === "under_review"
                    }
                    stays={edit.stays}
                    task={editFieldsOf(task)}
                    people={options.people}
                    departments={options.departments}
                    brands={options.brands}
                    projects={projects}
                    names={{
                      assignee: task.assignee?.name ?? "The assignee",
                      reviewer: task.reviewer?.name ?? "The reviewer",
                      brand: brandText(task.brand_id, task.brand),
                      project: task.project
                        ? `${task.project.name} (${task.project.code})`
                        : "A project you cannot open",
                    }}
                  />
                </div>
              </details>
            ) : null}
          </>
        }
        side={
          <>
            <Section id="task-reviews" title="Reviews">
              {reviews.length === 0 ? (
                <p className="text-muted-foreground text-sm">
                  Not reviewed yet. Each review decision shows here with its
                  round.
                </p>
              ) : (
                <ol
                  className="flex flex-col divide-y"
                  aria-label="Review decisions, oldest first"
                >
                  {reviews.map((review) => (
                    <li
                      key={review.id}
                      className="py-2 text-sm first:pt-0 last:pb-0"
                    >
                      <span className="font-medium">Round {review.round}</span>:{" "}
                      <StatusChip
                        enumName="review_decision"
                        value={review.decision}
                      />{" "}
                      by {review.reviewer?.name ?? MISSING},{" "}
                      {formatDateTime(review.decided_at, { now })}
                      {review.score !== null
                        ? `, score ${review.score} of 5`
                        : ""}
                      {review.note ? (
                        <p className="text-muted-foreground mt-1 whitespace-pre-line">
                          {review.note}
                        </p>
                      ) : null}
                    </li>
                  ))}
                </ol>
              )}
            </Section>
            <Section id="task-history" title="History">
              <TaskHistory
                task={task}
                events={[...events].reverse()}
                names={names}
                now={now}
              />
            </Section>
            <Section id="task-steps" title="Steps (IST)">
              <dl className="grid grid-cols-2 gap-4">
                <Fact label="Acknowledged">
                  {formatDateTime(task.acknowledged_at, {
                    now,
                    missing: "Not yet",
                  })}
                </Fact>
                <Fact label="Started">
                  {formatDateTime(task.started_at, { now, missing: "Not yet" })}
                </Fact>
                <Fact label="Submitted">
                  {formatDateTime(task.submitted_at, {
                    now,
                    missing: "Not yet",
                  })}
                </Fact>
                <Fact label="First review">
                  {formatDateTime(task.reviewed_at, {
                    now,
                    missing: MISSING_LABEL.notReviewed,
                  })}
                </Fact>
                <Fact label="Approved">
                  {formatDateTime(task.approved_at, {
                    now,
                    missing: "Not yet",
                  })}
                </Fact>
                <Fact label="Closed">
                  {formatDateTime(task.closed_at, { now, missing: "Not yet" })}
                </Fact>
              </dl>
            </Section>
          </>
        }
      />
    </Page>
  );
}
