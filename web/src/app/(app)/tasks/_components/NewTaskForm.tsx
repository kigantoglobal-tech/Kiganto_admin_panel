"use client";

import { CancelLink } from "@/components/layout/BackLink";
import { useActionState, useRef, useState } from "react";
import { FormActions, FormGrid, FormWide } from "@/components/data/FormCard";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import type { FormOptions, SowLineOption } from "../_lib/data";
import { FROM_LIST, NOT_THESE } from "../_lib/schema";
import { createTask, type FormState } from "../actions";
import type { ProjectOption } from "../_lib/data";
import { INPUT } from "./fieldStyle";
import { PersonSelect } from "./PersonSelect";

export interface NewTaskFormProps {
  /** Above the list of tasks: the common fields first, the others behind "More fields"; saved, the list opens the new task. */
  short?: boolean;
  /** Where Cancel leads. */
  cancelHref?: string;
  options: FormOptions;
  /** Lines of the signed SOWs the person can see, of every brand (P2-T04); null: not loaded. */
  sowLines?: SowLineOption[] | null;
  meId: string;
  /** The default due time, as an IST datetime-local value. */
  defaultDue: string;
  defaultDepartment: string | null;
  /** Choosing the person also chooses their department: a task from the Head of Sales stands there (Q-50). */
  departmentFollows?: boolean;
  /** The projects that still run; null: not loaded. */
  projects?: ProjectOption[] | null;
  /** The decision this task follows from (docs/02 F22). */
  decision?: {
    id: string;
    title: string;
    text: string;
    brandId: string | null;
  } | null;
}

