"use client";

import { useActionState, useEffect, useState } from "react";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { FormSelect } from "@/components/forms/FormSelect";
import { clearDraft, readDraft, writeDraft } from "@/components/threads/drafts";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import type { PeopleFormState } from "../../actions";
import {
  FilledNotice,
  useFilled,
  useFilledAction,
} from "../../_components/Filled";
import type { Place } from "../../_lib/model";
import { COMMENT_MAX, cycleText, REASON_MAX } from "../../_lib/reviews";
import {
  acknowledgeReview,
  cancelReview,
  correctReview,
  manageReview,
  startReviews,
  type StartState,
} from "../../reviews-actions";

const FORM = "flex max-w-xl flex-col gap-4";

function Message({ state }: { state: PeopleFormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  if (state.saved)
    return (
      <p role="status" className="text-status-ok text-sm">
        {state.message ?? "Saved."}
      </p>
    );
  return null;
}

/** HR starts the reviews of a quarter: everybody's, or one person's. */
export function StartReviewsForm({
  cycles,
  usual,
  today,
  people,
}: {
  cycles: string[];
  /** The quarter that ended last. */
  usual: string;
  today: string;
  people: Place[];
}) {
  const [state, action, pending] = useActionState<StartState, FormData>(
    keepTyped(startReviews, "harmless"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form action={action} className={FORM} aria-label="Start reviews">
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
        <Field id="start-cycle" label="Period" error={f.cycle}>
          <FormSelect
            id="start-cycle"
            name="cycle"
            defaultValue={v.cycle ?? usual}
            className={INPUT}
          >
            {cycles.map((cycle) => (
              <option key={cycle} value={cycle}>
                {cycleText(cycle)}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field id="start-due" label="To be shared by" error={f.due_on}>
          <input
            id="start-due"
            name="due_on"
            type="date"
            required
            min={today}
            defaultValue={v.due_on ?? ""}
            className={INPUT}
          />
        </Field>
      </div>
      <Field
        id="start-who"
        label="Whose review"
        error={f.who}
        hint="The reviewer is the nearest manager who may write reviews. You can name another one on the review."
      >
        <FormSelect
          id="start-who"
          name="who"
          defaultValue={v.who ?? "everyone"}
          className={INPUT}
        >
          <option value="everyone">Everyone who does not have one yet</option>
          <optgroup label="One person">
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </FormSelect>
      </Field>
      <Message state={state} />
      {state.skipped && state.skipped.length > 0 ? (
        <details className="text-sm">
          <summary className="text-link w-fit cursor-pointer font-medium">
            Not started for{" "}
            {state.skipped.length === 1
              ? "1 person"
              : `${state.skipped.length} people`}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {state.skipped.map((s, i) => (
              <li key={i}>
                {s.name}: {s.why}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Starting" : "Start the reviews"}
        </Button>
      </div>
    </form>
  );
}

/** HR: another reviewer or due day, while it is a draft. */
export function ManageReviewForm({
  id,
  current,
  reviewers,
}: {
  id: string;
  current: { reviewer_id: string; due_on: string };
  /** The people who may review this person, and whoever is named now. */
  reviewers: Place[];
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(manageReview, filled);
  const { start } = filled;
  const v = state.values;
  const f = state.fields ?? {};
  return (
    <form action={action} className={FORM} aria-label="Reviewer and due day">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was_reviewer" value={start.reviewer_id} />
      <input type="hidden" name="was_due" value={start.due_on} />
      <div
        key={filled.round}
        className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4"
      >
        <Field id="manage-reviewer" label="Reviewer" error={f.reviewer_id}>
          <FormSelect
            id="manage-reviewer"
            name="reviewer_id"
            defaultValue={v?.reviewer_id ?? start.reviewer_id}
            className={INPUT}
          >
            {reviewers.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field id="manage-due" label="To be shared by" error={f.due_on}>
          <input
            id="manage-due"
            name="due_on"
            type="date"
            required
            defaultValue={v?.due_on ?? start.due_on}
            className={INPUT}
          />
        </Field>
      </div>
      <FilledNotice filled={filled} state={state} />
      <Message state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save reviewer and due day"}
        </Button>
      </div>
    </form>
  );
}

/** Cancelling is for good, so it asks first. */
export function CancelReviewForm({ id, what }: { id: string; what: string }) {
  const [state, action, pending] = useActionState(
    keepTyped(cancelReview, "harmless"),
    {},
  );
  const [asking, setAsking] = useState(false);
  if (!asking)
    return (
      <div>
        <Button type="button" variant="outline" onClick={() => setAsking(true)}>
          {what === "correction" ? "Drop the correction" : "Cancel the review"}
        </Button>
      </div>
    );
  return (
    <form
      action={action}
      className="flex flex-col items-start gap-3 rounded-lg border p-4 text-sm"
      aria-label={`Cancel the ${what}`}
    >
      <input type="hidden" name="id" value={id} />
      <p className="max-w-prose">
        {what === "correction"
          ? "The shared version stays as it is. What was written in the correction can no longer be shared."
          : "What was written can no longer be shared. A new review for the same period can be started afterwards."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={pending}>
          {what === "correction" ? "Yes, drop it" : "Yes, cancel it"}
        </Button>
        <Button
          type="button"
          variant="outline"
          onClick={() => setAsking(false)}
        >
          Keep it
        </Button>
      </div>
      <Message state={state} />
    </form>
  );
}

/**
 * The person reads the review and says so, with their own words if they want.
 * A half-written comment stays in this browser until it is sent, as a remark
 * does; nobody else sees it.
 */
export function AcknowledgeReviewForm({
  id,
  personId,
}: {
  id: string;
  personId: string;
}) {
  const key = `review:${id}`;
  const [comment, setComment] = useState("");
  const [state, action, pending] = useActionState(
    async (previous: PeopleFormState, data: FormData) => {
      const next = await keepTyped(acknowledgeReview, "harmless")(
        previous,
        data,
      );
      if (next.saved) clearDraft(personId, key);
      return next;
    },
    {},
  );
  // Read after the first paint: the server does not know this browser's draft.
  useEffect(() => {
    const kept = readDraft(personId, key);
    if (kept)
      queueMicrotask(() => setComment((now) => (now === "" ? kept : now)));
  }, [personId, key]);
  return (
    <form action={action} className={FORM} aria-label="Acknowledge the review">
      <input type="hidden" name="id" value={id} />
      <Field
        id="review-comment"
        label="Your comment (optional)"
        error={state.fields?.comment}
        hint="Everyone who reads this review reads your comment. It cannot be changed after you acknowledge."
      >
        <textarea
          id="review-comment"
          name="comment"
          rows={4}
          maxLength={COMMENT_MAX}
          value={comment}
          onChange={(e) => {
            setComment(e.target.value);
            writeDraft(personId, key, e.target.value);
          }}
          className={INPUT}
        />
      </Field>
      <p className="text-sm">
        Acknowledging says that you have read it, not that you agree.
      </p>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "I have read this review"}
        </Button>
      </div>
    </form>
  );
}

/** A mistake in a shared review: a new version, with the reason. */
export function CorrectReviewForm({
  id,
  personName,
}: {
  id: string;
  personName: string;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(correctReview, "harmless"),
    {},
  );
  return (
    <form action={action} className={FORM} aria-label="Correct the review">
      <input type="hidden" name="id" value={id} />
      <Field
        id="review-correct-reason"
        label="Why it needs a correction"
        error={state.fields?.reason}
        hint={`${personName} reads this. They keep seeing the shared version until you share the new one.`}
      >
        <textarea
          id="review-correct-reason"
          name="reason"
          rows={2}
          required
          maxLength={REASON_MAX}
          defaultValue={state.values?.reason ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Opening" : "Start a correction"}
        </Button>
      </div>
    </form>
  );
}
