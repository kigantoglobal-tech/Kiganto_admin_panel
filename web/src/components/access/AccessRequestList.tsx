"use client";

import { Chip } from "@/components/data/Chip";
import { Check, KeyRound, ShieldOff, Undo2, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { EmptyState } from "@/components/data/EmptyState";
import { StatusChip } from "@/components/data/StatusChip";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import { useSay } from "@/components/forms/SaidArea";
import { answerOr, asMessage } from "@/lib/keep-typed";
import { decideRequest, revokeGrant, withdrawRequest } from "./actions";
import type { ActionResult } from "./messages";

/** One row of public.access_requests_overview(). */
export interface AccessRequestRow {
  id: string;
  person_name: string | null;
  scope_type: "unit" | "department" | "brand" | "project";
  scope_label: string | null;
  scope_path: string | null;
  reason: string;
  status:
    "pending" | "approved" | "declined" | "expired" | "revoked" | "withdrawn";
  shown_status: string;
  created_at: string;
  decider_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  grant_id: string | null;
  grant_ends_at: string | null;
  approver_name: string | null;
  mine: boolean;
  routed_to_me: boolean;
  on_behalf_of_name: string | null;
  can_decide: boolean;
  can_revoke: boolean;
  /** Why an HR person does not decide it: their own change left the person without a Team Lead (Q-19). */
  why_not?: string | null;
}

/** Lengths of access the approver can pick (the database allows 1 hour to 90 days). */
export const ACCESS_LENGTHS = [
  { days: 7, label: "1 week" },
  { days: 30, label: "30 days" },
  { days: 60, label: "60 days" },
  { days: 90, label: "90 days" },
] as const;

type Section = "decide" | "mine" | "others";

const SECTION_EMPTY: Readonly<
  Record<Section, { title: string; text: string }>
> = {
  decide: {
    title: "Nothing waiting for you",
    text: "When someone whose requests you decide asks for access to a brand or project, the request shows here.",
  },
  mine: {
    title: "You have not asked for access",
    text: "Open a brand or project you cannot see and choose Request access.",
  },
  others: {
    title: "No other requests",
    text: "Requests you decided, or that were decided in your team, show here.",
  },
};

/** Which list a row belongs in. */
export function sectionOf(row: AccessRequestRow): Section {
  if (row.mine) return "mine";
  if (row.status === "pending" && (row.can_decide || row.routed_to_me))
    return "decide";
  return "others";
}

/**
 * The approver queue and the person's own requests (F17). Every button calls
 * a Server Function; the database decides who may act, and the row's
 * can_decide / can_revoke only choose which buttons are shown.
 */
export function AccessRequestList({
  rows,
  section,
  focusId = null,
}: {
  rows: AccessRequestRow[];
  section: Section;
  /** The request a link opened (?request=<id>): scrolled to and outlined. */
  focusId?: string | null;
}) {
  const shown = rows.filter((row) => sectionOf(row) === section);
  if (shown.length === 0) {
    const empty = SECTION_EMPTY[section];
    return (
      <EmptyState title={empty.title} icon={KeyRound} headingLevel={3}>
        {empty.text}
      </EmptyState>
    );
  }
  return (
    <ul className="flex flex-col gap-3">
      {shown.map((row) => (
        <li key={row.id}>
          <RequestCard row={row} focused={row.id === focusId} />
        </li>
      ))}
    </ul>
  );
}

function statusValue(row: AccessRequestRow): AccessRequestRow["status"] {
  return row.shown_status === "expired" ? "expired" : row.status;
}

function RequestCard({
  row,
  focused,
}: {
  row: AccessRequestRow;
  focused: boolean;
}) {
  const label = row.scope_label ?? "A record";
  const headingId = useId();
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!focused || !ref.current) return;
    ref.current.scrollIntoView?.({ block: "center", behavior: "auto" });
    ref.current.focus({ preventScroll: true });
  }, [focused]);
  return (
    <article
      ref={ref}
      id={`request-${row.id}`}
      aria-labelledby={headingId}
      tabIndex={focused ? -1 : undefined}
      data-outlined={focused ? "true" : undefined}
      style={
        focused
          ? { outline: "2px solid var(--acc)", outlineOffset: "3px" }
          : undefined
      }
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={headingId} className="font-semibold">
          {row.mine
            ? `Access to ${label}`
            : `${row.person_name ?? "Someone"} asked for ${label}`}
        </h3>
        <StatusChip enumName="access_status" value={statusValue(row)} />
        {row.on_behalf_of_name ? (
          <Chip className="max-w-full shrink whitespace-normal">
            <span>For {row.on_behalf_of_name}, whom you cover</span>
          </Chip>
        ) : null}
      </div>
      {row.why_not ? (
        <p>{row.why_not}</p>
      ) : (
        <p className="whitespace-pre-wrap">{row.reason}</p>
      )}
      <p className="text-muted-foreground text-xs">
        Asked {formatDateTime(row.created_at)}
        {row.status === "pending" && row.approver_name && !row.why_not
          ? ` · ${row.approver_name} decides`
          : ""}
        {row.decider_name &&
        row.status !== "pending" &&
        row.status !== "withdrawn"
          ? ` · Decided by ${row.decider_name} on ${formatDate(row.decided_at)}`
          : ""}
        {row.grant_ends_at && statusValue(row) === "approved"
          ? ` · Access ends ${formatDateTime(row.grant_ends_at)}`
          : ""}
      </p>
      {row.decision_note ? (
        <p className="text-muted-foreground border-l-2 pl-2">
          {row.decision_note}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {row.scope_path && row.mine && statusValue(row) === "approved" ? (
          <Link
            href={row.scope_path}
            className="text-link text-sm font-medium underline underline-offset-4"
          >
            Open {label}
          </Link>
        ) : null}
      </div>
      {row.can_decide ? <DecideForm row={row} label={label} /> : null}
      {row.mine && row.status === "pending" ? (
        <WithdrawButton row={row} label={label} />
      ) : null}
      {row.can_revoke && row.grant_id ? (
        <RevokeButton grantId={row.grant_id} label={label} mine={row.mine} />
      ) : null}
    </article>
  );
}

function useAction() {
  const router = useRouter();
  const say = useSay();
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  function run(action: () => Promise<ActionResult>, done: string) {
    startTransition(async () => {
      const result = await answerOr(action(), asMessage, "harmless");
      // The row goes to another list, or loses its buttons.
      const above = result.ok && say !== null;
      if (above) say(done);
      setMessage(
        above
          ? null
          : result.ok
            ? { tone: "ok", text: done }
            : { tone: "error", text: result.message },
      );
      if (result.ok) router.refresh();
    });
  }
  return { busy, message, run };
}

function DecideForm({ row, label }: { row: AccessRequestRow; label: string }) {
  const { busy, message, run } = useAction();
  const [days, setDays] = useState<number>(30);
  const [note, setNote] = useState("");
  const lengthId = useId();
  const noteId = useId();
  const who = row.person_name ?? "this person";
  return (
    <form
      aria-label={`Decide on ${who}'s request for ${label}`}
      className="flex flex-col gap-2 border-t pt-3"
      onSubmit={(event) => {
        event.preventDefault();
        run(
          () =>
            decideRequest({
              requestId: row.id,
              approve: true,
              days,
              note: note.trim() || undefined,
            }),
          `Approved. ${row.person_name ?? "They"} can open ${label} now.`,
        );
      }}
    >
      <div className="flex flex-wrap items-end gap-3">
        <label htmlFor={lengthId} className="flex flex-col gap-1">
          <span className="font-medium">Access for</span>
          <select
            id={lengthId}
            value={days}
            onChange={(event) => setDays(Number(event.target.value))}
            className="bg-background h-8 rounded-lg border px-2"
          >
            {ACCESS_LENGTHS.map((length) => (
              <option key={length.days} value={length.days}>
                {length.label}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={noteId} className="flex min-w-48 flex-1 flex-col gap-1">
          <span className="font-medium">Note (optional)</span>
          <input
            id={noteId}
            value={note}
            maxLength={500}
            onChange={(event) => setNote(event.target.value)}
            className="bg-background h-8 rounded-lg border px-2"
          />
        </label>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          disabled={busy}
          aria-label={`Approve ${who}'s request for ${label}`}
        >
          <Check aria-hidden="true" />
          Approve
        </Button>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={`Decline ${who}'s request for ${label}`}
          onClick={() =>
            run(
              () =>
                decideRequest({
                  requestId: row.id,
                  approve: false,
                  note: note.trim() || undefined,
                }),
              `Declined: ${label}. ${row.person_name ?? "The person"} has been told.`,
            )
          }
        >
          <X aria-hidden="true" />
          Decline
        </Button>
      </div>
      <Status message={message} />
    </form>
  );
}

function WithdrawButton({
  row,
  label,
}: {
  row: AccessRequestRow;
  label: string;
}) {
  const { busy, message, run } = useAction();
  return (
    <div className="flex flex-col gap-1">
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={`Withdraw your request for ${label}`}
          onClick={() =>
            run(
              () => withdrawRequest(row.id),
              `Your request for ${label} is withdrawn.`,
            )
          }
        >
          <Undo2 aria-hidden="true" />
          Withdraw
        </Button>
      </div>
      <Status message={message} />
    </div>
  );
}

function RevokeButton({
  grantId,
  label,
  mine,
}: {
  grantId: string;
  label: string;
  mine: boolean;
}) {
  const { busy, message, run } = useAction();
  return (
    <div className="flex flex-col gap-1">
      <div>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          aria-label={
            mine
              ? `Give up your access to ${label}`
              : `Revoke access to ${label}`
          }
          onClick={() =>
            run(() => revokeGrant({ grantId }), `Access to ${label} ended.`)
          }
        >
          <ShieldOff aria-hidden="true" />
          {mine ? "Give up access" : "Revoke access"}
        </Button>
      </div>
      <Status message={message} />
    </div>
  );
}

function Status({
  message,
}: {
  message: { tone: "ok" | "error"; text: string } | null;
}) {
  return (
    <p
      role="status"
      aria-live="polite"
      className={
        message?.tone === "error"
          ? "text-status-critical text-sm"
          : "text-muted-foreground text-sm"
      }
    >
      {message?.text ?? ""}
    </p>
  );
}
