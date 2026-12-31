"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { answerOr, asMessage, NOT_LOADED } from "@/lib/keep-typed";
import {
  decideJoinerSetup,
  type JoinerReview,
  loadJoinerReview,
} from "./JoinerApproval.actions";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; review: JoinerReview };

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function sentence(value: string | null | undefined): string | null {
  if (!value) return null;
  const v = value.replace(/_/g, " ");
  return v.charAt(0).toUpperCase() + v.slice(1);
}

/** The sheet's rows as the approver reads them (never the private step: it is not stored). */
export function reviewRows(r: JoinerReview): [string, ReactNode][] {
  const missing = "not set";
  return [
    ["Work email", r.workEmail],
    ["Display name", r.displayName || missing],
    [
      "Role",
      `${r.role ? roleLabel(r.role as AppRole) : missing}${r.designation ? ` · ${r.designation}` : ""}`,
    ],
    ["Unit", r.unit ?? missing],
    ["Department", r.department ?? "No department"],
    ["Manager", r.manager ?? missing],
    ["Joining date", formatDate(r.joiningOn, { missing })],
    ["Employment", sentence(r.employmentType) ?? missing],
    ["Employee code", r.employeeCode || missing],
    ["Location", r.location || missing],
    ["Work phone", r.workPhone || missing],
    ["Probation ends", formatDate(r.probationEndsOn, { missing })],
    [
      "Working days",
      r.workingDays.length
        ? r.workingDays.map((d) => WEEKDAYS[d - 1] ?? d).join(", ")
        : missing,
    ],
    [
      "Daily update",
      r.dailyUpdateRequired === false
        ? "Off"
        : `On, ${r.capacityPointsPerWeek ?? "no"} capacity points a week`,
    ],
    [
      "Setup requests",
      r.requests.length
        ? r.requests
            .map(
              (q) =>
                `${q.label}${q.withSheet ? " (approved with this sheet)" : ` (${q.approverName ?? "nobody yet"} approves it)`}`,
            )
            .join("; ")
        : "None",
    ],
    ["Tools", r.tools.length ? r.tools.join(", ") : "None"],
    ["Policies", r.policies.length ? r.policies.join(", ") : "None"],
    [
      "Intro meeting",
      r.introMeetingAt ? formatDateTime(r.introMeetingAt) : "Not booked",
    ],
    ["Buddy", r.buddy ?? "No buddy"],
    ["Welcome note", r.welcomeNote || "None"],
    ["Private details", "HR adds them after your approval"],
  ];
}

/**
 * Approve or decline a joiner sheet (P1-T21 round 2, "approval first"):
 * the whole sheet, the checks still red, and the decision. Approving creates
 * the person in one go; declining sends the sheet back to HR with the note.
 */
