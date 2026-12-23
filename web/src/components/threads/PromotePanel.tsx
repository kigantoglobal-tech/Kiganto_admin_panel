"use client";

import { Scale, SquareCheckBig } from "lucide-react";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import type { AppRole } from "@/lib/enums";
import { createClient } from "@/lib/supabase/browser";

/**
 * Turning a remark into work (docs/03 §3, docs/02 F22; P1-T16): "Make a task"
 * on any message, and "Raise a decision" on a message of a decision remark.
 * It calls public.promote_thread as the signed-in person; the database
 * decides who may (the task and decision rules apply as for a hand-filed
 * record) and refuses a record that people who cannot read the remark would
 * see. One record per message and kind: a second try opens the same one.
 *
 * The form stays inside the chat: nothing navigates until the person clicks
 * the link to the new record (G-15).
 */

export type PromoteKind = "task" | "decision";

export interface PromoteResult {
  kind: PromoteKind;
  id: string;
  key: string | null;
  created: boolean;
}

/** Roles that raise decisions (docs/04 §3 "Decisions": RW or raise). */
const DECISION_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
];

/**
 * Roles the database always refuses a filed task (P1-T14 F6: the Founder, HR,
 * Talent and Finance do not file tasks; the Portal Admin has no business
 * records, docs/04 §1). QA D3: they are not offered "Make a task".
 */
const NO_TASK_ROLES: readonly AppRole[] = [
  "founder",
  "hr",
  "talent",
  "finance",
  "portal_admin",
];

/** Which promotions the chat offers on a message. UI only: the database decides (G-04). */
export function promoteKinds(role: AppRole, threadType: string): PromoteKind[] {
  const kinds: PromoteKind[] = [];
  if (!NO_TASK_ROLES.includes(role)) kinds.push("task");
  if (threadType === "decision" && DECISION_ROLES.includes(role)) {
    kinds.push("decision");
  }
  return kinds;
}

/** The message's first line, as the database would take it (at most 120 characters). */
export function defaultTitle(body: string): string {
  const first = body.replace(/\r/g, "").split("\n")[0] ?? "";
  return first.replace(/^[ \t]+|[ \t]+$/g, "").slice(0, 120);
}

/** Plain words for a refusal; only our own fixed messages are turned into text (G-06). */
export function promoteErrorMessage(
  error: { code?: string; message?: string } | null,
  kind: PromoteKind,
): string {
  const text = error?.message ?? "";
  if (/would see the new record/.test(text)) {
    return kind === "task"
      ? "Some people who would see this task cannot read this remark. Choose someone who reads the remark, or file the task by hand."
      : "Some people who would see this decision cannot read this remark. Raise the decision by hand instead.";
  }
  if (/only a decision remark/.test(text)) {
    return "Only a decision remark becomes a decision.";
  }
  if (/decider is the Founder or the Business Head/.test(text)) {
    return "The decider is the Founder or the Business Head.";
  }
  if (/was cancelled/.test(text)) return "This remark was cancelled.";
  if (/still there/.test(text)) return "This message was removed.";
  if (/title has 1 to 200/.test(text))
    return "Give it a title of 1 to 200 characters.";
  if (/department/.test(text))
    return "Choose the department the task belongs to.";
  if (error?.code === "42501") {
    return kind === "task"
      ? "You cannot make a task from this message. Ask your team lead to make it."
      : "You cannot raise a decision from this message.";
  }
  return "It could not be saved. Try again in a moment.";
}

export async function promoteMessage(input: {
  messageId: string;
  kind: PromoteKind;
  title: string;
  requiredBy?: string | null;
}): Promise<PromoteResult> {
  const { data, error } = await createClient().rpc("promote_thread", {
    p_message_id: input.messageId,
    p_kind: input.kind,
    p_title: input.title,
    ...(input.kind === "decision" && input.requiredBy
      ? { p_required_by: input.requiredBy }
      : {}),
  });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) {
    throw new Error(promoteErrorMessage(error, input.kind));
  }
  return {
    kind: input.kind,
    id: row.record_id,
    key: row.record_key,
    created: row.created,
  };
}

