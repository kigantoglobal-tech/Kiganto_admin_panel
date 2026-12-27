"use client";

import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { answerOr, asError } from "@/lib/keep-typed";
import type { Option } from "../_lib/data";
import type { Move } from "../_lib/moves";
import { moveTask } from "../actions";

export interface TaskActionsProps {
  taskId: string;
  taskKey: string;
  moves: Move[];
  /** People who can unblock a task (for the blocked prompt). */
  people: Option[];
}

const PROMPT_TITLE: Record<string, string> = {
  blocked: "Why is it blocked?",
  reason: "Why is it cancelled?",
  note: "What should change?",
  approve: "Approve this task",
  submit: "Submit for review",
};

/**
 * The status buttons of a task (docs/02 F8). A move that needs a reason, a
 * note or a person opens a small prompt below the buttons (docs/09 §6); the
 * page never moves and what was typed stays after an error.
 */
export function TaskActions({
  taskId,
  taskKey,
  moves,
  people,
}: TaskActionsProps) {
  const router = useRouter();
  const [open, setOpen] = useState<Move | null>(null);
  const [note, setNote] = useState("");
  const [neededFrom, setNeededFrom] = useState("");
  const [score, setScore] = useState("");
  const [link, setLink] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const base = useId();

  if (moves.length === 0) return null;

  function send(move: Move) {
    setError(null);
    startTransition(async () => {
      const result = await answerOr(
        moveTask({
          task_id: taskId,
          key: taskKey,
          to: move.to,
          note,
          needed_from: neededFrom,
          score,
          deliverable_url: link,
        }),
        asError,
        "harmless",
      );
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setOpen(null);
      setNote("");
      setNeededFrom("");
      setScore("");
      setLink("");
      router.refresh();
    });
  }

  return (
    <section aria-label="Change the status" className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        {moves.map((move) => (
          <Button
            key={move.to}
            type="button"
            // Not the destructive variant: its red on a red tint is under 4.5:1
            // (theme-contrast.test.ts keeps it unused).
            variant={move.primary ? "default" : "outline"}
            aria-expanded={
              move.need === "none" ? undefined : open?.to === move.to
            }
            disabled={pending}
            onClick={() => {
              if (move.need === "none") {
                send(move);
              } else {
                setError(null);
                setOpen(open?.to === move.to ? null : move);
              }
            }}
          >
            {move.label}
          </Button>
        ))}
      </div>

      {open ? (
        <form
          aria-label={PROMPT_TITLE[open.need] ?? open.label}
          className="bg-card flex max-w-xl flex-col gap-3 rounded-xl border p-4"
          onSubmit={(event) => {
            event.preventDefault();
            send(open);
          }}
        >
          <h3 className="text-sm font-semibold">
            {PROMPT_TITLE[open.need] ?? open.label}
          </h3>
          {open.need === "submit" ? (
            <label
              className="flex flex-col gap-1 text-sm"
              htmlFor={`${base}-link`}
            >
              Evidence link (optional)
              <input
                id={`${base}-link`}
                type="url"
                inputMode="url"
                placeholder="https://"
                value={link}
                onChange={(event) => setLink(event.target.value)}
                className="bg-background rounded-lg border px-3 py-2"
              />
            </label>
          ) : null}
          {open.need === "blocked" ||
          open.need === "reason" ||
          open.need === "note" ||
          open.need === "approve" ? (
            <label
              className="flex flex-col gap-1 text-sm"
              htmlFor={`${base}-note`}
            >
              {open.need === "blocked"
                ? "Reason for blocking (required)"
                : open.need === "reason"
                  ? "Reason for cancelling (required)"
                  : open.need === "note"
                    ? "Note for the assignee (required)"
                    : "Note (optional)"}
              <textarea
                id={`${base}-note`}
                required={open.need !== "approve"}
                maxLength={2000}
                rows={3}
                value={note}
                onChange={(event) => setNote(event.target.value)}
                className="bg-background rounded-lg border px-3 py-2"
              />
            </label>
          ) : null}
          {open.need === "blocked" ? (
            <label
              className="flex flex-col gap-1 text-sm"
              htmlFor={`${base}-who`}
            >
              Who can unblock it (required)
              <select
                id={`${base}-who`}
                required
                value={neededFrom}
                onChange={(event) => setNeededFrom(event.target.value)}
                className="bg-background rounded-lg border px-3 py-2"
              >
                <option value="">Choose a person</option>
                {people.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          {open.need === "approve" ? (
            <label
              className="flex flex-col gap-1 text-sm"
              htmlFor={`${base}-score`}
            >
              Quality score (optional)
              <select
                id={`${base}-score`}
                value={score}
                onChange={(event) => setScore(event.target.value)}
                className="bg-background rounded-lg border px-3 py-2"
              >
                <option value="">No score</option>
                {["1", "2", "3", "4", "5"].map((value) => (
                  <option key={value} value={value}>
                    {value} of 5
                  </option>
                ))}
              </select>
            </label>
          ) : null}
          <div className="flex gap-2">
            <Button type="submit" disabled={pending}>
              {open.label}
            </Button>
            <Button type="button" variant="ghost" onClick={() => setOpen(null)}>
              Not now
            </Button>
          </div>
        </form>
      ) : null}

      <div aria-live="polite">
        {error ? (
          <p role="alert" className="text-status-critical text-sm">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}
