"use client";

import {
  Fragment,
  startTransition,
  useActionState,
  useId,
  useState,
} from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormGrid, FormWide } from "@/components/data/FormCard";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { StepDates } from "./StepDates";

/** What a save answers: the row's new version, or that the row was changed meanwhile. */
export interface TechFormState extends RegisterFormState {
  version?: string;
  stale?: boolean;
}

type FormAction = (
  state: TechFormState,
  formData: FormData,
) => Promise<TechFormState>;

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
    | "checkbox"
    /** The first milestones of a new project; "on" offers them ticked. */
    | "steps";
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
 *
 * With `version`, the form edits a stored row. Any other save on the page
 * refreshes the row while the fields still show the old one (React fills a
 * field once), so the version is kept from the moment the fields were filled
 * and sent as "seen": the database refuses a save over a newer row. It changes
 * only after the person's own save, or when they load the new values.
 */
export function TechForm({
  action,
  label,
  fields,
  hidden = {},
  submit,
  version,
  changedText = "This was changed after the fields here were filled in, so it cannot be saved over. Loading the new values replaces what you typed.",
  loadLabel = "Load the new values",
  onSaved,
}: {
  action: FormAction;
  label: string;
  fields: readonly FieldSpec[];
  hidden?: Readonly<Record<string, string>>;
  submit: string;
  version?: string;
  changedText?: string;
  loadLabel?: string;
  /** After the person's own save, for a window that closes with it. */
  onSaved?: () => void;
}) {
  const current = Object.fromEntries(
    fields.map((field) => [field.name, field.value ?? ""]),
  );
  const [filled, setFilled] = useState({ version, values: current, round: 0 });
  /** The answer that loading the new values put aside, with what was typed. */
  const [aside, setAside] = useState<TechFormState | null>(null);
  const [answer, send, pending] = useActionState<TechFormState, FormData>(
    async (previous, data) => {
      const next = await keepTyped(action, version ? "harmless" : "look")(
        previous,
        data,
      );
      if (next.version !== undefined) {
        const saved = Object.fromEntries(
          Object.keys(current).map((name) => [
            name,
            String(data.get(name) ?? ""),
          ]),
        );
        startTransition(() =>
          setFilled((was) => ({
            ...was,
            version: next.version,
            values: saved,
          })),
        );
      }
      if (next.saved) onSaved?.();
      return next;
    },
    {},
  );
  const state = answer === aside ? {} : answer;
  const changed = version !== filled.version;
  const start: Record<string, string> = changed ? filled.values : current;
  const form = useId();
  const shown = (field: FieldSpec) =>
    state.values?.[field.name] ?? start[field.name] ?? field.value ?? "";
  return (
    <form
      action={send}
      aria-label={label}
      // A short form stays narrow; a longer one fills its card in columns.
      className={cn(
        "flex min-w-0 flex-col gap-4",
        fields.length < 3 && "max-w-xl",
      )}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {filled.version !== undefined ? (
        <input type="hidden" name="seen" value={filled.version} />
      ) : null}
      <FormGrid key={filled.round} className="empty:hidden">
        {fields.map((field) => {
          const id = `${form}-${field.name}`;
          const error = state.fields?.[field.name];
          const common = {
            id,
            name: field.name,
            required: field.required,
            className: INPUT,
          };
          if (field.type === "steps")
            return (
              <FormWide key={field.name}>
                <StepDates
                  id={id}
                  name={field.name}
                  steps={field.options?.map((step) => step.label) ?? []}
                  on={field.value === "on"}
                  error={error}
                />
              </FormWide>
            );
          if (field.type === "checkbox")
            return (
              <div
                key={field.name}
                className="col-span-full flex min-w-0 flex-col gap-1"
              >
                <label htmlFor={id} className="flex items-start gap-2 text-sm">
                  <input
                    id={id}
                    name={field.name}
                    type="checkbox"
                    className="mt-0.5 size-4"
                    aria-describedby={field.hint ? `${id}-hint` : undefined}
                    defaultChecked={
                      (state.values
                        ? state.values[field.name]
                        : shown(field)) === "on"
                    }
                  />
                  {field.label}
                </label>
                {field.hint ? (
                  <p
                    id={`${id}-hint`}
                    className="text-muted-foreground text-xs"
                  >
                    {field.hint}
                  </p>
                ) : null}
              </div>
            );
          const Place = field.type === "textarea" ? FormWide : Fragment;
          return (
            <Place key={field.name}>
              <Field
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
                    type={
                      field.type === "number" ? "text" : (field.type ?? "text")
                    }
                    inputMode={field.type === "number" ? "decimal" : undefined}
                    max={field.max}
                    autoComplete="off"
                    defaultValue={shown(field)}
                  />
                )}
              </Field>
            </Place>
          );
        })}
      </FormGrid>
      <FormMessage state={state} />
      {changed ? (
        <div className="flex flex-col items-start gap-2 text-sm">
          <p>{changedText}</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => {
              setAside(answer);
              setFilled({ version, values: current, round: filled.round + 1 });
            }}
          >
            {loadLabel}
          </Button>
        </div>
      ) : null}
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : submit}
        </Button>
      </div>
    </form>
  );
}

/**
 * One button per next step; the refusal of any of them shows under the row.
 * With `from`, a step is taken only while the record still stands there.
 */
export function StepButtons({
  action,
  label,
  id,
  from,
  steps,
}: {
  action: FormAction;
  label: string;
  id: string;
  from?: string;
  steps: readonly { to: string; label: string }[];
}) {
  const [state, send, pending] = useActionState(
    keepTyped(action, "harmless"),
    {},
  );
  return (
    <form action={send} aria-label={label} className="flex flex-col gap-2">
      <input type="hidden" name="id" value={id} />
      {from ? <input type="hidden" name="from" value={from} /> : null}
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
