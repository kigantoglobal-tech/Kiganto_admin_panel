"use client";

import { useState } from "react";
import {
  type Filled,
  FilledNotice,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { INPUT as FIELD } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { saveDailyUpdate, type FormState } from "../actions";
import type { TimeChoices, TimeLine } from "../_lib/lines";
import type { DeptField } from "../_lib/schema";
import { useTextForm } from "./form-state";
import { TimeLines } from "./TimeLines";

const INPUT = `${FIELD} w-full`;

export interface DailyUpdateValues {
  /** Of the update and its lines; null when there is none yet. */
  version: string | null;
  lines: TimeLine[];
  completed: string;
  in_progress: string;
  pending: string;
  blocker: string;
  no_blocker: boolean;
  next_step: string;
  dept: Record<string, string>;
}

const DONE_TEXT: Record<NonNullable<FormState["done"]>, string> = {
  submitted: "Update submitted.",
  draft: "Draft kept. It is not submitted yet.",
  saved: "Changes saved. The submission time stays the same.",
};

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
      {children}
      {error ? (
        <p id={`${id}-error`} className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * My daily update (docs/02 F10): completed, in progress, pending, blocker or
 * "no blocker", tomorrow, plus the department's own fields and the optional
 * time lines. Submit, or keep a draft. Once submitted, the text stays editable
 * and the submission time is the database's first one. What was typed is kept
 * after an error, and a form that was open while the update changed in another
 * tab does not overwrite it.
 */
export function DailyUpdateForm({
  initial,
  ...props
}: Omit<FieldsProps, "filled"> & { initial: DailyUpdateValues }) {
  const filled = useFilled(initial, "version");
  return <Fields key={filled.round} filled={filled} {...props} />;
}

interface FieldsProps {
  workDate: string;
  filled: Filled<DailyUpdateValues>;
  submitted: boolean;
  deptFields: readonly DeptField[];
  choices: TimeChoices;
}

function Fields({
  workDate,
  filled,
  submitted,
  deptFields,
  choices,
}: FieldsProps) {
  const { state, form, pending } = useTextForm(saveDailyUpdate, filled);
  const initial = filled.start;
  const errors = state.fields ?? {};
  const [noBlocker, setNoBlocker] = useState(initial.no_blocker);
  const aria = (id: string, name: string, hint = false) => {
    const describedBy = [
      hint ? `${id}-hint` : null,
      errors[name] ? `${id}-error` : null,
    ]
      .filter(Boolean)
      .join(" ");
    return {
      ...(errors[name] ? { "aria-invalid": true as const } : {}),
      ...(describedBy ? { "aria-describedby": describedBy } : {}),
    };
  };

  return (
    <form
      {...form}
      aria-label="My daily update"
      className="flex flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="work_date" value={workDate} />
      <input type="hidden" name="seen" value={initial.version ?? ""} />
      <Field
        id="du-completed"
        label={submitted ? "Completed" : "Completed (required to submit)"}
        hint="Task, outcome and the deliverable link"
        error={errors.completed}
      >
        <textarea
          id="du-completed"
          name="completed"
          rows={3}
          maxLength={4000}
          defaultValue={initial.completed}
          className={INPUT}
          {...aria("du-completed", "completed", true)}
        />
      </Field>
      {deptFields.map((field) => {
        const name = `dept.${field.code}`;
        const id = `du-dept-${field.code}`;
        return (
          <Field
            key={field.code}
            id={id}
            label={
              field.required
                ? `${field.label} (required to submit)`
                : field.label
            }
            error={errors[name]}
          >
            <input
              id={id}
              name={name}
              type={field.type === "number" ? "number" : "text"}
              inputMode={field.type === "number" ? "decimal" : undefined}
              defaultValue={initial.dept[field.code] ?? ""}
              className={INPUT}
              {...aria(id, name)}
            />
          </Field>
        );
      })}
      <Field
        id="du-in_progress"
        label="In progress"
        hint="Task and the next milestone"
        error={errors.in_progress}
      >
        <textarea
          id="du-in_progress"
          name="in_progress"
          rows={2}
          maxLength={4000}
          defaultValue={initial.in_progress}
          className={INPUT}
          {...aria("du-in_progress", "in_progress", true)}
        />
      </Field>
      <Field
        id="du-pending"
        label="Pending"
        hint="What remains and the next planned action"
        error={errors.pending}
      >
        <textarea
          id="du-pending"
          name="pending"
          rows={2}
          maxLength={4000}
          defaultValue={initial.pending}
          className={INPUT}
          {...aria("du-pending", "pending", true)}
        />
      </Field>
      <fieldset className="flex flex-col gap-2 rounded-lg border p-3">
        <legend className="px-1 text-sm font-medium">
          Blocker or decision needed
        </legend>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="no_blocker"
            defaultChecked={initial.no_blocker}
            onChange={(event) => setNoBlocker(event.target.checked)}
            className="size-4"
          />
          No blocker
        </label>
        <Field
          id="du-blocker"
          label="Blocker"
          hint="Issue, impact, who is needed and by when"
          error={errors.blocker}
        >
          <textarea
            id="du-blocker"
            name="blocker"
            rows={2}
            maxLength={2000}
            disabled={noBlocker}
            defaultValue={initial.blocker}
            className={INPUT}
            {...aria("du-blocker", "blocker", true)}
          />
        </Field>
      </fieldset>
      <Field
        id="du-next_step"
        label={submitted ? "Tomorrow" : "Tomorrow (required to submit)"}
        hint="Next action or scheduled call"
        error={errors.next_step}
      >
        <textarea
          id="du-next_step"
          name="next_step"
          rows={2}
          maxLength={2000}
          defaultValue={initial.next_step}
          className={INPUT}
          {...aria("du-next_step", "next_step", true)}
        />
      </Field>
      <TimeLines stored={initial.lines} choices={choices} errors={errors} />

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
              {pending ? "Saving…" : "Submit update"}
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
