"use client";

import { Check, Circle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import { tickJoinerItem } from "./JoinerSetupPanel.actions";
import type {
  JoinerProgress,
  JoinerSheet,
  PanelOptions,
} from "./JoinerSetupPanel.data";
import { REQUEST_LABEL, type RequestKind } from "./JoinerSetupPanel.schema";

/**
 * The panel after Create (docs/09 §8): Google account, signed in, the joiner
 * checklist (HR ticks items), get-started steps, approvals, the Google Sheet,
 * and a thread badge for remarks about the joiner. Missing data is shown as
 * missing (G-10).
 */
export function JoinerProgressView({
  sheet,
  progress,
  options,
  canTick,
}: {
  sheet: JoinerSheet;
  progress: JoinerProgress | null;
  options: PanelOptions;
  canTick: boolean;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const nameOf = (id: string | null) =>
    options.people.find((p) => p.id === id)?.name ?? "nobody yet";

  if (!progress || !progress.person) {
    return (
      <p className="p-4 text-sm" role="status">
        The progress could not be loaded. Try again in a moment.
      </p>
    );
  }
  const person = progress.person;
  const itemsDone = progress.items.filter((i) => i.done_at).length;
  const required = progress.steps.filter((s) => s.required);
  const stepsDone = required.filter(
    (s) => s.done_at || s.skipped_reason,
  ).length;
  const google = progress.items.find((i) => /google workspace/i.test(i.item));

  return (
    <div
      className="flex flex-1 flex-col gap-5 overflow-y-auto p-4 text-sm"
      data-progress=""
    >
      <div className="flex items-center gap-2">
        <p className="flex-1">
          Created {formatDateTime(sheet.createdPersonAt)}. Joins{" "}
          {formatDate(person.joined_on, { missing: "on a date not set" })}.
        </p>
        <span className="group/badge">
          <ThreadBadge
            recordType="person"
            recordId={person.id}
            label={person.name}
            startPageKey="people"
            goTo={`/people?joiner=${sheet.id}`}
            place="People · Joiners"
          />
        </span>
      </div>

      <section aria-labelledby="pg-account" className="flex flex-col gap-1">
        <h3 id="pg-account" className="font-medium">
          Google account and sign-in
        </h3>
        <p>
          Google account:{" "}
          {google?.done_at
            ? `confirmed ${formatDate(google.done_at)}`
            : "not confirmed yet (IT is asked)"}
        </p>
        <p data-signed-in={person.first_sign_in_at ? "yes" : "no"}>
          {person.first_sign_in_at
            ? `Signed in ${formatDateTime(person.first_sign_in_at)}`
            : "Not signed in yet"}
        </p>
      </section>

      <section aria-labelledby="pg-checklist" className="flex flex-col gap-1">
        <h3 id="pg-checklist" className="font-medium">
          Joiner checklist {itemsDone}/{progress.items.length}
        </h3>
        {error ? (
          <p role="alert" className="text-status-critical">
            {error}
          </p>
        ) : null}
        <ul className="flex flex-col gap-1" aria-label="Joiner checklist">
          {progress.items.map((item) => (
            <li key={item.id} className="flex items-center gap-2">
              {canTick ? (
                <input
                  type="checkbox"
                  checked={Boolean(item.done_at)}
                  disabled={busy === item.id}
                  aria-label={`${item.item}: ${item.done_at ? "done" : "not done"}`}
                  onChange={async (e) => {
                    setBusy(item.id);
                    setError(null);
                    const result = await tickJoinerItem({
                      id: item.id,
                      done: e.target.checked,
                    });
                    setBusy(null);
                    if (!result.ok) setError(result.message);
                    else router.refresh();
                  }}
                />
              ) : item.done_at ? (
                <Check aria-label="Done" className="text-status-ok size-4" />
              ) : (
                <Circle aria-label="Not done" className="size-4" />
              )}
              <span className={cn("flex-1", item.done_at && "line-through")}>
                {item.item}
              </span>
              <span className="text-muted-foreground text-xs">
                {nameOf(item.owner_id)} · due{" "}
                {formatDate(item.due_on, { missing: "no date" })}
              </span>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="pg-steps" className="flex flex-col gap-1">
        <h3 id="pg-steps" className="font-medium">
          Get-started steps {stepsDone}/{required.length}
        </h3>
        {progress.steps.length === 0 ? (
          <p className="text-muted-foreground">
            No steps yet: they are made from the role profile.
          </p>
        ) : (
          <ul className="flex flex-col gap-1">
            {progress.steps.map((s) => (
              <li key={s.id} className="flex items-center gap-2">
                {s.done_at ? (
                  <Check aria-label="Done" className="text-status-ok size-4" />
                ) : (
                  <Circle aria-label="Open" className="size-4" />
                )}
                <span className="flex-1">
                  {s.label}
                  {s.required ? "" : " (optional)"}
                </span>
                <span className="text-muted-foreground text-xs">
                  {s.skipped_reason
                    ? "skipped"
                    : s.due_on
                      ? `due ${formatDate(s.due_on)}`
                      : "due from first sign-in"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pg-approvals" className="flex flex-col gap-1">
        <h3 id="pg-approvals" className="font-medium">
          Approvals
        </h3>
        {progress.requests.length === 0 ? (
          <p className="text-muted-foreground">No setup requests.</p>
        ) : (
          <ul className="flex flex-col gap-1" aria-label="Approvals">
            {progress.requests.map((r) => (
              <li
                key={r.id}
                data-request-status={r.status}
                className="flex items-center gap-2"
              >
                <span className="flex-1">
                  {REQUEST_LABEL[r.kind as RequestKind] ?? r.kind}
                </span>
                <span
                  className={cn(
                    "text-xs",
                    r.status === "approved" && "text-status-ok",
                    r.status === "declined" && "text-status-critical",
                  )}
                >
                  {r.status === "pending"
                    ? `Waiting on ${nameOf(r.approver_id)}`
                    : `${r.status === "approved" ? "Approved" : "Declined"} by ${nameOf(r.approver_id)}${r.decision_note ? `: ${r.decision_note}` : ""}`}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="pg-sheet" className="flex flex-col gap-1">
        <h3 id="pg-sheet" className="font-medium">
          Google Sheet
        </h3>
        <p>
          {progress.sheet
            ? `${progress.sheet.status ?? "status unknown"}; ${progress.sheet.rows_synced ?? 0} rows read, ${progress.sheet.rows_invalid ?? 0} red cells${progress.sheet.last_synced_at ? `, last read ${formatDateTime(progress.sheet.last_synced_at)}` : ", not read yet"}`
            : sheet.form.sheet_setup_by === "none"
              ? "No sheet: they use the panel forms."
              : sheet.form.sheet_setup_by === "joiner"
                ? "Waiting for the joiner to make it at first sign-in."
                : "Not made yet."}
        </p>
      </section>
    </div>
  );
}
