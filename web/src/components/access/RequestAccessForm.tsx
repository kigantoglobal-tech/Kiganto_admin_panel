"use client";

import { Clock, KeyRound, Undo2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import { answerOr, asMessage } from "@/lib/keep-typed";
import { requestAccess, withdrawRequest } from "./actions";

export const MAX_OPEN_REQUESTS = 10;
const MAX_REASON = 500;

export interface RequestAccessFormProps {
  scopeType: "brand" | "project";
  /** The brand slug or project code from the URL (never an id the page looked up). */
  reference: string;
  label: string;
  /** Who the request goes to (public.access_target), if anyone. */
  approverName: string | null;
  pendingRequestId: string | null;
  pendingSince: string | null;
  openRequests: number;
}

/**
 * "Request access" with a reason, inside the no-access panel (docs/02 F17).
 * The database decides everything (limits, dedupe, routing); this only
 * collects the reason and shows the answer. A sent request is not followed
 * by a refresh: the answer is the same whether or not the brand exists
 * (security L-3), and the panel shows the waiting request on the next visit.
 */
export function RequestAccessForm({
  scopeType,
  reference,
  label,
  approverName,
  pendingRequestId,
  pendingSince,
  openRequests,
}: RequestAccessFormProps) {
  const router = useRouter();
  const reasonId = useId();
  const hintId = useId();
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const [busy, startTransition] = useTransition();
  const [sent, setSent] = useState(false);

  if (sent) {
    return (
      <div className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
        <p className="flex items-start gap-2">
          <Clock
            aria-hidden="true"
            className="text-status-attention mt-0.5 size-4 shrink-0"
          />
          <span role="status" aria-live="polite">
            {approverName
              ? `Request sent. ${approverName} decides.`
              : "Request sent."}
          </span>
        </p>
        <p className="text-muted-foreground text-xs">
          You can follow it on{" "}
          <Link
            href="/access-requests"
            className="text-link underline underline-offset-4"
          >
            Access requests
          </Link>
          .
        </p>
      </div>
    );
  }

  if (pendingRequestId) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
        <p className="flex items-start gap-2">
          <Clock
            aria-hidden="true"
            className="text-status-attention mt-0.5 size-4 shrink-0"
          />
          <span>
            You asked for access on {formatDateTime(pendingSince)}.{" "}
            {approverName
              ? `${approverName} decides.`
              : "It is waiting for a decision."}
          </span>
        </p>
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              startTransition(async () => {
                const result = await answerOr(
                  withdrawRequest(pendingRequestId),
                  asMessage,
                  "harmless",
                );
                setMessage(
                  result.ok
                    ? { tone: "ok", text: "Request withdrawn." }
                    : { tone: "error", text: result.message },
                );
                if (result.ok) router.refresh();
              })
            }
          >
            <Undo2 aria-hidden="true" />
            Withdraw request
          </Button>
        </div>
        <Status message={message} />
      </div>
    );
  }

  const full = openRequests >= MAX_OPEN_REQUESTS;
  return (
    <form
      aria-label={`Request access to ${label}`}
      noValidate
      className="flex flex-col gap-2 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        const text = reason.trim();
        if (text === "") {
          setMessage({ tone: "error", text: "Say why you need access." });
          return;
        }
        startTransition(async () => {
          const result = await answerOr(
            requestAccess({ scopeType, reference, reason: text }),
            asMessage,
            "harmless",
          );
          if (result.ok) {
            setReason("");
            setMessage(null);
            setSent(true);
          } else {
            setMessage({ tone: "error", text: result.message });
          }
        });
      }}
    >
      <label htmlFor={reasonId} className="font-medium">
        Why do you need it?
      </label>
      <textarea
        id={reasonId}
        name="reason"
        required
        maxLength={MAX_REASON}
        rows={3}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        aria-describedby={hintId}
        disabled={full || busy}
        className={INPUT}
      />
      <p id={hintId} className="text-muted-foreground text-xs">
        {full
          ? `You have ${MAX_OPEN_REQUESTS} requests waiting. Wait for a decision, or withdraw one, before asking again.`
          : approverName
            ? `${approverName} decides. Access is given for a set time and ends by itself.`
            : "Access is given for a set time and ends by itself."}
      </p>
      <div>
        <Button type="submit" disabled={full || busy}>
          <KeyRound aria-hidden="true" />
          Request access
        </Button>
      </div>
      <Status message={message} />
    </form>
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
