"use client";

import { useActionState, useId } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";

type FormAction = (
  state: RegisterFormState,
  formData: FormData,
) => Promise<RegisterFormState>;

export interface FieldSpec {
  name: string;
  label: string;
  type?:
    | "text"
    | "textarea"
    | "date"
    | "datetime-local"
    | "number"
    | "select"
    | "checkbox";
  /** The stored value; "on" for a ticked box. */
  value?: string;
  options?: readonly Option[];
  /** The empty choice of a select; left out when there is none. */
  empty?: string;
  hint?: string;
  required?: boolean;
  max?: string;
}

/**
 * One form of the AI and Tech pages, from a list of fields. A refused save
 * gives the values back (`state.values`), so what the person chose stays:
 * selects through FormSelect, tick boxes from the same values.
 */
export function TechForm({
  action,
  label,
  fields,
  hidden = {},
  submit,
  className = "flex max-w-xl flex-col gap-4",
}: {
  action: FormAction;
  label: string;
  fields: readonly FieldSpec[];
  hidden?: Readonly<Record<string, string>>;
  submit: string;
  className?: string;
}) {
  const [state, send, pending] = useActionState(action, {});
  const form = useId();
  const shown = (field: FieldSpec) =>
    state.values?.[field.name] ?? field.value ?? "";
  return (
    <form action={send} aria-label={label} className={className}>
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {fields.map((field) => {
        const id = `${form}-${field.name}`;
        const error = state.fields?.[field.name];
        const common = {
          id,
          name: field.name,
          required: field.required,
          className: INPUT,
        };
        if (field.type === "checkbox")
          return (
            <div key={field.name} className="flex flex-col gap-1">
              <label htmlFor={id} className="flex items-start gap-2 text-sm">
                <input
                  id={id}
                  name={field.name}
                  type="checkbox"
                  className="mt-0.5 size-4"
                  aria-describedby={field.hint ? `${id}-hint` : undefined}
                  defaultChecked={
                    (state.values ? state.values[field.name] : field.value) ===
                    "on"
                  }
                />
                {field.label}
              </label>
              {field.hint ? (
                <p id={`${id}-hint`} className="text-muted-foreground text-xs">
                  {field.hint}
                </p>
              ) : null}
            </div>
          );
        return (
          <Field
            key={field.name}
            id={id}
            label={field.label}
            hint={field.hint}
            error={error}
          >
            {field.type === "select" ? (
              <FormSelect {...common} defaultValue={shown(field)}>
                {field.empty !== undefined ? (
                  <option value="">{field.empty}</option>
                ) : null}
                {field.options?.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </FormSelect>
            ) : field.type === "textarea" ? (
              <textarea {...common} rows={3} defaultValue={shown(field)} />
            ) : (
              <input
                {...common}
                type={field.type === "number" ? "text" : (field.type ?? "text")}
                inputMode={field.type === "number" ? "decimal" : undefined}
                max={field.max}
                autoComplete="off"
                defaultValue={shown(field)}
              />
            )}
          </Field>
        );
      })}
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : submit}
        </Button>
      </div>
    </form>
  );
}

/** One button per next step; the refusal of any of them shows under the row. */
export function StepButtons({
  action,
  label,
  id,
  steps,
}: {
  action: FormAction;
  label: string;
  id: string;
  steps: readonly { to: string; label: string }[];
}) {
  const [state, send, pending] = useActionState(action, {});
  return (
    <form action={send} aria-label={label} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-wrap gap-2">
        {steps.map((step) => (
          <Button
            key={step.to}
            type="submit"
            name="to"
            value={step.to}
            variant="outline"
            size="sm"
            disabled={pending}
          >
            {step.label}
          </Button>
        ))}
      </div>
      <FormMessage state={state} />
    </form>
  );
}
