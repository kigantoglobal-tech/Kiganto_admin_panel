import type { AppRole, EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";
import { tasksAccess } from "./access";

/**
 * Which status moves the task page offers (docs/02 F8, docs/04 §4). UI only:
 * the database decides every move (guard_tasks and work_tasks_flow, G-04),
 * so a button shown here can still be refused, and the page says why.
 */
export type TaskStatus = EnumValue<"task_status">;

/** What the move needs before it can be sent. */
export type MoveNeed =
  /** Nothing: one click. */
  | "none"
  /** A reason (cancelled). */
  | "reason"
  /** A reason and the person who can unblock it (blocked). */
  | "blocked"
  /** A note saying what to change (changes requested). */
  | "note"
  /** An optional note and an optional 1-5 score (approved). */
  | "approve"
  /** An optional evidence link (submitted). */
  | "submit";

export interface Move {
  to: TaskStatus;
  label: string;
  need: MoveNeed;
  /** The main move of the step, shown as the primary button. */
  primary?: boolean;
}

export interface MoveContext {
  status: TaskStatus;
  /** The signed-in person is the task's assignee. */
  isAssignee: boolean;
  /** The signed-in person filed the task. */
  isAssigner: boolean;
  /** The signed-in person is the task's named reviewer. */
  isReviewer: boolean;
  /** They check the assignee's work and nothing else on it (public.can_check_task). */
  checks?: boolean;
  /** The Head of Sales changes this task: they gave it, or it is one of their people's (public.can_head_task). */
  heads?: boolean;
  role: AppRole;
}

/** Roles that may approve or cancel tasks in their scope (docs/04 §3 "Tasks and projects" W). */
const APPROVER_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "team_lead",
  "account_manager",
];

const OPEN: readonly TaskStatus[] = [
  "draft",
  "assigned",
  "acknowledged",
  "in_progress",
  "blocked",
  "submitted",
  "under_review",
  "changes_requested",
];

export function isOpenStatus(status: TaskStatus): boolean {
  return OPEN.includes(status);
}

/** The assignee's work steps (guard_tasks, "assignee side"). */
function assigneeMoves(ctx: MoveContext): Move[] {
  switch (ctx.status) {
    case "draft":
      return ctx.isAssigner
        ? [
            {
              to: "assigned",
              label: "Start as assigned",
              need: "none",
              primary: true,
            },
          ]
        : [];
    case "assigned":
      return [
        {
          to: "acknowledged",
          label: "Acknowledge",
          need: "none",
          primary: true,
        },
        { to: "in_progress", label: "Start work", need: "none" },
      ];
    case "acknowledged":
      return [
        { to: "in_progress", label: "Start work", need: "none", primary: true },
      ];
    case "in_progress":
      return [
        {
          to: "submitted",
          label: "Submit for review",
          need: "submit",
          primary: true,
        },
        { to: "blocked", label: "Mark blocked", need: "blocked" },
      ];
    case "blocked":
      return [
        {
          to: "in_progress",
          label: "Resume work",
          need: "none",
          primary: true,
        },
      ];
    case "changes_requested":
      return [
        {
          to: "in_progress",
          label: "Start the changes",
          need: "none",
          primary: true,
        },
      ];
    case "approved":
      return [{ to: "closed", label: "Close", need: "none", primary: true }];
    default:
      return [];
  }
}

/** What the Head of Sales may do with a task they gave to another team (Q-50): the work and the decision are not theirs. */
const GIVES: readonly TaskStatus[] = ["assigned", "cancelled"];

/** What somebody may do who only checks the work (Q-48): no handing out, no cancelling. */
const CHECKS: readonly TaskStatus[] = [
  "under_review",
  "approved",
  "changes_requested",
  "closed",
];

/** The approvers' decisions (the reviewer and the scope writers who are not the assignee). */
function approverMoves(ctx: MoveContext): Move[] {
  const moves: Move[] = [];
  if (ctx.status === "draft") {
    moves.push({
      to: "assigned",
      label: "Assign",
      need: "none",
      primary: true,
    });
  }
  if (ctx.status === "submitted") {
    moves.push({ to: "under_review", label: "Start review", need: "none" });
  }
  if (ctx.status === "submitted" || ctx.status === "under_review") {
    moves.push(
      { to: "approved", label: "Approve", need: "approve", primary: true },
      { to: "changes_requested", label: "Request changes", need: "note" },
    );
  }
  if (ctx.status === "approved") {
    moves.push({ to: "closed", label: "Close", need: "none", primary: true });
  }
  if (isOpenStatus(ctx.status)) {
    moves.push({ to: "cancelled", label: "Cancel task", need: "reason" });
  }
  if (ctx.status === "cancelled") {
    moves.push({ to: "assigned", label: "Re-open", need: "none" });
  }
  return moves;
}

/** The moves to offer the signed-in person on this task, primary first. */
export function availableMoves(ctx: MoveContext): Move[] {
  if (ctx.isAssignee) {
    // The Business Head and the Founder also decide on a task of their own
    // (docs/04 §3 note 15): the step of the work first, then the decisions.
    if (!isTop(ctx.role)) return assigneeMoves(ctx);
    const work = assigneeMoves(ctx);
    return [
      ...work,
      ...approverMoves(ctx).filter(
        (move) => !work.some((step) => step.to === move.to),
      ),
    ];
  }
  // The Head of Sales sees more tasks than they change, so not by the role.
  if (ctx.role === "sales_head")
    return approverMoves(ctx).filter(
      (move) =>
        (ctx.heads && (ctx.checks || GIVES.includes(move.to))) ||
        (ctx.checks && CHECKS.includes(move.to)),
    );
  if (ctx.isReviewer || APPROVER_ROLES.includes(ctx.role)) {
    return approverMoves(ctx);
  }
  if (ctx.checks)
    return approverMoves(ctx).filter((move) => CHECKS.includes(move.to));
  return [];
}

/**
 * The moves on one task for the signed-in person. The roles that file no task
 * make the assignee's moves on their own (D9 (a)), and decide on the work they
 * check (Q-48).
 */
export function movesFor(
  me: { person: { id: string }; role: AppRole },
  task: {
    status: TaskStatus;
    assignee_id: string;
    assigned_by: string;
    reviewer_id: string | null;
    checks?: boolean;
    heads?: boolean;
  },
): Move[] {
  const works = tasksAccess(me.role) === "work";
  const isAssignee = task.assignee_id === me.person.id;
  if (!works && !isAssignee && !task.checks) return [];
  return availableMoves({
    status: task.status,
    isAssignee,
    isAssigner: works && task.assigned_by === me.person.id,
    isReviewer: works && task.reviewer_id === me.person.id,
    checks: task.checks,
    heads: task.heads,
    role: me.role,
  });
}
