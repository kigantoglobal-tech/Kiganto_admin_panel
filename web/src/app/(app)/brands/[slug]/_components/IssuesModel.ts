import type { EnumValue } from "@/lib/enums";
import { formatDateTime, istDateKey } from "@/lib/format";
import { SAVED_BEFORE_RULE } from "@/lib/once";

/**
 * Client issues (P2-T07, docs/02 F14): words and small rules, no I/O. The
 * database decides everything that counts (work_client_issues_flow, RLS); the
 * due time always comes from it (G-09), never from here.
 */

export type IssueStatus = EnumValue<"issue_status">;

/** The times of one round: from when it was raised or reopened until it was closed. */
export interface IssueRound {
  opened_at: string;
  due_at: string | null;
  responded_at: string | null;
  resolved_at: string | null;
  status: IssueStatus;
}

export interface IssueRow {
  id: string;
  summary: string;
  channel: EnumValue<"contact_channel"> | null;
  severity: EnumValue<"severity">;
  status: IssueStatus;
  raised_on: string;
  due_at: string | null;
  responded_at: string | null;
  resolved_at: string | null;
  /** When it was last reopened: the response time counts from here. */
  reopened_at: string | null;
  /** The rounds before that, oldest first. */
  earlier_rounds: IssueRound[];
  owner: { id: string; name: string } | null;
  department: { id: string; name: string } | null;
  /** As the database wrote it: an edit is saved only on the version it started from. */
  updated_at: string;
}

export interface Option {
  id: string;
  label: string;
}

/** Someone who may be named to answer an issue. */
export interface OwnerOption extends Option {
  /** False until their first sign-in: they cannot read the issue or be told yet. */
  hasLogin: boolean;
}

export const NO_LOGIN = "has not signed in yet";

/** The first words of an issue, to tell one from another in names and notices. */
export function shortSummary(summary: string): string {
  const line = summary.trim().replace(/\s+/g, " ");
  return line.length > 60 ? `${line.slice(0, 59).trimEnd()}…` : line;
}

/** Who closes an issue, in words: the brand's writers (docs/04 §3 Brands). */
export function closersText(accountManager: string | null): string {
  return `Only ${
    accountManager
      ? `the Account Manager (${accountManager})`
      : "the brand's Account Manager"
  }, the Head of Sales, the Business Head or the Founder can mark an issue answered, resolve it or reopen it.`;
}

export type IssueMove = "responded" | "resolved" | "open" | "cancelled";

/** The moves the database accepts from here, in the order they are offered. */
export function movesOf(
  issue: Pick<IssueRow, "status" | "earlier_rounds">,
): IssueMove[] {
  switch (issue.status) {
    case "open":
      return issue.earlier_rounds.some((round) => round.responded_at)
        ? ["responded", "resolved"]
        : ["responded", "resolved", "cancelled"];
    case "responded":
      return ["resolved"];
    default:
      return ["open"];
  }
}

export const MOVE_LABEL: Readonly<Record<IssueMove, string>> = {
  responded: "Mark answered",
  resolved: "Resolve",
  open: "Reopen",
  cancelled: "Cancel issue",
};

/**
 * Never answered: reopening only undoes the cancelling, and the time to
 * answer goes on as it was (docs/02 F14).
 */
export function keepsItsTime(
  issue: Pick<IssueRow, "status" | "responded_at" | "earlier_rounds">,
): boolean {
  return (
    issue.status === "cancelled" &&
    !issue.responded_at &&
    !issue.earlier_rounds.some((round) => round.responded_at)
  );
}

/** What is said once a move is saved: the issue itself may now be in the other list. */
export const MOVE_DONE: Readonly<Record<IssueMove, string>> = {
  responded: "is marked answered and stays open to solve.",
  resolved: "is resolved. It is with the closed issues below.",
  open: "is open again, and the time to answer starts now.",
  cancelled: "is cancelled. It is with the closed issues below.",
};

export interface TimeText {
  text: string;
  /** Past the response time, or answered after it. */
  late: boolean;
}

