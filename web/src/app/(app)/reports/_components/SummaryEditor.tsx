"use client";

import {
  useActionState,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { keepTyped } from "@/lib/keep-typed";
import { approveReport, type ReportState, saveSummary } from "../actions";
import { SUMMARY_MAX } from "../_lib/model";
import { Outcome } from "./ReportActions";

/** From the first unsaved key to the save: with the request itself, at most 5 seconds of typing are lost. */
export const SAVE_AFTER_MS = 4_000;

type Say =
  | { kind: "saved" | "saving" | "unsaved" }
  | { kind: "error"; text: string; final: boolean };

/**
 * The summary of a monthly draft (docs/09 §6). It saves by itself while the
 * person types, when they leave the field and when the page is put away.
 * Each save names the text this page last had: when someone else changed it
 * meanwhile, nothing is written, both texts are shown and the person chooses.
 * A refresh of the page never touches what is typed here.
 */
export function SummaryEditor({
  id,
  start,
  seen,
  mayApprove,
}: {
  id: string;
  start: string;
  /** client_reports.data_at of the numbers on the page. */
  seen: string | null;
  mayApprove: boolean;
}) {
  const field = useId();
  const [text, setText] = useState(start);
  const [say, setSay] = useState<Say>({ kind: "saved" });
  const [newer, setNewer] = useState<string | null>(null);
  const latest = useRef(start);
  /** What the database holds, as far as this page knows. */
  const stored = useRef(start);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const saving = useRef(false);
  const stopped = useRef(false);
  /** What the timer calls: the save below. */
  const next = useRef<() => void>(() => {});

  /** `ask`: also when nothing was typed, to hear whether the text is still the one here. */
  const save = useCallback(
    async (ask = false) => {
      if (timer.current) clearTimeout(timer.current);
      timer.current = null;
      if (
        saving.current ||
        stopped.current ||
        (!ask && latest.current === stored.current)
      )
        return;
      saving.current = true;
      const sending = latest.current;
      setSay({ kind: "saving" });
      let again = false;
      try {
        const answer = await saveSummary({
          id,
          summary: sending,
          was: stored.current,
        });
        if (answer.saved) {
          stored.current = sending;
          again = latest.current !== sending;
          setSay({ kind: again ? "unsaved" : "saved" });
        } else if ("newer" in answer) {
          stopped.current = true;
          setNewer(answer.newer);
          setSay({ kind: "unsaved" });
        } else {
          stopped.current = answer.final;
          again = !answer.final;
          setSay({ kind: "error", text: answer.error, final: answer.final });
        }
      } catch {
        again = true;
        setSay({
          kind: "error",
          text: "The text is not saved yet. Trying again.",
          final: false,
        });
      }
      saving.current = false;
      if (again)
        timer.current ??= setTimeout(() => next.current(), SAVE_AFTER_MS);
    },
    [id],
  );

  const type = (value: string) => {
    latest.current = value;
    setText(value);
    if (stopped.current) return;
    if (value === stored.current && !saving.current)
      return setSay({ kind: "saved" });
    setSay((was) => (was.kind === "saving" ? was : { kind: "unsaved" }));
    timer.current ??= setTimeout(() => next.current(), SAVE_AFTER_MS);
  };

  useEffect(() => {
    next.current = () => void save();
    const away = () => {
      if (document.visibilityState === "hidden") void save();
    };
    const leaving = (event: BeforeUnloadEvent) => {
      if (latest.current !== stored.current) event.preventDefault();
    };
    document.addEventListener("visibilitychange", away);
    window.addEventListener("beforeunload", leaving);
    return () => {
      document.removeEventListener("visibilitychange", away);
      window.removeEventListener("beforeunload", leaving);
      void save();
    };
  }, [save]);

  /** The person has seen the other text and chose. */
  const settle = (value: string, other: string) => {
    stored.current = other;
    latest.current = value;
    stopped.current = false;
    setText(value);
    setNewer(null);
    setSay({ kind: value === other ? "saved" : "unsaved" });
    void save();
  };

  const status =
    say.kind === "error"
      ? say.text
      : say.kind === "saving"
        ? "Saving"
        : say.kind === "unsaved"
          ? "Not saved yet"
          : text === ""
            ? "Nothing written yet"
            : "Saved";
  return (
    <div className="flex flex-col gap-3">
      <label htmlFor={field} className="text-sm font-medium">
        What this means and what comes next
      </label>
      <p id={`${field}-hint`} className="text-muted-foreground text-sm">
        The client reads this first: what the numbers mean, set against the
        goals, and what you do next month. It saves by itself.
      </p>
      <textarea
        id={field}
        name="summary-text"
        aria-describedby={`${field}-hint ${field}-status`}
        className={cn(INPUT, "min-h-48 w-full")}
        maxLength={SUMMARY_MAX}
        value={text}
        onChange={(event) => type(event.target.value)}
        onBlur={() => void save()}
      />
      <p
        id={`${field}-status`}
        role="status"
        data-summary-state={say.kind}
        className={cn(
          "text-xs",
          say.kind === "error"
            ? "text-status-critical"
            : "text-muted-foreground",
        )}
      >
        {status}
      </p>
      {newer === null ? null : (
        <section
          aria-label="The newer text"
          className="flex flex-col items-start gap-3 rounded-lg border p-3 text-sm"
        >
          <p role="alert">
            Someone else changed this text after your page was opened. Your text
            is still in the box above and is not saved. This is the newer one:
          </p>
          <blockquote className="bg-muted/40 w-full rounded-lg p-3 [overflow-wrap:anywhere] whitespace-pre-wrap">
            {newer || "The text was emptied."}
          </blockquote>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => settle(newer, newer)}
            >
              Use the newer text
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => settle(text, newer)}
            >
              Keep my text instead
            </Button>
          </div>
        </section>
      )}
      {mayApprove ? (
        <ApproveForm
          id={id}
          seen={seen}
          text={text}
          onRefused={() => void save(true)}
          ready={say.kind === "saved" && text.trim() !== "" && seen !== null}
        />
      ) : null}
    </div>
  );
}

function ApproveForm({
  id,
  seen,
  text,
  ready,
  onRefused,
}: {
  id: string;
  seen: string | null;
  text: string;
  ready: boolean;
  /** Someone may have changed the text meanwhile: the box then shows it. */
  onRefused: () => void;
}) {
  const [state, action, pending] = useActionState<ReportState, FormData>(
    async (previous, data) => {
      const next = await keepTyped(approveReport, "harmless")(previous, data);
      if (next.error) onRefused();
      return next;
    },
    {},
  );
  return (
    <form
      action={action}
      aria-label="Approve the report"
      className="flex flex-col items-start gap-2 border-t pt-3"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen ?? ""} />
      <input type="hidden" name="summary" value={text} />
      <p className="text-muted-foreground text-sm">
        Approving fixes the numbers below and this text. Nothing is sent yet.
      </p>
      <Button type="submit" disabled={pending || !ready}>
        {pending ? "Approving" : "Approve"}
      </Button>
      {ready ? null : (
        <p className="text-muted-foreground text-xs">
          {seen === null
            ? "The numbers are not there yet."
            : text.trim() === ""
              ? "Write the summary first."
              : "Wait until the text is saved."}
        </p>
      )}
      <Outcome state={state} />
    </form>
  );
}