function Field({
  name,
  label,
  error,
  children,
}: {
  name: string;
  label: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex max-w-full min-w-0 flex-col gap-1">
      <label htmlFor={`task-${name}`} className="text-sm font-medium">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`task-${name}-error`} className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/**
 * New task (docs/02 F8: title, department, assignee, priority, effort and due
 * date are required). The same zod schema validates the Server Action; the
 * database checks who may assign whom (can_write_task) and gives the key.
 */
export function NewTaskForm({
  short = false,
  cancelHref,
  options,
  sowLines = [],
  meId,
  defaultDue,
  defaultDepartment,
  departmentFollows = false,
  projects = [],
  decision = null,
}: NewTaskFormProps) {
  const [state, action, pending] = useActionState<FormState, FormData>(
    keepTyped(createTask),
    {},
  );
  const values = state.values ?? {};
  // Only which lines and projects are offered: the form itself sends the brand.
  const startBrand = options.brands.some((b) => b.id === decision?.brandId)
    ? (decision?.brandId ?? "")
    : "";
  const [brandId, setBrandId] = useState(startBrand);
  const lines = (sowLines ?? []).filter((line) => line.brandId === brandId);
  const onProjects = (projects ?? []).filter(
    (project) => project.brandId === null || project.brandId === brandId,
  );
  const errors = state.fields ?? {};
  const department = useRef<HTMLSelectElement>(null);
  /** For somebody without a department: the ones to choose from. */
  const [choose, setChoose] = useState<string | null>(null);
  const [asked, setAsked] = useState(false);
  // Hidden, not left out: what was typed there stays and is sent.
  const shown =
    !short ||
    asked ||
    Boolean(errors.description ?? errors.project_id ?? errors.sow_item_id);
  const described = (name: string) =>
    errors[name]
      ? { "aria-invalid": true, "aria-describedby": `task-${name}-error` }
      : {};

  return (
    <form action={action} className="flex flex-col gap-4" noValidate>
      {short ? <input type="hidden" name={FROM_LIST} value="1" /> : null}
      <input type="hidden" name={NOT_THESE} value={values[NOT_THESE] ?? ""} />
      {decision ? (
        <>
          <input type="hidden" name="decision_id" value={decision.id} />
          <p className="text-sm">
            This task follows from the decision{" "}
            <span className="font-medium">{decision.title}</span>. What was
            decided is copied below; everyone who sees the task reads it.
          </p>
        </>
      ) : null}
      <FormGrid>
        <FormWide>
          <Field name="title" label="Title (required)" error={errors.title}>
            <input
              id="task-title"
              name="title"
              required
              maxLength={200}
              defaultValue={values.title ?? ""}
              className={INPUT}
              {...described("title")}
            />
          </Field>
        </FormWide>
        <Field
          name="assignee_id"
          label="Assignee (required)"
          error={errors.assignee_id}
        >
          <PersonSelect
            id="task-assignee_id"
            name="assignee_id"
            required
            none="Choose a person"
            defaultValue={values.assignee_id ?? meId}
            people={options.people.map((option) =>
              option.id === meId
                ? { ...option, label: `${option.label} (me)` }
                : option,
            )}
            departments={options.departments}
            onChoose={(person) => {
              if (!departmentFollows || !department.current || !person) return;
              // What it holds then is sent, and comes back after a refusal.
              department.current.value = person.departmentId ?? "";
              const fits = options.departments.filter(
                (d) => !person.unitId || d.unitId === person.unitId,
              );
              setChoose(
                person.departmentId
                  ? null
                  : `${person.label} has no department. Choose one of: ${fits.map((d) => d.label).join(", ")}.`,
              );
            }}
            {...described("assignee_id")}
          />
        </Field>
        <Field name="reviewer_id" label="Reviewer" error={errors.reviewer_id}>
          <FormSelect
            id="task-reviewer_id"
            name="reviewer_id"
            defaultValue={values.reviewer_id ?? ""}
            className={INPUT}
            {...described("reviewer_id")}
          >
            <option value="">No reviewer yet</option>
            {options.people.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field
          name="department_id"
          label="Department (required)"
          error={errors.department_id}
        >
          <FormSelect
            ref={department}
            id="task-department_id"
            name="department_id"
            required
            defaultValue={values.department_id ?? defaultDepartment ?? ""}
            className={INPUT}
            {...described("department_id")}
          >
            <option value="">Choose a department</option>
            {options.departments.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </FormSelect>
          {departmentFollows ? (
            <p
              role="status"
              className="text-muted-foreground text-xs empty:hidden"
            >
              {choose}
            </p>
          ) : null}
        </Field>
        <Field name="brand_id" label="Brand" error={errors.brand_id}>
          <FormSelect
            id="task-brand_id"
            name="brand_id"
            defaultValue={values.brand_id ?? startBrand}
            onChange={(event) => setBrandId(event.target.value)}
            className={INPUT}
            {...described("brand_id")}
          >
            <option value="">No brand (internal)</option>
            {options.brands.map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field
          name="priority"
          label="Priority (required)"
          error={errors.priority}
        >
          <FormSelect
            id="task-priority"
            name="priority"
            required
            defaultValue={values.priority ?? "normal"}
            className={INPUT}
            {...described("priority")}
          >
            {ENUM_VALUES.priority.map((value) => (
              <option key={value} value={value}>
                {enumLabel("priority", value)}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field name="effort" label="Effort (required)" error={errors.effort}>
          <FormSelect
            id="task-effort"
            name="effort"
            required
            defaultValue={values.effort ?? "s"}
            className={INPUT}
            {...described("effort")}
          >
            {ENUM_VALUES.effort.map((value) => (
              <option key={value} value={value}>
                {enumLabel("effort", value)}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field name="due" label="Due (IST, required)" error={errors.due}>
          <input
            id="task-due"
            name="due"
            type="datetime-local"
            required
            defaultValue={values.due ?? defaultDue}
            className={INPUT}
            {...described("due")}
          />
        </Field>
        <div className={shown ? "contents" : "hidden"}>
          <FormWide>
            <Field
              name="description"
              label="Expected outcome"
              error={errors.description}
            >
              <textarea
                id="task-description"
                name="description"
                rows={3}
                maxLength={2000}
                defaultValue={values.description ?? decision?.text ?? ""}
                className={INPUT}
                {...described("description")}
              />
            </Field>
          </FormWide>
          {onProjects.length > 0 ? (
            <Field name="project_id" label="Project" error={errors.project_id}>
              <FormSelect
                key={brandId}
                id="task-project_id"
                name="project_id"
                defaultValue={
                  onProjects.some((p) => p.id === values.project_id)
                    ? values.project_id
                    : ""
                }
                className={INPUT}
                {...described("project_id")}
              >
                <option value="">No project</option>
                {onProjects.map((project) => (
                  <option key={project.id} value={project.id}>
                    {project.label}
                  </option>
                ))}
              </FormSelect>
            </Field>
          ) : null}
          {projects === null ? (
            <p role="status" className="text-muted-foreground text-sm">
              The projects could not be loaded. File the task without one;
              whoever approves it can add the project later, on its page.
            </p>
          ) : null}
          {sowLines === null && brandId ? (
            <p role="status" className="text-muted-foreground text-sm">
              The SOW lines could not be loaded. File the task without one; its
              approver can link it later, on its page.
            </p>
          ) : null}
          {lines.length > 0 ? (
            <Field
              name="sow_item_id"
              label="SOW line it delivers"
              error={errors.sow_item_id}
            >
              <FormSelect
                key={brandId}
                id="task-sow_item_id"
                name="sow_item_id"
                defaultValue={
                  lines.some((line) => line.id === values.sow_item_id)
                    ? values.sow_item_id
                    : ""
                }
                className={INPUT}
                {...described("sow_item_id")}
              >
                <option value="">Not linked</option>
                {lines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.label}
                  </option>
                ))}
              </FormSelect>
            </Field>
          ) : null}
          <FormWide>
            {decision ? null : (
              <div className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="improvement"
                    value="on"
                    defaultChecked={values.improvement === "on"}
                    aria-describedby="task-improvement-hint"
                    className="size-4"
                  />
                  Process improvement
                </label>
                <p
                  id="task-improvement-hint"
                  className="text-muted-foreground text-xs"
                >
                  Tick it when the task makes the way we work better. It cannot
                  be changed later.
                </p>
              </div>
            )}
          </FormWide>
        </div>
        <FormActions>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving" : "Create task"}
          </Button>
          {short ? (
            <Button
              type="button"
              variant="outline"
              aria-expanded={shown}
              onClick={() => setAsked(!asked)}
            >
              More fields
            </Button>
          ) : null}
          {cancelHref ? (
            <CancelLink
              href={cancelHref}
              scroll={false}
              className={buttonVariants({ variant: "ghost" })}
            >
              Cancel
            </CancelLink>
          ) : null}
          <div aria-live="polite" className="min-w-0">
            {state.error ? (
              <p role="alert" className="text-status-critical text-sm">
                {state.error}
              </p>
            ) : null}
          </div>
        </FormActions>
      </FormGrid>
    </form>
  );
}