function late(due: string | null, at: Date): boolean {
  return due !== null && at.getTime() > new Date(due).getTime();
}

/** The response time in words. A missing due time says so (G-10). */
export function responseText(
  issue: Pick<IssueRow, "status" | "due_at" | "responded_at"> &
    Partial<Pick<IssueRow, "updated_at">>,
  now: Date,
): TimeText {
  if (issue.responded_at) {
    const when = formatDateTime(issue.responded_at, { now });
    if (!issue.due_at) {
      return {
        text: `Answered ${when}, response time not set`,
        late: false,
      };
    }
    const wasLate = late(issue.due_at, new Date(issue.responded_at));
    const due = formatDateTime(issue.due_at, { now });
    return {
      text: wasLate
        ? `Answered ${when}, late: it was due ${due}`
        : `Answered ${when}, in time`,
      late: wasLate,
    };
  }
  if (issue.status === "cancelled") {
    // A cancelled issue does not change any more, so its last change is the
    // cancelling: one that was already late then says so.
    return issue.updated_at && late(issue.due_at, new Date(issue.updated_at))
      ? {
          text: `Cancelled before an answer, late: it was due ${formatDateTime(issue.due_at, { now })}`,
          late: true,
        }
      : { text: "Cancelled before an answer", late: false };
  }
  if (!issue.due_at) return { text: "Response time not set", late: false };
  const due = formatDateTime(issue.due_at, { now });
  return late(issue.due_at, now)
    ? { text: `Not answered, was due ${due}`, late: true }
    : { text: `Answer due ${due}`, late: false };
}

/** One earlier round in words, the first one from when the client raised it. */
export function roundText(
  round: IssueRound,
  first: boolean,
  now: Date,
): string {
  return [
    `${first ? "Raised" : "Reopened"} ${formatDateTime(round.opened_at, { now })}`,
    responseText(round, now).text,
    ...(round.resolved_at
      ? [`Resolved ${formatDateTime(round.resolved_at, { now })}`]
      : []),
  ].join(". ");
}

const LOCAL = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)$/;

/** A datetime-local value read as India time; null when it is not a real time. */
export function istInputToIso(value: string): string | null {
  const match = LOCAL.exec(value.trim());
  if (!match) return null;
  const date = new Date(`${value.trim()}:00+05:30`);
  if (Number.isNaN(date.getTime())) return null;
  // 31 February would roll over into March.
  return isoToIstInput(date) === value.trim() ? date.toISOString() : null;
}

/** A moment as a datetime-local value in India time. */
export function isoToIstInput(value: Date): string {
  const time = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(value);
  return `${istDateKey(value)}T${time}`;
}

/**
 * Plain words for a refused write. Only the database's own fixed messages
 * (06_triggers_client_issues) reach the page; anything else gets a general
 * sentence (G-06).
 */
const KNOWN: readonly string[] = [
  "Say what the client asked or complained about",
  "The client cannot have raised it in the future",
  "This issue is closed; reopen it before changing it",
  "The client was already answered, so the time it was raised and the severity stay as they were",
  "The issue was reopened, so the time it was raised stays as it was",
  "Change the severity or the time it was raised first, then the status",
  "The time to answer has passed, so this change cannot give the issue more time",
  "The answer is after the client raised it and not in the future",
  "The answer is after the issue was reopened and not in the future",
  "The client was already answered, so resolve the issue instead of cancelling it",
  "Pick someone who works on this brand, or add them to the brand first",
];

export function issueErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const known = KNOWN.find((text) => error?.message === text);
  if (known) return `${known}.`;
  if (SAVED_BEFORE_RULE[0].test(error?.message ?? ""))
    return SAVED_BEFORE_RULE[1];
  if (error?.code === "42501") return "You cannot make this change.";
  if (error?.code === "22023") {
    return "This change is not possible now. Reload the page and try again.";
  }
  return "The issue could not be saved. Try again in a moment.";
}
