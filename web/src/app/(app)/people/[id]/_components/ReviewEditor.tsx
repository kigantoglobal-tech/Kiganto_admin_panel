"use client";

import { Plus, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";
import { answerOr, asMessage } from "@/lib/keep-typed";
import {
  type Goal,
  GOAL_MAX,
  GOALS_MAX,
  missingBeforeSharing,
  REASON_MAX,
  type ReviewText,
  SCORES,
  TEXT_MAX,
} from "../../_lib/reviews";
import { saveReview, shareReview } from "../../reviews-actions";

/** A half-written review is saved at most this often while somebody types. */
export const AUTOSAVE_MS = 5000;

interface Latest {
  text: ReviewText;
  seen: string;
  /** Goes up with every change; saved is the one that is stored. */
  revision: number;
  saved: number;
  /** Refused as out of date, or shared: nothing is saved from here any more. */
  stopped: boolean;
  busy: Promise<boolean> | null;
  timer: ReturnType<typeof setTimeout> | null;
}

type Save =
  | { kind: "idle" }
  | { kind: "waiting" }
  | { kind: "saving" }
  | { kind: "saved"; at: Date }
  | { kind: "error"; message: string }
  | { kind: "stale" };

/**
 * The review as its reviewer (or HR) writes it. It saves itself, at most every
 * five seconds and when the page is left, and always together with the version
 * of the text it was filled from: when somebody else changed the review
 * meanwhile, the database refuses, the typed text stays here, and the person
 * loads the other text when they are ready.
 */
export function ReviewEditor({
  id,
  personName,
  correction,
  current,
  seen,
  canShare,
  whyNotShare,
  notFinal,
}: {
  id: string;
  personName: string;
  /** A new version of a shared review: it needs a reason. */
  correction: boolean;
  current: ReviewText;
  /** The version of the text above (performance_review_facts). */
  seen: string;
  canShare: boolean;
  /** Said in place of the Share button. */
  whyNotShare: string | null;
  /** Said before sharing: why the KPI numbers can still change. */
  notFinal: string | null;
}) {
  const router = useRouter();
  const [text, setText] = useState(current);
  const [save, setSave] = useState<Save>({ kind: "idle" });
  // Every version this form was filled from or stored itself: any other one is somebody else's.
  const [own, setOwn] = useState<readonly string[]>([seen]);
  const [asking, setAsking] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [wanted, setWanted] = useState<"no" | "loading" | "nothing">("no");

  // What a timer or a leaving page needs. Always the same object, so none of them holds an old one.
  const latest = useRef<Latest>({
    text: current,
    seen,
    revision: 0,
    saved: 0,
    stopped: false,
    busy: null,
    timer: null,
  });

  const newer = !own.includes(seen);
  const take = () => {
    setWanted("no");
    setText(current);
    setOwn([seen]);
    setSave({ kind: "idle" });
    setAsking(false);
    setShareError(null);
  };
  if (wanted === "loading" && !loading) {
    if (newer) take();
    else setWanted("nothing");
  }

  /** Saves what is typed now; true once it is stored. One save runs at a time. */
  const run = useCallback(
    async (leaving = false): Promise<boolean> => {
      if (latest.current.busy) await latest.current.busy;
      const { revision } = latest.current;
      if (latest.current.stopped) return false;
      if (revision === latest.current.saved) return true;
      const work = (async () => {
        if (!leaving) setSave({ kind: "saving" });
        const result = await saveReview({
          id,
          seen: latest.current.seen,
          text: latest.current.text,
          leaving,
        });
        if (!result.ok) {
          latest.current.stopped = result.stale === true;
          setSave(
            result.stale
              ? { kind: "stale" }
              : { kind: "error", message: result.message },
          );
          return false;
        }
        latest.current.seen = result.seen;
        latest.current.saved = revision;
        setOwn((all) => [...all, result.seen]);
        setSave(
          latest.current.revision === revision
            ? { kind: "saved", at: new Date() }
            : { kind: "waiting" },
        );
        return true;
      })();
      latest.current.busy = work;
      try {
        return await work;
      } catch {
        setSave({
          kind: "error",
          message: "The connection failed. It is tried again when you type.",
        });
        return false;
      } finally {
        latest.current.busy = null;
      }
    },
    [id],
  );

  const change = (patch: Partial<ReviewText>) => {
    const next = { ...latest.current.text, ...patch };
    latest.current.text = next;
    latest.current.revision += 1;
    setText(next);
    setShareError(null);
    if (latest.current.stopped) return;
    setSave({ kind: "waiting" });
    // Counted from the first unsaved change, so somebody who never pauses is saved too.
    latest.current.timer ??= setTimeout(() => {
      latest.current.timer = null;
      void run();
    }, AUTOSAVE_MS);
  };

  // Leaving: another page, another tab, or closing the window.
  useEffect(() => {
    const state = latest.current;
    const unsaved = () => !state.stopped && state.revision !== state.saved;
    const hide = () => {
      if (document.visibilityState === "hidden" && unsaved()) void run();
    };
    const warn = (event: BeforeUnloadEvent) => {
      if (unsaved()) event.preventDefault();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("beforeunload", warn);
      if (state.timer) clearTimeout(state.timer);
      state.timer = null;
      // Also when everything is stored: coming back must not show the text of before.
      if (unsaved()) void run(true);
      else if (state.saved > 0 && !state.stopped)
        void saveReview({
          id,
          seen: state.seen,
          text: state.text,
          leaving: true,
        });
    };
  }, [id, run]);

  const load = () => {
    if (newer) return take();
    setWanted("loading");
    startLoading(() => router.refresh());
  };
  // The new text was taken: saving starts again from it.
  useEffect(() => {
    if (own.length === 1 && own[0] === seen && latest.current.seen !== seen)
      Object.assign(latest.current, {
        text: current,
        seen,
        revision: 0,
        saved: 0,
        stopped: false,
      });
  }, [own, seen, current]);

  const missing = missingBeforeSharing(text, correction);
  const share = async () => {
    setSharing(true);
    setShareError(null);
    if (latest.current.timer) clearTimeout(latest.current.timer);
    latest.current.timer = null;
    if (await run()) {
      const result = await answerOr(
        shareReview({ id, seen: latest.current.seen }),
        asMessage,
        "harmless",
      );
      if (result.ok) latest.current.stopped = true;
      else {
        if (result.stale) {
          latest.current.stopped = true;
          setSave({ kind: "stale" });
        } else setShareError(result.message);
      }
    } else if (!latest.current.stopped)
      setShareError("It could not be saved, so it was not shared.");
    setSharing(false);
  };

  const goal = (index: number, patch: Partial<Goal>) =>
    change({
      goals: text.goals.map((g, i) => (i === index ? { ...g, ...patch } : g)),
    });
  const area = (
    name: "strengths" | "improvements" | "reason",
    label: string,
    hint: string,
    rows: number,
    max: number,
  ) => (
    <div className="flex flex-col gap-1">
      <label htmlFor={`review-${name}`} className="text-sm font-medium">
        {label}
      </label>
      <textarea
        id={`review-${name}`}
        rows={rows}
        maxLength={max}
        value={text[name]}
        onChange={(e) => change({ [name]: e.target.value })}
        aria-describedby={`review-${name}-hint`}
        className={INPUT}
      />
      <p id={`review-${name}-hint`} className="text-muted-foreground text-xs">
        {hint}
      </p>
    </div>
  );

  return (
    <div
      role="group"
      aria-label={`Write the review of ${personName}`}
      className="flex max-w-3xl flex-col gap-5"
    >
      {save.kind === "stale" || newer ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border p-3 text-sm">
          <p role="alert">
            Somebody else changed this review after you opened it. What you
            typed is still here, but it is not saved. Copy what you need;
            loading the new text replaces it.
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={loading}
            onClick={load}
          >
            {loading ? "Loading" : "Load the new text"}
          </Button>
          {wanted === "nothing" ? (
            <p role="status">
              There is nothing newer to load. You may no longer write this
              review.
            </p>
          ) : null}
        </div>
      ) : null}
      {correction
        ? area(
            "reason",
            "Why it is corrected",
            `${personName} reads this with the new version.`,
            2,
            REASON_MAX,
          )
        : null}
      <div className="flex flex-col gap-1">
        <label htmlFor="review-score" className="text-sm font-medium">
          Score
        </label>
        <select
          id="review-score"
          value={text.score ?? ""}
          onChange={(e) =>
            change({
              score: e.target.value === "" ? null : Number(e.target.value),
            })
          }
          aria-describedby="review-score-hint"
          className={`${INPUT} w-full sm:w-48`}
        >
          <option value="">Not scored yet</option>
          {SCORES.map((score) => (
            <option key={score} value={score}>
              {score} of 5
            </option>
          ))}
        </select>
        <p id="review-score-hint" className="text-muted-foreground text-xs">
          Your own judgement of the whole period, 5 is best. It is not worked
          out from the KPIs.
        </p>
      </div>
      {area(
        "strengths",
        "What went well",
        "Name the work and what it led to.",
        6,
        TEXT_MAX,
      )}
      {area(
        "improvements",
        "What to improve",
        "Say what should be different, with an example. Never write salary, bank, PAN or Aadhaar details.",
        6,
        TEXT_MAX,
      )}
      <fieldset className="flex flex-col gap-3">
        <legend className="mb-2 text-sm font-medium">
          Goals for the next period
        </legend>
        {text.goals.length === 0 ? (
          <p className="text-muted-foreground text-sm">No goal yet.</p>
        ) : null}
        {text.goals.map((g, i) => (
          <div
            key={i}
            className="flex flex-wrap items-end gap-3"
            data-goal={i + 1}
          >
            <div className="flex w-full flex-1 flex-col gap-1 sm:min-w-64">
              <label
                htmlFor={`review-goal-${i}`}
                className="text-muted-foreground text-xs"
              >
                Goal {i + 1}
              </label>
              <input
                id={`review-goal-${i}`}
                maxLength={GOAL_MAX}
                autoComplete="off"
                value={g.goal}
                onChange={(e) => goal(i, { goal: e.target.value })}
                className={`${INPUT} w-full`}
              />
            </div>
            <div className="flex flex-col gap-1">
              <label
                htmlFor={`review-goal-date-${i}`}
                className="text-muted-foreground text-xs"
              >
                Goal {i + 1}, by when
              </label>
              <input
                id={`review-goal-date-${i}`}
                type="date"
                value={g.due_on ?? ""}
                onChange={(e) =>
                  goal(i, {
                    due_on: e.target.value === "" ? null : e.target.value,
                  })
                }
                className={INPUT}
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={`Remove goal ${i + 1}`}
              onClick={() =>
                change({ goals: text.goals.filter((_, n) => n !== i) })
              }
            >
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
        ))}
        {text.goals.length < GOALS_MAX ? (
          <div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() =>
                change({ goals: [...text.goals, { goal: "", due_on: null }] })
              }
            >
              <Plus aria-hidden="true" />
              Add a goal
            </Button>
          </div>
        ) : null}
      </fieldset>
      <p
        role="status"
        data-save={save.kind}
        className={
          save.kind === "error"
            ? "text-status-critical text-sm"
            : "text-muted-foreground text-sm"
        }
      >
        {save.kind === "saved"
          ? `Saved at ${formatTime(save.at)}. Only you, HR and the managers above ${personName} read a draft.`
          : save.kind === "saving"
            ? "Saving"
            : save.kind === "waiting"
              ? "Not saved yet"
              : save.kind === "error"
                ? save.message
                : save.kind === "stale"
                  ? "Not saved"
                  : `It saves itself while you write. Only you, HR and the managers above ${personName} read a draft.`}
      </p>
      {canShare ? (
        asking ? (
          <div
            role="group"
            aria-label="Share the review"
            className="flex flex-col items-start gap-3 rounded-lg border p-4 text-sm"
          >
            {missing.length > 0 ? (
              <ul className="list-disc pl-5" aria-label="Still missing">
                {missing.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            ) : (
              <p className="max-w-prose">
                {personName} can read the review from then on. The KPI numbers
                are frozen as they are now, and neither they nor the text can be
                changed afterwards. A mistake is corrected with a new version.
              </p>
            )}
            {notFinal ? <p className="max-w-prose">{notFinal}</p> : null}
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={
                  sharing || missing.length > 0 || save.kind === "stale"
                }
                onClick={() => void share()}
              >
                {sharing ? "Sharing" : `Share with ${personName}`}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={sharing}
                onClick={() => setAsking(false)}
              >
                Keep writing
              </Button>
            </div>
            {shareError ? (
              <p role="alert" className="text-status-critical">
                {shareError}
              </p>
            ) : null}
          </div>
        ) : (
          <div>
            <Button type="button" onClick={() => setAsking(true)}>
              Share the review
            </Button>
          </div>
        )
      ) : whyNotShare ? (
        <p className="text-sm">{whyNotShare}</p>
      ) : null}
    </div>
  );
}
