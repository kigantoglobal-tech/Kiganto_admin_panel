"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  approvalRows,
  changedKeys,
  type Names,
  type Seen,
} from "../_lib/approval-values";
import type { ApprovalResult } from "../actions";

/**
 * The approval of a SOW by the Business Head or the Founder (Q-15,
 * 2026-12-25). The rows are drawn from the very object that goes back to the
 * database, so the approval covers what is on the screen and nothing else.
 * The values stay as first shown until a refusal brings new ones: a page that
 * refreshes behind the approver never swaps them unnoticed.
 */
export function SowApproval({
  seen: loaded,
  names,
  action,
}: {
  seen: Seen;
  names: Names;
  action: (seen: Seen) => Promise<ApprovalResult>;
}) {
  const router = useRouter();
  const [seen, setSeen] = useState(loaded);
  const [changed, setChanged] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  function approve() {
    setError(null);
    startTransition(async () => {
      try {
        const result = await action(seen);
        if (result.ok) {
          setDone(true);
          router.refresh();
          return;
        }
        setError(result.error);
        if (result.now) {
          setChanged(changedKeys(seen, result.now, names));
          setSeen(result.now);
        }
      } catch {
        setError("The SOW could not be approved. Try again in a moment.");
      }
    });
  }

  return (
    <section
      aria-label="Approve this SOW"
      className="border-status-attention/40 flex max-w-3xl flex-col gap-3 rounded-xl border p-4"
    >
      <h3 className="text-sm font-semibold">Approve this SOW</h3>
      <p className="text-muted-foreground text-sm">
        You approve exactly these values. If any of them changes later, the SOW
        needs a new approval.
      </p>
      <dl className="grid gap-3 sm:grid-cols-2">
        {approvalRows(seen, names).map((row) => (
          <div key={row.key} data-approval={row.key}>
            <dt className="text-muted-foreground text-xs">
              {row.label}
              {changed.includes(row.key) ? (
                <strong className="text-status-attention"> · Changed</strong>
              ) : null}
            </dt>
            {row.lines.map((line, index) => (
              <dd
                key={index}
                className={
                  row.warn
                    ? "text-status-critical text-sm font-semibold break-words"
                    : "text-sm break-words"
                }
              >
                {row.href ? (
                  <a
                    href={row.href}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-link break-all underline-offset-4 hover:underline"
                  >
                    {line}
                  </a>
                ) : (
                  line
                )}
              </dd>
            ))}
          </div>
        ))}
      </dl>
      <div>
        <Button type="button" disabled={pending || done} onClick={approve}>
          {pending ? "Approving" : "Approve SOW"}
        </Button>
      </div>
      <div aria-live="polite">
        {error ? (
          <p role="alert" className="text-status-critical text-sm">
            {error}
          </p>
        ) : null}
        {done ? <p className="text-status-ok text-sm">SOW approved.</p> : null}
      </div>
    </section>
  );
}
