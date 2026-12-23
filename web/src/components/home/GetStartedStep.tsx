"use client";

import { Check, Circle, SkipForward } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { setStepDone, skipStep } from "./get-started-actions";

/**
 * The tick and skip controls of one get-started step. The database stamps the
 * time and refuses what the person may not change; its refusal is shown as
 * plain words.
 */
export function GetStartedStepControls({
  stepId,
  label,
  done,
  optional,
  selfTicking,
}: {
  stepId: string;
  label: string;
  done: boolean;
  optional: boolean;
  /** Ticks itself (first daily update, policies): no checkbox. */
  selfTicking: boolean;
}) {
  const router = useRouter();
  const reasonId = useId();
  const [skipping, setSkipping] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, startTransition] = useTransition();

  function run(action: () => Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action();
        if (result.ok) {
          setSkipping(false);
          router.refresh();
        } else setError(result.message ?? "The step could not be saved.");
      } catch {
        setError("The step could not be saved. Try again in a moment.");
      }
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1">
        {selfTicking ? (
          <span className="text-muted-foreground text-xs">
            {done ? "Done" : "Ticks itself when done"}
          </span>
        ) : (
          <Button
            type="button"
            size="sm"
            variant={done ? "ghost" : "outline"}
            disabled={busy}
            aria-pressed={done}
            aria-label={
              done ? `Mark "${label}" not done` : `Mark "${label}" done`
            }
            onClick={() => run(() => setStepDone(stepId, !done))}
          >
            {done ? (
              <Check aria-hidden="true" />
            ) : (
              <Circle aria-hidden="true" />
            )}
            {done ? "Done" : "Mark done"}
          </Button>
        )}
        {optional && !done && !skipping ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            aria-label={`Skip "${label}"`}
            onClick={() => setSkipping(true)}
          >
            <SkipForward aria-hidden="true" />
            Skip
          </Button>
        ) : null}
      </div>
      {skipping ? (
        <form
          className="flex flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            run(() => skipStep(stepId, reason));
          }}
        >
          <label htmlFor={reasonId} className="flex flex-col gap-1 text-xs">
            <span className="font-medium">Why skip it</span>
            <input
              id={reasonId}
              value={reason}
              maxLength={300}
              required
              onChange={(event) => setReason(event.target.value)}
              className="bg-background h-8 rounded-lg border px-2 text-sm"
            />
          </label>
          <Button type="submit" size="sm" disabled={busy || !reason.trim()}>
            Skip step
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => setSkipping(false)}
          >
            Cancel
          </Button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-destructive text-xs">
          {error}
        </p>
      ) : null}
    </div>
  );
}
