"use client";

import { Dialog } from "@base-ui/react/dialog";
import { Check, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { roleLabel, type AppRole } from "@/lib/enums";
import { formatDate, formatDateTime } from "@/lib/format";
import { answerOr, asMessage, NOT_LOADED } from "@/lib/keep-typed";
import {
  decideSetupRequest,
  loadSetupRequest,
  type SetupRequestView,
} from "./SetupRequestCard.actions";

type State =
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "ready"; request: SetupRequestView };

/**
 * Approve or decline a setup request (docs/09 §5 SetupRequestCard), inside
 * the window in the middle of the screen: the bell's update, or
 * /people?setup_request=<id>. Approval applies the change at once
 * (public.decide_setup_request); a decline needs a note.
 */
export function SetupRequestCard({
  requestId,
  onDecided,
}: {
  requestId: string;
  onDecided?: (status: "approved" | "declined") => void;
}) {
  const [state, setState] = useState<State>({ kind: "loading" });
  const [declining, setDeclining] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    void answerOr(loadSetupRequest(requestId), () =>
      asMessage(NOT_LOADED),
    ).then((result) => {
      if (!live) return;
      setState(
        result.ok
          ? { kind: "ready", request: result.request }
          : { kind: "error", message: result.message },
      );
    });
    return () => {
      live = false;
    };
  }, [requestId]);

  if (state.kind === "loading") {
    return (
      <p className="text-muted-foreground text-sm" role="status">
        Loading the request…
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
  const r = state.request;

  async function decide(approve: boolean) {
    setBusy(true);
    setError(null);
    const result = await answerOr(
      decideSetupRequest({
        id: r.id,
        approve,
        ...(approve ? {} : { note }),
      }),
      asMessage,
      "harmless",
    );
    setBusy(false);
    if (!result.ok) {
      setError(result.message);
      return;
    }
    setState({
      kind: "ready",
      request: {
        ...r,
        status: result.status,
        canDecide: false,
        decidedAt: new Date().toISOString(),
        decisionNote: approve ? null : note.trim(),
      },
    });
    onDecided?.(result.status);
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-xl border p-3 text-sm"
      data-setup-request={r.id}
      data-status={r.status}
    >
      <div>
        <p className="font-semibold">
          {r.ask}: {r.scopeName}
        </p>
        <p className="text-muted-foreground">
          For {r.joinerName}
          {r.role ? `, ${roleLabel(r.role as AppRole)}` : ""}
          {r.joiningOn ? `, joining ${formatDate(r.joiningOn)}` : ""}.
        </p>
        {r.onBehalfOfName ? (
          <p className="text-muted-foreground" data-on-behalf-of="">
            For {r.onBehalfOfName}, whom you cover.
          </p>
        ) : null}
      </div>
      {r.current ? <p>{r.current}.</p> : null}
      {r.askedBy ? (
        <p data-asked-by="">
          {r.askedBy} asked for it. Approving gives them HR&apos;s rights at
          once, the private details of everyone included.
        </p>
      ) : null}
      {r.note ? <p>Note from HR: {r.note}</p> : null}
      {r.status !== "pending" ? (
        <p
          role="status"
          className={
            r.status === "approved" ? "text-status-ok" : "text-status-critical"
          }
        >
          {r.status === "approved"
            ? "Approved"
            : r.status === "withdrawn"
              ? "Withdrawn"
              : "Declined"}
          {r.decidedAt ? ` ${formatDateTime(r.decidedAt)}` : ""}
          {r.decisionNote ? `: ${r.decisionNote}` : ""}
        </p>
      ) : r.canDecide ? (
        <>
          {declining ? (
            <label className="flex flex-col gap-1">
              Why are you declining?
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
                <Button disabled={busy} onClick={() => void decide(true)}>
                  <Check aria-hidden="true" />
                  Approve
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
        <p className="text-muted-foreground">Waiting on {r.approverName}.</p>
      )}
    </div>
  );
}

/** /people?setup_request=<id>: the card in the centred window (540 px, light backdrop). */
export function SetupRequestWindow({
  requestId,
  closeHref,
}: {
  requestId: string;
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
          data-setup-request-window=""
          className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[540px] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl"
        >
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Dialog.Title className="flex-1 text-sm font-semibold">
              Setup request
            </Dialog.Title>
            <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </Dialog.Close>
          </div>
          <div className="overflow-y-auto p-4">
            <SetupRequestCard
              requestId={requestId}
              onDecided={() => router.refresh()}
            />
          </div>
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
