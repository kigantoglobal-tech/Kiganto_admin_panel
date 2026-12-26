"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import type { Saved } from "../_lib/errors";
import { Outcome } from "./RecordForm";

/** One step with nothing to type, such as taking a call. A refusal shows beside it. */
export function ActionButton({
  label,
  name,
  action,
  variant = "outline",
}: {
  label: string;
  /** The accessible name when the label alone is not clear, starting with the label. */
  name?: string;
  action: () => Promise<Saved>;
  variant?: "default" | "outline";
}) {
  const router = useRouter();
  const [result, setResult] = useState<Saved | null>(null);
  const [pending, startTransition] = useTransition();
  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        size="sm"
        variant={variant}
        aria-label={name}
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            try {
              const answer = await action();
              setResult(answer);
              if (answer.ok) router.refresh();
            } catch {
              setResult({
                ok: false,
                error: "This could not be saved. Try again in a moment.",
              });
            }
          })
        }
      >
        {label}
      </Button>
      <Outcome
        refusal={result && !result.ok ? result : null}
        message={result?.ok ? (result.message ?? null) : null}
      />
    </div>
  );
}
