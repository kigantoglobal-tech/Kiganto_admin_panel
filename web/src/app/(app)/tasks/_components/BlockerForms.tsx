"use client";

import {
  cloneElement,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useActionState,
} from "react";
import {
  type Filled,
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import {
  editBlocker,
  raiseBlocker,
  type RegisterFormState,
} from "@/app/(app)/blockers/actions";
import { keepTyped } from "@/lib/keep-typed";
import { INPUT } from "./fieldStyle";

/** For other client files. A server page imports it from ./fieldStyle. */
export { INPUT };

export interface Option {
  id: string;
  label: string;
}

/** The ids that describe a control: its hint, then its error (WCAG 1.3.1, 3.3.1). */
export function describedBy(
  id: string,
  error?: string,
  hint?: string,
): string | undefined {
  const ids = [hint ? `${id}-hint` : null, error ? `${id}-error` : null];
  const joined = ids.filter(Boolean).join(" ");
  return joined === "" ? undefined : joined;
}

/**
 * A labelled field. Its one control gets aria-describedby (hint and error)
 * and aria-invalid from here, so no form has to wire them by hand (QA D5).
 */
export function Field({
  id,
  label,
  error,
  hint,
  children,
}: {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  children: ReactNode;
}) {
  const control = isValidElement(children)
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
        "aria-describedby": describedBy(id, error, hint),
        "aria-invalid": error ? true : undefined,
      })
    : children;
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {control}
      {hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

export function FormMessage({ state }: { state: RegisterFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  }
  if (state.saved) {
    return (
      <p role="status" className="text-status-ok text-sm">
        Saved.
      </p>
    );
  }
  return null;
}

/** Raise a blocker (docs/02 F8: what it stops, who is needed, by when). */
export function BlockerRaiseForm({
  tasks,
  people,
  defaultTask,
}: {
  tasks: Option[];
  people: Option[];
  defaultTask: string | null;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(raiseBlocker, "once"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Raise a blocker"
    >
      <Field id="blocker-task" label="Blocked task" error={f.task_id}>
        <FormSelect
          id="blocker-task"
          name="task_id"
          defaultValue={v.task_id ?? defaultTask ?? ""}
          required
          className={INPUT}
        >
          <option value="">Choose a task</option>
          {tasks.map((task) => (
            <option key={task.id} value={task.id}>
              {task.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="blocker-impact" label="What it stops" error={f.impact}>
        <textarea
          id="blocker-impact"
          name="impact"
          defaultValue={v.impact ?? ""}
          required
          maxLength={1000}
          rows={3}
          className={INPUT}
        />
      </Field>
      <Field
        id="blocker-needed"
        label="Needed from (optional)"
        error={f.needed_from_id}
        hint="The person who can unblock it."
      >
        <FormSelect
          id="blocker-needed"
          name="needed_from_id"
          defaultValue={v.needed_from_id ?? ""}
          className={INPUT}
        >
          <option value="">Not named</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="blocker-by" label="Needed by (optional)" error={f.required_by}>
        <input
          id="blocker-by"
          name="required_by"
          type="date"
          defaultValue={v.required_by ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id="blocker-severity" label="Severity" error={f.severity}>
        <FormSelect
          id="blocker-severity"
          name="severity"
          defaultValue={v.severity ?? "medium"}
          className={INPUT}
        >
          {ENUM_VALUES.severity.map((s) => (
            <option key={s} value={s}>
              {enumLabel("severity", s)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Raise blocker"}
        </Button>
      </div>
    </form>
  );
}

/** The Team Lead's part (spec: owner, next action, review date, severity, status @tl). */
export function BlockerEditForm({
  id,
  people,
  current,
}: {
  id: string;
  people: Option[];
  current: {
    owner_id: string | null;
    next_action: string | null;
    review_on: string | null;
    severity: string;
    status: string;
    /** The version: a save over a newer row is refused. */
    updated_at: string;
  };
}) {
  const filled = useFilled(current, "updated_at");
  return (
    <BlockerEditFields
      key={filled.round}
      id={id}
      people={people}
      filled={filled}
    />
  );
}

function BlockerEditFields({
  id,
  people,
  filled,
}: {
  id: string;
  people: Option[];
  filled: Filled<Parameters<typeof BlockerEditForm>[0]["current"]>;
}) {
  const [state, action, pending] = useFilledAction(editBlocker, filled);
  const current = filled.start;
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Manage the blocker"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={current.updated_at} />
      <Field
        id="blocker-owner"
        label="Owner"
        error={f.owner_id}
        hint="Who resolves it."
      >
        <FormSelect
          id="blocker-owner"
          name="owner_id"
          defaultValue={v.owner_id ?? current.owner_id ?? ""}
          className={INPUT}
        >
          <option value="">No owner yet</option>
          {people.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="blocker-next" label="Next action" error={f.next_action}>
        <textarea
          id="blocker-next"
          name="next_action"
          rows={2}
          maxLength={1000}
          defaultValue={v.next_action ?? current.next_action ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id="blocker-review" label="Next review" error={f.review_on}>
        <input
          id="blocker-review"
          name="review_on"
          type="date"
          defaultValue={v.review_on ?? current.review_on ?? ""}
          className={INPUT}
        />
      </Field>
      <Field id="blocker-edit-severity" label="Severity" error={f.severity}>
        <FormSelect
          id="blocker-edit-severity"
          name="severity"
          defaultValue={v.severity ?? current.severity}
          className={INPUT}
        >
          {ENUM_VALUES.severity.map((s) => (
            <option key={s} value={s}>
              {enumLabel("severity", s)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="blocker-status" label="Status" error={f.status}>
        <FormSelect
          id="blocker-status"
          name="status"
          defaultValue={v.status ?? current.status}
          className={INPUT}
        >
          {ENUM_VALUES.blocker_status.map((s) => (
            <option key={s} value={s}>
              {enumLabel("blocker_status", s)}
            </option>
          ))}
        </FormSelect>
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending || filled.loading}>
          {pending ? "Saving" : "Save blocker"}
        </Button>
      </div>
    </form>
  );
}
