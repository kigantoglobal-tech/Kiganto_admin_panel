"use client";

import {
  type Filled,
  FilledNotice,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { INPUT as FIELD } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { saveWeeklySummary, type FormState } from "../actions";
import { useTextForm } from "./form-state";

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

const INPUT = `${FIELD} w-full`;

/**
 * A department's weekly summary (docs/02 F10): milestones, deliverables,
 * client issues, blockers, next priorities and decisions needed. The
 * database writes who submitted it and when, and whether it was late. An old
 * open form does not overwrite a newer summary.
 */
export function WeeklySummaryForm({
  initial,
  ...props
}: Omit<FieldsProps, "filled"> & { initial: StoredSummary }) {
  const filled = useFilled(initial, "version");
  return <Fields key={filled.round} filled={filled} {...props} />;
}

/** version: when it was last changed; null when there is none yet. */
type StoredSummary = WeeklyValues & { version: string | null };

interface FieldsProps {
  departmentId: string;
  weekStart: string;
  filled: Filled<StoredSummary>;
  submitted: boolean;
}

function Fields({ departmentId, weekStart, filled, submitted }: FieldsProps) {
  const { state, form, pending } = useTextForm(saveWeeklySummary, filled);
  const errors = state.fields ?? {};
  return (
    <form
      {...form}
      aria-label="Weekly summary"
      className="flex flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="department_id" value={departmentId} />
      <input type="hidden" name="week_start" value={weekStart} />
      <input type="hidden" name="seen" value={filled.start.version ?? ""} />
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
              defaultValue={filled.start[field.name]}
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
      <FilledNotice filled={filled} state={state} />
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
