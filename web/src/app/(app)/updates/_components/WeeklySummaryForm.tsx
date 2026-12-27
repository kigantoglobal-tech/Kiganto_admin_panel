"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { saveWeeklySummary, type FormState } from "../actions";

export interface WeeklyValues {
  milestones: string;
  deliverables: string;
  client_issues: string;
  blockers: string;
  next_priorities: string;
  decisions_needed: string;
}

const FIELDS: readonly {
  name: keyof WeeklyValues;
  label: string;
  hint: string;
  required: boolean;
}[] = [
  {
    name: "milestones",
    label: "Milestones",
    hint: "Done and due",
    required: true,
  },
  {
    name: "deliverables",
    label: "Deliverables",
    hint: "Delivered and pending",
    required: true,
  },
  {
    name: "client_issues",
    label: "Client issues",
    hint: "Client risks",
    required: false,
  },
  {
    name: "blockers",
    label: "Blockers",
    hint: "Open blockers",
    required: false,
  },
  {
    name: "next_priorities",
    label: "Next priorities",
    hint: "Next week",
    required: true,
  },
  {
    name: "decisions_needed",
    label: "Decisions needed",
    hint: "For the Business Head or the Founder",
    required: false,
  },
];

const DONE_TEXT: Record<NonNullable<FormState["done"]>, string> = {
  submitted: "Summary submitted.",
  draft: "Draft kept. It is not submitted yet.",
  saved: "Changes saved. The submission time stays the same.",
};

const INPUT = "bg-background w-full rounded-lg border px-3 py-2 text-sm";

/**
 * A department's weekly summary (docs/02 F10): milestones, deliverables,
 * client issues, blockers, next priorities and decisions needed. The
 * database writes who submitted it and when, and whether it was late.
 */
export function WeeklySummaryForm({
  departmentId,
  weekStart,
  initial,
  submitted,
}: {
  departmentId: string;
  weekStart: string;
  initial: WeeklyValues;
  submitted: boolean;
}) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    keepTyped(saveWeeklySummary, "harmless"),
    {},
  );
  const errors = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label="Weekly summary"
      className="flex max-w-2xl flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="department_id" value={departmentId} />
      <input type="hidden" name="week_start" value={weekStart} />
      {FIELDS.map((field) => {
        const id = `ws-${field.name}`;
        const error = errors[field.name];
        return (
          <div key={field.name} className="flex flex-col gap-1">
            <label htmlFor={id} className="text-sm font-medium">
              {field.label}
              {field.required && !submitted ? " (required to submit)" : ""}
            </label>
            <p id={`${id}-hint`} className="text-muted-foreground text-xs">
              {field.hint}
            </p>
            <textarea
              id={id}
              name={field.name}
              rows={3}
              maxLength={4000}
              defaultValue={state.values?.[field.name] ?? initial[field.name]}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint${error ? ` ${id}-error` : ""}`}
              className={INPUT}
            />
            {error ? (
              <p id={`${id}-error`} className="text-status-critical text-sm">
                {error}
              </p>
            ) : null}
          </div>
        );
      })}
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm">
          {state.error}
        </p>
      ) : null}
      {Object.keys(errors).length > 0 && !state.error ? (
        <p role="alert" className="text-status-critical text-sm">
          Check the fields marked above.
        </p>
      ) : null}
      <p role="status" className="text-status-ok text-sm empty:hidden">
        {state.done ? DONE_TEXT[state.done] : ""}
      </p>
      <div className="flex flex-wrap gap-2">
        {submitted ? (
          <Button type="submit" name="intent" value="save" disabled={pending}>
            {pending ? "Saving…" : "Save changes"}
          </Button>
        ) : (
          <>
            <Button
              type="submit"
              name="intent"
              value="submit"
              disabled={pending}
            >
              {pending ? "Saving…" : "Submit summary"}
            </Button>
            <Button
              type="submit"
              name="intent"
              value="draft"
              variant="outline"
              disabled={pending}
            >
              Keep as draft
            </Button>
          </>
        )}
      </div>
    </form>
  );
}
