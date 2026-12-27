"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { type Again, answerOr, asError } from "@/lib/keep-typed";
import type { Saved } from "../_lib/errors";
import { Outcome } from "./RecordForm";

/** One step with nothing to type, such as taking a call. A refusal shows beside it. */
export function ActionButton({
  label,
  name,
  action,
  variant = "outline",
  confirm,
  again = "harmless",
}: {
  label: string;
  /** The accessible name when the label alone is not clear, starting with the label. */
  name?: string;
  action: () => Promise<Saved>;
  variant?: "default" | "outline";
  /** Asks first: what will happen, and the button that does it. */
  confirm?: { text: string; yes: string };
  /** What a second press does when the first one got no answer. */
  again?: Again;
}) {
  const router = useRouter();
  const [result, setResult] = useState<Saved | null>(null);
  const [asking, setAsking] = useState(false);
  const [pending, startTransition] = useTransition();
  const run = () =>
    startTransition(async () => {
      setAsking(false);
      const answer = await answerOr(action(), asError, again);
      setResult(answer);
      if (answer.ok) router.refresh();
    });
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant={variant}
        aria-label={name}
        disabled={pending}
        aria-expanded={confirm ? asking : undefined}
        onClick={confirm ? () => setAsking(!asking) : run}
      >
        {label}
      </Button>
      {confirm && asking ? (
        <div
          role="group"
          aria-label={name ?? label}
          className="flex max-w-xl flex-col gap-2 rounded-lg border p-3 text-sm"
        >
          <p>{confirm.text}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={pending} onClick={run}>
              {confirm.yes}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setAsking(false)}
            >
              Not now
            </Button>
          </div>
        </div>
      ) : null}
      <Outcome
        refusal={result && !result.ok ? result : null}
        message={result?.ok ? (result.message ?? null) : null}
      />
    </div>
  );
}
