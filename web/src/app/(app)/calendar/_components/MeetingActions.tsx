"use client";

import { useActionState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import type { EnumValue } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import {
  closeMeeting,
  type MeetingFormState,
  respondToMeeting,
} from "../actions";

const ANSWERS = [
  { value: "accepted", label: "Accept" },
  { value: "tentative", label: "Maybe" },
  { value: "declined", label: "Decline" },
] as const;

/** The signed-in participant's own answer. */
export function RespondForm({
  id,
  response,
}: {
  id: string;
  response: EnumValue<"rsvp">;
}) {
  const [state, action, pending] = useActionState<MeetingFormState, FormData>(
    keepTyped(respondToMeeting, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      aria-label="Your answer"
      className="flex flex-wrap items-center gap-2"
    >
      <input type="hidden" name="id" value={id} />
      {ANSWERS.map((a) => (
        <Button
          key={a.value}
          type="submit"
          name="response"
          value={a.value}
          size="sm"
          variant={response === a.value ? "default" : "outline"}
          aria-pressed={response === a.value}
          disabled={pending}
        >
          {a.label}
        </Button>
      ))}
      <FormMessage state={state} />
    </form>
  );
}

/** The organiser marks the meeting done, or cancels it. */
export function CloseForms({ id, started }: { id: string; started: boolean }) {
  const [state, action, pending] = useActionState<MeetingFormState, FormData>(
    keepTyped(closeMeeting, "harmless"),
    {},
  );
  return (
    <div className="flex max-w-2xl flex-col gap-4">
      {started ? (
        <form
          action={action}
          aria-label="Mark as done"
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="status" value="done" />
          <Field id="meeting-outcome" label="Outcome (optional)">
            <textarea
              id="meeting-outcome"
              name="outcome"
              defaultValue={state.values?.outcome ?? ""}
              rows={3}
              maxLength={4000}
              className={INPUT}
            />
          </Field>
          <Button type="submit" disabled={pending} className="self-start">
            Mark as done
          </Button>
        </form>
      ) : null}
      <form action={action} aria-label="Cancel meeting">
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="status" value="cancelled" />
        <Button type="submit" variant="outline" disabled={pending}>
          Cancel meeting
        </Button>
        <p className="text-muted-foreground mt-1 text-xs">
          The people on it are told. A cancelled meeting stays in the calendar
          and cannot be reopened.
        </p>
      </form>
      <FormMessage state={state} />
    </div>
  );
}
