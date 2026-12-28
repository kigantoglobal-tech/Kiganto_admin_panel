"use client";

import { Check, Circle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Chip } from "@/components/data/Chip";
import { Figure, Figures } from "@/components/data/Figures";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime } from "@/lib/format";
import { answerOr, asMessage, NOT_LOADED } from "@/lib/keep-typed";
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
 * checklist (HR ticks items), get-started steps, approvals, the private
 * details (HR adds them here when the sheet was approved first),
 * and a thread badge for remarks about the joiner. Missing data is shown as
 * missing (G-10).
 */
export function JoinerProgressView({
  sheet,
  progress,
  options,
  canTick,
  canAddPrivate = false,
  typed,
  onTyped,
}: {
  sheet: JoinerSheet;
  progress: JoinerProgress | null;
  options: PanelOptions;
  canTick: boolean;
  /** HR: the private step, straight to people_private (never the sheet). */
  canAddPrivate?: boolean;
  /** What is typed in the private step: the panel holds it, so a refresh does not take it. */
  typed: PrivateStep;
  onTyped: (next: PrivateStep) => void;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const nameOf = (id: string | null) =>
    options.people.find((p) => p.id === id)?.name ?? "nobody yet";

  if (!progress || !progress.person) {
    return (
      <p className="p-5 text-sm" role="status">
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
      className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-5 text-sm"
      data-progress=""
    >
      <Figures
        label="How far they are"
        className="shrink-0 grid-cols-2 sm:grid-cols-4"
      >
        <Figure
          words={google?.done_at ? "Confirmed" : "Not yet"}
          tone={google?.done_at ? "ok" : "neutral"}
          label="Google account"
          note={google?.done_at ? formatDate(google.done_at) : "IT is asked"}
        />
        <Figure
          words={person.first_sign_in_at ? "Yes" : "Not yet"}
          tone={person.first_sign_in_at ? "ok" : "neutral"}
          label="Signed in"
          note={
            person.first_sign_in_at
              ? formatDateTime(person.first_sign_in_at)
              : null
          }
          data-signed-in={person.first_sign_in_at ? "yes" : "no"}
        />
        <Figure value={`${itemsDone}/${counted.length}`} label="Checklist" />
        <Figure value={`${stepsDone}/${required.length}`} label="Get started" />
      </Figures>
      <div className="flex items-center gap-2">
        <p className="text-muted-foreground flex-1">
          Created {formatDateTime(sheet.createdPersonAt)}. Joins{" "}
          {formatDate(person.joined_on, { missing: "on a date not set" })}.{" "}
          <Link
            href={`/people/${person.id}`}
            className="text-link underline underline-offset-4"
          >
            Open their page
          </Link>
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

      {canAddPrivate ? (
        <PrivateDetails setupId={sheet.id} value={typed} setValue={onTyped} />
      ) : null}

      <Part id="pg-checklist" title="Joiner checklist">
        {error ? (
          <p role="alert" className="text-status-critical">
            {error}
          </p>
        ) : null}
        <ul className="divide-y" aria-label="Joiner checklist">
          {progress.items.map((item) => (
            <li key={item.id}>
              <label className="flex items-start gap-2.5 py-2">
                {canTick ? (
                  <input
                    type="checkbox"
                    className="accent-primary mt-0.5 size-4 shrink-0"
                    checked={Boolean(item.done_at)}
                    disabled={busy === item.id}
                    aria-label={`${item.item}: ${item.done_at ? "done" : "not done"}`}
                    onChange={async (e) => {
                      setBusy(item.id);
                      setError(null);
                      const result = await answerOr(
                        tickJoinerItem({ id: item.id, done: e.target.checked }),
                        asMessage,
                        "harmless",
                      );
                      setBusy(null);
                      if (!result.ok) setError(result.message);
                      else router.refresh();
                    }}
                  />
                ) : (
                  <Mark done={Boolean(item.done_at)} open="Not done" />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      item.done_at && "text-muted-foreground line-through",
                    )}
                  >
                    {item.item}
                  </span>
                  <span className="text-muted-foreground block text-xs">
                    {nameOf(item.owner_id)} · due{" "}
                    {formatDate(item.due_on, { missing: "no date" })}
                  </span>
                </span>
              </label>
            </li>
          ))}
        </ul>
      </Part>

      <Part id="pg-approvals" title="Approvals">
        {progress.requests.length === 0 ? (
          <p className="text-muted-foreground">
            None. Their reach comes from the role.
          </p>
        ) : (
          <ul className="divide-y" aria-label="Approvals">
            {progress.requests.map((r) => (
              <li
                key={r.id}
                data-request-status={r.status}
                className="flex items-start justify-between gap-3 py-2"
              >
                <span className="min-w-0">
                  {REQUEST_LABEL[r.kind as RequestKind] ?? r.kind}
                  <span className="text-muted-foreground block text-xs">
                    {r.status === "pending"
                      ? `Waiting on ${nameOf(r.approver_id)}`
                      : `By ${nameOf(r.approver_id)}${r.decision_note ? `: ${r.decision_note}` : ""}`}
                  </span>
                </span>
                <Chip
                  tone={
                    r.status === "approved"
                      ? "ok"
                      : r.status === "pending"
                        ? "attention"
                        : "critical"
                  }
                >
                  {r.status === "approved"
                    ? "Approved"
                    : r.status === "pending"
                      ? "Pending"
                      : "Declined"}
                </Chip>
              </li>
            ))}
          </ul>
        )}
      </Part>

      <Part id="pg-steps" title="Their get-started steps">
        {progress.steps.length === 0 ? (
          <p className="text-muted-foreground">
            No steps yet: they are made from the role profile.
          </p>
        ) : (
          <ul className="divide-y">
            {progress.steps.map((s) => (
              <li key={s.id} className="flex items-start gap-2.5 py-2">
                <Mark done={Boolean(s.done_at)} open="Open" />
                <span className="min-w-0 flex-1">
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
      </Part>
    </div>
  );
}

function Mark({ done, open }: { done: boolean; open: string }) {
  return done ? (
    <Check
      aria-label="Done"
      className="text-status-ok mt-0.5 size-4 shrink-0"
    />
  ) : (
    <Circle aria-label={open} className="mt-0.5 size-4 shrink-0" />
  );
}

/** A titled part of the panel. */
function Part({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <section aria-labelledby={id} className="flex flex-col gap-1">
      <h3 id={id} className="font-semibold">
        {title}
      </h3>
      {children}
    </section>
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
function PrivateDetails({
  setupId,
  value,
  setValue,
}: {
  setupId: string;
  value: PrivateStep;
  setValue: (next: PrivateStep) => void;
}) {
  const [filled, setFilled] = useState<Record<string, boolean> | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(
    null,
  );
  useEffect(() => {
    let live = true;
    void answerOr(loadJoinerPrivateStatus(setupId), () =>
      asMessage(NOT_LOADED),
    ).then((result) => {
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
    const result = await answerOr(
      saveJoinerPrivate({ id: setupId, private: value }),
      asMessage,
      "harmless",
    );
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
      className="flex flex-col gap-2 rounded-[10px] border p-3.5"
      data-private-details=""
    >
      <h3 id="pg-private" className="font-semibold">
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
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {PRIVATE_FIELDS.map((f) => (
          <label key={f.key} className="flex flex-col gap-1 text-xs">
            {f.label}
            <input
              type={f.type}
              autoComplete="off"
              className={`${INPUT} w-full`}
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