export function JoinerApprovalCard({
  setupId,
  onDecided,
}: {
  setupId: string;
  onDecided?: (outcome: "created" | "declined") => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Said on top, above the sheet that has to be read again. */
  const [changed, setChanged] = useState<string | null>(null);
  const changedLine = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (changed) changedLine.current?.focus();
  }, [changed]);
  const [done, setDone] = useState<"created" | "declined" | null>(null);

  useEffect(() => {
    let live = true;
    void answerOr(loadJoinerReview(setupId), () => asMessage(NOT_LOADED)).then(
      (result) => {
        if (!live) return;
        setState(
          result.ok
            ? { kind: "ready", review: result.review }
            : { kind: "error", message: result.message },
        );
      },
    );
    return () => {
      live = false;
    };
  }, [setupId]);

  if (state.kind === "loading") {
    return (
      <p className="text-muted-foreground text-sm" role="status">
        Loading the joiner sheet…
      </p>
    );
  }
  if (state.kind === "error") {
    return (
      <p className="text-sm" role="status">
        {state.message}
      </p>
    );
  }
  const r = state.review;

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    setChanged(null);
    const result = await answerOr(
      decideJoinerSetup({
        id: r.id,
        seen: r.version,
        approve,
        ...(approve ? {} : { note }),
      }),
      asMessage,
      "harmless",
    );
    setBusy(false);
    if (!result.ok) {
      // The sheet is another one now: it stands here in place of the one that was read.
      if (result.review) {
        setState({ kind: "ready", review: result.review });
        setChanged(result.message);
        setDeclining(false);
      } else setError(result.message);
      return;
    }
    setDone(result.outcome);
    onDecided?.(result.outcome);
  }

  const status = done
    ? done === "created"
      ? `Approved: ${r.fullName} is in Kiganto OS. HR is told to add the private details.`
      : "Declined: the sheet is back with HR, with your note."
    : r.status === "created"
      ? `Approved${r.decidedAt ? ` ${formatDateTime(r.decidedAt)}` : ""}: ${r.fullName} is in Kiganto OS.`
      : r.status === "cancelled"
        ? "HR cancelled this joiner sheet."
        : r.status === "draft"
          ? r.decisionNote
            ? `Declined${r.decidedAt ? ` ${formatDateTime(r.decidedAt)}` : ""}: ${r.decisionNote}`
            : "HR has not sent this sheet yet."
          : null;

  return (
    <div
      className="flex flex-col gap-3 text-sm"
      data-joiner-approval={r.id}
      data-status={done ?? r.status}
    >
      {changed ? (
        <p
          ref={changedLine}
          role="alert"
          tabIndex={-1}
          data-changed=""
          className="border-status-attention/40 bg-status-attention/8 rounded-[10px] border px-3 py-2.5 outline-none"
        >
          {changed}
        </p>
      ) : null}
      <div>
        <p className="font-semibold">
          {r.fullName}
          {r.role ? `, ${roleLabel(r.role as AppRole)}` : ""}
        </p>
        <p className="text-muted-foreground">
          Sent by {r.submittedBy ?? "HR"}
          {r.submittedAt ? ` ${formatDateTime(r.submittedAt)}` : ""}
          {r.onBehalfOfName ? `. You cover ${r.onBehalfOfName}` : ""}.
        </p>
      </div>
      <dl
        aria-label="Joiner sheet"
        className="grid grid-cols-[130px_1fr] gap-x-3 gap-y-1.5"
      >
        {reviewRows(r).map(([term, detail]) => (
          <div key={term} className="contents">
            <dt className="text-muted-foreground">{term}</dt>
            <dd>{detail}</dd>
          </div>
        ))}
      </dl>
      {r.problems.length > 0 ? (
        <ul aria-label="Checks to fix" className="text-status-critical">
          {r.problems.map((p) => (
            <li key={p}>Blocks the approval: {p}</li>
          ))}
        </ul>
      ) : null}
      {r.warnings.length > 0 ? (
        <ul aria-label="Warnings" className="text-status-attention">
          {r.warnings.map((p) => (
            <li key={p}>Warning: {p}</li>
          ))}
        </ul>
      ) : null}
      {status ? (
        <p
          role="status"
          className={
            done === "created" || r.status === "created"
              ? "text-status-ok"
              : undefined
          }
        >
          {status}
        </p>
      ) : r.canDecide ? (
        <>
          {declining ? (
            <label className="flex flex-col gap-1">
              Why are you declining? HR sees your note.
              <textarea
                rows={2}
                className="bg-background rounded-lg border px-2.5 py-2 text-sm"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
          ) : null}
          {error ? (
            <p role="alert" className="text-status-critical">
              {error}
            </p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            {declining ? (
              <>
                <Button
                  variant="outline"
                  disabled={busy || !note.trim()}
                  onClick={() => void decide(false)}
                >
                  Decline
                </Button>
                <Button variant="outline" onClick={() => setDeclining(false)}>
                  Back
                </Button>
              </>
            ) : (
              <>
                <Button
                  disabled={busy || r.problems.length > 0}
                  onClick={() => void decide(true)}
                >
                  <Check aria-hidden="true" />
                  {busy ? "Approving…" : "Approve and create"}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => setDeclining(true)}
                >
                  <X aria-hidden="true" />
                  Decline
                </Button>
              </>
            )}
          </div>
        </>
      ) : (
        <p className="text-muted-foreground">
          Waiting on {r.approverName ?? "the approver"}.
        </p>
      )}
    </div>
  );
}

/** /people?joiner_approval=<id>: the sheet in the centred window (540 px, light backdrop). */
export function JoinerApprovalWindow({
  setupId,
  closeHref,
}: {
  setupId: string;
  closeHref: string;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const opener = useRef<HTMLElement | null>(null);
  return (
    <Dialog.Root
      open={open}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (!next) {
          setOpen(false);
          router.replace(closeHref, { scroll: false });
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
        <Dialog.Popup
          data-in-address=""
          finalFocus={opener}
          data-joiner-approval-window=""
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Dialog.Title className="flex-1 text-sm font-semibold">
              Approve a new joiner
            </Dialog.Title>
            <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto p-4">
            <JoinerApprovalCard
              setupId={setupId}
              onDecided={() => router.refresh()}
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