/** Where the new record opens. */
export function recordHref(result: PromoteResult): string {
  return result.kind === "task" && result.key
    ? `/tasks/${encodeURIComponent(result.key)}`
    : `/decisions/${result.id}`;
}

/** The buttons under a message. */
export function PromoteButtons({
  kinds,
  authorLabel,
  onPick,
}: {
  kinds: PromoteKind[];
  authorLabel: string;
  onPick: (kind: PromoteKind) => void;
}) {
  return (
    <>
      {kinds.map((kind) => (
        <button
          key={kind}
          type="button"
          onClick={() => onPick(kind)}
          className="text-tertiary hover:text-foreground inline-flex min-h-6 items-center gap-1 rounded px-1 text-[11px] font-medium"
        >
          {kind === "task" ? (
            <SquareCheckBig aria-hidden="true" className="size-3" />
          ) : (
            <Scale aria-hidden="true" className="size-3" />
          )}
          {kind === "task" ? "Make a task" : "Raise a decision"}
          <span className="sr-only"> from {authorLabel} message</span>
        </button>
      ))}
    </>
  );
}

/** The small form under the message: title (and the required-by date for a decision). */
export function PromotePanel({
  messageId,
  body,
  kind,
  onCancel,
  onDone,
  onOpen,
}: {
  messageId: string;
  body: string;
  kind: PromoteKind;
  onCancel: () => void;
  /** Called once a record was made or found (the chat reloads). */
  onDone?: () => void;
  /** Go to the new record (closes the window into the dock). */
  onOpen: (href: string) => void;
}) {
  const id = useId();
  const [title, setTitle] = useState(() => defaultTitle(body));
  const [requiredBy, setRequiredBy] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PromoteResult | null>(null);
  const noun = kind === "task" ? "task" : "decision";

  if (result) {
    const name =
      result.kind === "task" ? `Task ${result.key ?? ""}`.trim() : "Decision";
    return (
      <div
        role="status"
        className="bg-card mt-1 flex w-full flex-wrap items-center gap-2 rounded-lg border p-2 text-xs"
        data-promoted={result.kind}
      >
        <span>
          {result.created
            ? `${name} made from this message.`
            : `${name} was already made from this message.`}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => onOpen(recordHref(result))}
        >
          Open {result.kind === "task" ? (result.key ?? "task") : "decision"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Close
        </Button>
      </div>
    );
  }

  return (
    <form
      aria-label={kind === "task" ? "Make a task" : "Raise a decision"}
      className="bg-card mt-1 flex w-full flex-col gap-2 rounded-lg border p-2 text-xs"
      onSubmit={async (event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        try {
          setResult(
            await promoteMessage({
              messageId,
              kind,
              title: title.trim(),
              requiredBy: requiredBy || null,
            }),
          );
          onDone?.();
        } catch (e) {
          setError(
            e instanceof Error
              ? e.message
              : "It could not be saved. Try again.",
          );
        } finally {
          setBusy(false);
        }
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.stopPropagation();
          onCancel();
        }
      }}
    >
      <label htmlFor={`${id}-title`} className="font-medium">
        {kind === "task" ? "Task title" : "Decision needed"}
      </label>
      <input
        id={`${id}-title`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={200}
        required
        autoFocus
        className="border-input bg-background h-8 rounded-md border px-2 text-sm"
      />
      {kind === "decision" ? (
        <>
          <label htmlFor={`${id}-by`} className="font-medium">
            Needed by (optional)
          </label>
          <input
            id={`${id}-by`}
            type="date"
            value={requiredBy}
            onChange={(event) => setRequiredBy(event.target.value)}
            className="border-input bg-background h-8 rounded-md border px-2 text-sm"
          />
        </>
      ) : null}
      <p className="text-muted-foreground">
        {kind === "task"
          ? "The task goes to the remark's owner, due by its reply-by date, with this message as its description."
          : "The decision goes to the Business Head, with this message as its context."}
      </p>
      {error ? (
        <p role="alert" className="text-status-critical">
          {error}
        </p>
      ) : null}
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={busy || !title.trim()}>
          {busy ? "Saving" : kind === "task" ? "Make task" : "Raise decision"}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onCancel}>
          Cancel
          <span className="sr-only"> making a {noun}</span>
        </Button>
      </div>
    </form>
  );
}
