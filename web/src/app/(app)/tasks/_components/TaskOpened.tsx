import Link from "next/link";
import { LinkChips } from "@/components/data/LinkChips";
import { buttonVariants } from "@/components/ui/button";
import { formatDateTime, MISSING } from "@/lib/format";
import { safeHref } from "@/app/(app)/brands/_lib/brand";
import { DONE_STATUSES } from "../_lib/list";
import type { OpenedTask } from "../_lib/opened";
import { TaskActions } from "./TaskActions";
import { TaskHistory } from "./TaskHistory";
import { taskLabel } from "./TaskList";
import { TaskRemarks } from "./TaskRemarks";

/**
 * What stands under a row when it is opened (P:1235-1241): the facts, what
 * blocks it, the links of its brand and what the reader can do now on the
 * left, the last steps on the right. The long forms are on the task's page.
 */
export function TaskOpened({
  opened,
  now,
  headingLevel = 2,
}: {
  opened: OpenedTask;
  now: Date;
  /** 3 where the table stands under a heading of its own. */
  headingLevel?: 2 | 3;
}) {
  const { task, events, older, names, moves, people, links } = opened;
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const Sub = headingLevel === 2 ? "h3" : "h4";
  const evidence = task.deliverable_url ? safeHref(task.deliverable_url) : null;
  return (
    <div
      data-task-opened={task.key}
      className="bg-surface-2 grid grid-cols-1 gap-x-6 gap-y-4 rounded-lg p-4 lg:grid-cols-2"
    >
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Heading className="text-base font-semibold wrap-anywhere">
            {task.title}
          </Heading>
          <p className="text-muted-foreground text-xs">
            Assigned by {task.assigner?.name ?? MISSING} · Reviewer{" "}
            {task.reviewer?.name ?? "not named yet"} · Due{" "}
            {formatDateTime(task.due_at, { now })}
          </p>
        </div>
        {task.status === "blocked" ? (
          <p className="border-l-status-critical bg-card rounded-lg border border-l-3 px-3 py-2 text-sm wrap-anywhere">
            <b className="font-semibold">Blocker:</b>{" "}
            {task.blocked_reason ?? MISSING}. Needed from{" "}
            {task.blocked_needed_from?.name ?? MISSING}.
          </p>
        ) : null}
        {task.status === "cancelled" ? (
          <p className="bg-card rounded-lg border px-3 py-2 text-sm wrap-anywhere">
            <b className="font-semibold">Cancelled:</b>{" "}
            {task.cancelled_reason ?? MISSING}
          </p>
        ) : null}
        {task.description ? (
          <p className="line-clamp-6 text-sm wrap-anywhere whitespace-pre-line">
            {task.description}
          </p>
        ) : null}
        {task.acceptance_criteria ? (
          <p className="line-clamp-6 text-sm wrap-anywhere whitespace-pre-line">
            <b className="font-medium">How it will be checked:</b>{" "}
            {task.acceptance_criteria}
          </p>
        ) : null}
        {evidence ? (
          <p className="text-sm wrap-anywhere">
            Evidence:{" "}
            <a
              href={evidence}
              target="_blank"
              rel="noopener noreferrer"
              className="text-link underline underline-offset-4"
            >
              {task.deliverable_url}
              <span className="sr-only"> (opens in a new tab)</span>
            </a>
          </p>
        ) : null}
        {links === null ? (
          <p className="text-muted-foreground text-xs">
            The links of {task.brand} could not be loaded.
          </p>
        ) : links.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <p aria-hidden="true" className="text-muted-foreground text-xs">
              {task.brand} links
            </p>
            <LinkChips label={`${task.brand} links`} links={links} />
          </div>
        ) : null}
        {moves.length > 0 ? (
          <TaskActions
            taskId={task.id}
            taskKey={task.key}
            moves={moves}
            people={people}
          />
        ) : (
          <p className="text-muted-foreground text-xs">
            {DONE_STATUSES.includes(task.status)
              ? "This task is done."
              : "There is nothing for you to do on it at this step."}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/tasks/${encodeURIComponent(task.key)}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Open the task
          </Link>
          <TaskRemarks
            taskId={task.id}
            taskKey={task.key}
            label={taskLabel(task)}
            place={task.department ?? undefined}
          />
        </div>
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <Sub className="text-base font-semibold">History</Sub>
        <TaskHistory
          task={task}
          events={events}
          names={names}
          now={now}
          older={older}
        />
      </div>
    </div>
  );
}
