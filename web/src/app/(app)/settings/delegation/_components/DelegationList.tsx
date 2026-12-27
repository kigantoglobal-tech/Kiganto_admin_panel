"use client";

import { CalendarX2, UserRoundCheck } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { endDelegation } from "@/components/access/actions";
import { EmptyState } from "@/components/data/EmptyState";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import { answerOr, asMessage } from "@/lib/keep-typed";

export interface DelegationRow {
  id: string;
  fromName: string;
  toName: string;
  startsOn: string;
  endsOn: string;
  covers: string[];
  /** The signed-in person is the one away. */
  mineAway: boolean;
  /** The signed-in person is the cover. */
  mineCover: boolean;
  /** Shown only: the database decides (public.end_delegation). */
  canEnd: boolean;
}

export type DelegationState = "running" | "upcoming" | "ended";

export function stateOf(
  row: Pick<DelegationRow, "startsOn" | "endsOn">,
  today: string,
): DelegationState {
  if (row.endsOn < today) return "ended";
  if (row.startsOn > today) return "upcoming";
  return "running";
}

const STATE_LABEL: Readonly<Record<DelegationState, string>> = {
  running: "Running",
  upcoming: "Upcoming",
  ended: "Ended",
};

const STATE_CLASS: Readonly<Record<DelegationState, string>> = {
  running: "text-status-ok border-status-ok/40",
  upcoming: "text-status-info border-status-info/40",
  ended: "text-muted-foreground border-border",
};

/** "approvals, remarks" -> "Approvals and remarks". */
export function coversText(covers: string[]): string {
  const words = covers.map((c) => c.toLowerCase());
  if (words.length === 0) return "Nothing";
  const text =
    words.length === 1
      ? words[0]
      : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Delegations the person can read (RLS): their own first, running before upcoming before ended. */
export function DelegationList({
  rows,
  today,
}: {
  rows: DelegationRow[];
  today: string;
}) {
  if (rows.length === 0) {
    return (
      <EmptyState
        title="No cover set up"
        icon={UserRoundCheck}
        headingLevel={3}
      >
        When you set up cover, or someone names you as their cover, it shows
        here.
      </EmptyState>
    );
  }
  const order: Record<DelegationState, number> = {
    running: 0,
    upcoming: 1,
    ended: 2,
  };
  const sorted = [...rows].sort(
    (a, b) =>
      Number(b.mineAway || b.mineCover) - Number(a.mineAway || a.mineCover) ||
      order[stateOf(a, today)] - order[stateOf(b, today)] ||
      b.endsOn.localeCompare(a.endsOn),
  );
  return (
    <ul className="flex flex-col gap-3">
      {sorted.map((row) => (
        <li key={row.id}>
          <DelegationCard row={row} today={today} />
        </li>
      ))}
    </ul>
  );
}

function DelegationCard({ row, today }: { row: DelegationRow; today: string }) {
  const router = useRouter();
  const headingId = useId();
  const [busy, startTransition] = useTransition();
  const [message, setMessage] = useState<{
    tone: "ok" | "error";
    text: string;
  } | null>(null);
  const state = stateOf(row, today);
  const title = row.mineAway
    ? `${row.toName} covers for you`
    : row.mineCover
      ? `You cover for ${row.fromName}`
      : `${row.toName} covers for ${row.fromName}`;
  return (
    <article
      aria-labelledby={headingId}
      className="bg-card flex flex-col gap-2 rounded-xl border p-4 text-sm"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={headingId} className="font-semibold">
          {title}
        </h3>
        <span
          className={`bg-card inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium ${STATE_CLASS[state]}`}
        >
          {STATE_LABEL[state]}
        </span>
      </div>
      <p>
        {formatDate(row.startsOn)} to {formatDate(row.endsOn)} ·{" "}
        {coversText(row.covers)}
      </p>
      {row.canEnd && state !== "ended" ? (
        <div>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            aria-label={`End cover: ${title}`}
            onClick={() =>
              startTransition(async () => {
                const result = await answerOr(
                  endDelegation(row.id),
                  asMessage,
                  "harmless",
                );
                setMessage(
                  result.ok
                    ? { tone: "ok", text: "Cover ended." }
                    : { tone: "error", text: result.message },
                );
                if (result.ok) router.refresh();
              })
            }
          >
            <CalendarX2 aria-hidden="true" />
            {state === "upcoming" ? "Cancel" : "End now"}
          </Button>
        </div>
      ) : null}
      <p
        role="status"
        aria-live="polite"
        className={
          message?.tone === "error"
            ? "text-status-critical"
            : "text-muted-foreground"
        }
      >
        {message?.text ?? ""}
      </p>
    </article>
  );
}
