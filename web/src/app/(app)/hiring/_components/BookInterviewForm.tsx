"use client";

import { TriangleAlert } from "lucide-react";
import { useActionState } from "react";
import { conflictText } from "@/app/(app)/calendar/_lib/schema";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { type BookState, bookInterview } from "../actions";
import type { Place } from "../_lib/model";
import { Message } from "./HiringForms";

export interface BookStart {
  /** The interview that waits, or the booked one to change; null books a new one. */
  interview_id: string | null;
  version: string;
  starts: string;
  ends: string;
  location: string;
  people: string[];
}

/**
 * Books an interview as a meeting (docs/02 F16, F21), or changes one. As the
 * calendar's form: who is busy comes back before anything is saved, and it is
 * saved over a clash only with a reason. The meeting is named for the role;
 * the candidate is told by whoever books, not by the panel.
 */
export function BookInterviewForm({
  candidateId,
  start,
  interviewers,
}: {
  candidateId: string;
  start: BookStart;
  interviewers: Place[];
}) {
  const [state, action, pending] = useActionState<BookState, FormData>(
    keepTyped(bookInterview, "harmless"),
    {},
  );
  const v = state.values;
  const f = state.fields ?? {};
  const conflicts = state.conflicts ?? [];
  const names = new Map(interviewers.map((p) => [p.id, p.name]));
  const ticked = v ? (v.people ?? "").split(" ") : start.people;
  const editing = start.starts !== "";
  const key = start.interview_id ?? "new";
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label={editing ? "Change the interview" : "Book the interview"}
    >
      <input type="hidden" name="candidate_id" value={candidateId} />
      <input
        type="hidden"
        name="interview_id"
        value={start.interview_id ?? ""}
      />
      <input type="hidden" name="version" value={start.version} />
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
        <Field
          id={`book-starts-${key}`}
          label="Starts"
          error={f.starts}
          hint="India time."
        >
          <input
            id={`book-starts-${key}`}
            name="starts"
            type="datetime-local"
            required
            defaultValue={v?.starts ?? start.starts}
            className={INPUT}
          />
        </Field>
        <Field
          id={`book-ends-${key}`}
          label="Ends"
          error={f.ends}
          hint="India time."
        >
          <input
            id={`book-ends-${key}`}
            name="ends"
            type="datetime-local"
            required
            defaultValue={v?.ends ?? start.ends}
            className={INPUT}
          />
        </Field>
      </div>
      <fieldset
        className="flex flex-col gap-1"
        aria-describedby={`book-people-${key}`}
      >
        <legend className="text-sm font-medium">Interviewers</legend>
        <p id={`book-people-${key}`} className="text-muted-foreground text-xs">
          The people who may see this candidate. Each one is asked for feedback;
          you are on the meeting either way.
        </p>
        <div className="flex flex-wrap gap-x-5 gap-y-1">
          {interviewers.map((p) => (
            <label
              // Made anew when the action answers: the form's reset would untick them.
              key={`${p.id}-${ticked.includes(p.id)}`}
              className="flex items-center gap-2 text-sm"
            >
              <input
                type="checkbox"
                name="people"
                value={p.id}
                defaultChecked={ticked.includes(p.id)}
              />
              {p.name}
            </label>
          ))}
        </div>
        {f.people ? (
          <p className="text-status-critical text-sm">{f.people}</p>
        ) : null}
      </fieldset>
      <Field
        id={`book-place-${key}`}
        label="Place (optional)"
        error={f.location}
        hint="A room, or a link you send them. The managers of everyone on the meeting read it: do not name the candidate."
      >
        <input
          id={`book-place-${key}`}
          name="location"
          maxLength={300}
          autoComplete="off"
          defaultValue={v?.location ?? start.location}
          className={INPUT}
        />
      </Field>
      {conflicts.length > 0 ? (
        <section
          role="alert"
          aria-labelledby={`book-conflicts-${key}`}
          className="border-status-attention/40 flex flex-col gap-3 rounded-lg border p-4"
        >
          <h3
            id={`book-conflicts-${key}`}
            className="flex items-center gap-2 text-sm font-semibold"
          >
            <TriangleAlert
              aria-hidden="true"
              className="text-status-attention size-4"
            />
            Not saved yet: someone is busy at this time
          </h3>
          <ul className="list-disc pl-5 text-sm">
            {conflicts.map((c, i) => (
              <li key={`${c.person_id}-${c.busy_from}-${i}`}>
                {conflictText(c, names.get(c.person_id) ?? "You")}
              </li>
            ))}
          </ul>
          <Field
            id={`book-reason-${key}`}
            label="Reason to save it anyway"
            error={f.conflict_reason}
            hint="Or change the time or the interviewers."
          >
            <input
              id={`book-reason-${key}`}
              name="conflict_reason"
              maxLength={500}
              autoComplete="off"
              defaultValue={v?.conflict_reason ?? ""}
              className={INPUT}
            />
          </Field>
        </section>
      ) : null}
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending
            ? "Checking"
            : conflicts.length > 0
              ? "Save anyway"
              : editing
                ? "Save the interview"
                : "Book the interview"}
        </Button>
      </div>
    </form>
  );
}
