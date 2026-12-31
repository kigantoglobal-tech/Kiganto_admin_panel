"use client";

import { useState } from "react";
import {
  FilledNotice,
  type Filled,
  useFilled,
  useFilledAction,
} from "@/app/(app)/people/_components/Filled";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import type {
  Option,
  PersonOption,
  ProjectOption,
  TaskRights,
} from "../_lib/data";
import type { EditFields } from "../_lib/schema";
import { editTask } from "../actions";
import { Field } from "./BlockerForms";
import { INPUT } from "./fieldStyle";
import { PersonSelect } from "./PersonSelect";

export interface TaskEditFormProps {
  taskId: string;
  rights: Exclude<TaskRights, "none">;
  /** Submitted or under review: the person and the due time stay. */
  inReview: boolean;
  /** For the Head of Sales: they stay for good, whatever the status is now (Q-50). */
  stays?: boolean;
  task: EditFields;
  people: PersonOption[];
  /** Their names stand over the people in the list of assignees. */
  departments?: Option[];
  brands: Option[];
  /** null: they could not be read, so the project stays as it is. */
  projects: ProjectOption[] | null;
  /** Names of what the task has now, for the ones no longer in the lists. */
  names: { assignee: string; reviewer: string; brand: string; project: string };
}

/** The choices, with the one the task has now when the list leaves it out (somebody who left, a closed project). */
function withNow(options: Option[], id: string, label: string): Option[] {
  return id === "" || options.some((option) => option.id === id)
    ? options
    : [{ id, label: `${label} (now)` }, ...options];
}

function Choice({
  name,
  label,
  value,
  none,
  options,
  error,
  hint,
  onChange,
}: {
  name: keyof EditFields;
  label: string;
  value: string;
  none?: string;
  options: readonly Option[];
  error?: string;
  hint?: string;
  onChange?: (value: string) => void;
}) {
  return (
    <Field id={`edit-${name}`} label={label} error={error} hint={hint}>
      <FormSelect
        id={`edit-${name}`}
        name={name}
        defaultValue={value}
        onChange={(event) => onChange?.(event.target.value)}
        className={INPUT}
      >
        {none ? <option value="">{none}</option> : null}
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </FormSelect>
    </Field>
  );
}

/**
 * "Edit the task" (docs/02 F8): for whoever public.task_edit_rights names,
 * never for a mere assignee. "details" leaves out the people, the client and
 * the project; "hand_on" is a lead giving a recurring task to somebody else.
 */
export function TaskEditForm(props: TaskEditFormProps) {
  const filled = useFilled(props.task);
  return <Fields key={filled.round} {...props} filled={filled} />;
}

function Fields({
  taskId,
  rights,
  inReview: waits,
  stays = false,
  people,
  departments = [],
  brands,
  projects,
  names,
  filled,
}: TaskEditFormProps & { filled: Filled<EditFields> }) {
  const [state, action, pending] = useFilledAction(editTask, filled);
  const start = filled.start;
  const f = state.fields ?? {};
  const v = (name: keyof EditFields) => state.values?.[name] ?? start[name];
  const [brandId, setBrandId] = useState(start.brand_id);
  const all = rights === "all";
  const inReview = waits || stays;
  const person = (all && !inReview) || rights === "hand_on";
  const fits = (projects ?? []).filter(
    (project) => project.brandId === null || project.brandId === brandId,
  );
  const onProjects =
    brandId === start.brand_id
      ? withNow(fits, start.project_id, names.project)
      : fits;
  return (
    <form
      action={action}
      aria-label={rights === "hand_on" ? "Hand on the task" : "Edit the task"}
      className="flex max-w-2xl flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="task_id" value={taskId} />
      <input type="hidden" name="seen" value={JSON.stringify(start)} />
      {rights === "hand_on" ? null : (
        <>
          <Field id="edit-title" label="Title" error={f.title}>
            <input
              id="edit-title"
              name="title"
              required
              maxLength={200}
              defaultValue={v("title")}
              className={INPUT}
            />
          </Field>
          <Field
            id="edit-description"
            label="Expected outcome"
            error={f.description}
          >
            <textarea
              id="edit-description"
              name="description"
              rows={3}
              maxLength={2000}
              defaultValue={v("description")}
              className={INPUT}
            />
          </Field>
        </>
      )}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {all ? (
          <>
            <Choice
              name="brand_id"
              label="Brand"
              none="No brand (internal)"
              hint="Another brand takes the task off its SOW line."
              value={v("brand_id")}
              options={withNow(brands, start.brand_id, names.brand)}
              error={f.brand_id}
              onChange={setBrandId}
            />
            {projects === null ? (
              <p role="status" className="text-muted-foreground text-sm">
                The projects could not be loaded, so the project stays as it is.
              </p>
            ) : (
              <Choice
                key={brandId}
                name="project_id"
                label="Project"
                none="No project"
                value={
                  onProjects.some((p) => p.id === v("project_id"))
                    ? v("project_id")
                    : ""
                }
                options={onProjects}
                error={f.project_id}
              />
            )}
          </>
        ) : null}
        {person ? (
          <Field id="edit-assignee_id" label="Assignee" error={f.assignee_id}>
            <PersonSelect
              id="edit-assignee_id"
              name="assignee_id"
              defaultValue={v("assignee_id")}
              people={withNow(people, start.assignee_id, names.assignee)}
              departments={departments}
            />
          </Field>
        ) : null}
        {rights === "details" ? null : (
          <Choice
            name="reviewer_id"
            label="Reviewer"
            none="No reviewer yet"
            hint="The Team Lead, somebody above the assignee or the client's Account Manager."
            value={v("reviewer_id")}
            options={withNow(people, start.reviewer_id, names.reviewer)}
            error={f.reviewer_id}
          />
        )}
        {rights === "hand_on" ? null : (
          <>
            {inReview ? null : (
              <Field id="edit-due" label="Due (IST)" error={f.due}>
                <input
                  id="edit-due"
                  name="due"
                  type="datetime-local"
                  required
                  defaultValue={v("due")}
                  className={INPUT}
                />
              </Field>
            )}
            <Choice
              name="priority"
              label="Priority"
              value={v("priority")}
              options={ENUM_VALUES.priority.map((id) => ({
                id,
                label: enumLabel("priority", id),
              }))}
              error={f.priority}
            />
            <Choice
              name="effort"
              label="Effort"
              value={v("effort")}
              options={ENUM_VALUES.effort.map((id) => ({
                id,
                label: enumLabel("effort", id),
              }))}
              error={f.effort}
            />
          </>
        )}
      </div>
      {inReview ? (
        <p className="text-muted-foreground text-sm">
          {stays
            ? "The work was handed in, so its person and its due time stay. Give a new task instead."
            : "The work was handed in, so the person and the due time stay until the review is decided."}
        </p>
      ) : null}
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm">
          {state.error}
        </p>
      ) : state.saved ? (
        <p role="status" className="text-status-ok text-sm">
          {state.message ?? "Saved."}
        </p>
      ) : null}
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending || filled.loading}>
          {pending
            ? "Saving"
            : rights === "hand_on"
              ? "Hand it on"
              : "Save the task"}
        </Button>
      </div>
    </form>
  );
}
