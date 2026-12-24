"use client";

import { Check, Circle } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  loadJoinerPrivateStatus,
  saveJoinerPrivate,
  tickJoinerItem,
} from "./JoinerSetupPanel.actions";
import type {
  JoinerProgress,
  JoinerSheet,
  PanelOptions,
} from "./JoinerSetupPanel.data";
import {
  countedItems,
  EMPTY_PRIVATE,
  type PrivateStep,
  privateStepSchema,
  REQUEST_LABEL,
  type RequestKind,
} from "./JoinerSetupPanel.schema";

/**
 * The panel after Create (docs/09 §8): Google account, signed in, the joiner
 * checklist (HR ticks items), get-started steps, approvals, the Google Sheet,
 * the private details (HR adds them here when the sheet was approved first),
 * and a thread badge for remarks about the joiner. Missing data is shown as
 * missing (G-10).
 */
export function JoinerProgressView({
  sheet,
  progress,
  options,
  canTick,
  canAddPrivate = false,
}: {
  sheet: JoinerSheet;
  progress: JoinerProgress | null;
  options: PanelOptions;
  canTick: boolean;
  /** HR: the private step, straight to people_private (never the sheet). */
  canAddPrivate?: boolean;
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
  // R2-1: an item a role change made unnecessary does not count.
  const counted = countedItems(progress.items);
  const itemsDone = counted.filter((i) => i.done_at).length;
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

      {canAddPrivate ? <PrivateDetails setupId={sheet.id} /> : null}

      <section aria-labelledby="pg-checklist" className="flex flex-col gap-1">
        <h3 id="pg-checklist" className="font-medium">
          Joiner checklist {itemsDone}/{counted.length}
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

const PRIVATE_FIELDS: {
  key: keyof PrivateStep;
  label: string;
  type: string;
}[] = [
  { key: "personal_email", label: "Personal email", type: "email" },
  { key: "personal_phone", label: "Personal phone", type: "tel" },
  { key: "date_of_birth", label: "Date of birth", type: "date" },
  { key: "emergency_contact", label: "Emergency contact", type: "text" },
];

/**
 * The private step after Create or the approval (P1-T21 round 2): HR types
 * it here and it goes straight to people_private. The panel only learns
 * which fields are filled, never the values.
 */
function PrivateDetails({ setupId }: { setupId: string }) {
  const [filled, setFilled] = useState<Record<string, boolean> | null>(null);
  const [value, setValue] = useState<PrivateStep>(EMPTY_PRIVATE);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    void loadJoinerPrivateStatus(setupId).then((result) => {
      if (live && result.ok) setFilled(result.filled);
    });
    return () => {
      live = false;
    };
  }, [setupId]);
  const missing = PRIVATE_FIELDS.filter((f) => filled && !filled[f.key]);
  const check = privateStepSchema.safeParse(value);
  const typed = Object.values(value).some((v) => v.trim() !== "");

  async function save() {
    setBusy(true);
    setMessage(null);
    const result = await saveJoinerPrivate({ id: setupId, private: value });
    setBusy(false);
    if (!result.ok) {
      setMessage({ ok: false, text: result.message });
      return;
    }
    setFilled((current) => ({
      ...(current ?? {}),
      ...Object.fromEntries(
        PRIVATE_FIELDS.filter((f) => value[f.key].trim() !== "").map((f) => [
          f.key,
          true,
        ]),
      ),
    }));
    setValue(EMPTY_PRIVATE);
    setMessage({ ok: true, text: "Saved to the private record." });
  }

  return (
    <section
      aria-labelledby="pg-private"
      className="flex flex-col gap-2"
      data-private-details=""
    >
      <h3 id="pg-private" className="font-medium">
        Private details
      </h3>
      <p className="text-muted-foreground text-xs">
        HR only. They go straight to the private record, never to the joiner
        sheet. Never enter salary, bank, PAN or Aadhaar here.
      </p>
      <p>
        {filled === null
          ? "Checking what is filled…"
          : missing.length === 0
            ? "All four are filled. Type a field again to replace it."
            : `Not filled yet: ${missing.map((f) => f.label.toLowerCase()).join(", ")}.`}
      </p>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        {PRIVATE_FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-1 text-xs">
            {f.label}
            <input
              type={f.type}
              autoComplete="off"
              className="bg-background h-9 rounded-lg border px-2.5 text-sm"
              value={value[f.key]}
              onChange={(e) => setValue({ ...value, [f.key]: e.target.value })}
            />
          </label>
        ))}
      </div>
      {message ? (
        <p
          role={message.ok ? "status" : "alert"}
          className={message.ok ? "text-status-ok" : "text-status-critical"}
        >
          {message.text}
        </p>
      ) : null}
      <div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy || !typed || !check.success}
          onClick={() => void save()}
        >
          {busy ? "Saving…" : "Save the private details"}
        </Button>
      </div>
    </section>
  );
}
