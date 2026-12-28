"use client";

import { useActionState } from "react";
import {
  type Filled,
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import { FormActions, FormGrid, FormWide } from "@/components/data/FormCard";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { keepTyped } from "@/lib/keep-typed";
import { decideDecision, raiseDecision } from "../actions";

/** Raise a decision for the Founder or the Business Head (docs/02 F22). */
export function DecisionRaiseForm({
  deciders,
  brands,
}: {
  deciders: Option[];
  brands: Option[];
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(raiseDecision, "once"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const area = (name: string, label: string) => (
    <Field id={`decision-${name}`} label={label} error={f[name]}>
      <textarea
        id={`decision-${name}`}
        name={name}
        rows={2}
        defaultValue={v[name] ?? ""}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form action={action} aria-label="Raise a decision">
      <FormGrid>
        <FormWide>
          <Field id="decision-title" label="Decision needed" error={f.title}>
            <input
              id="decision-title"
              name="title"
              required
              maxLength={200}
              defaultValue={v.title ?? ""}
              className={INPUT}
            />
          </Field>
        </FormWide>
        {area("context", "Context (optional)")}
        {area("options", "Options considered (optional)")}
        {area("recommendation", "Recommendation (optional)")}
        {area("impact_if_delayed", "Impact if delayed (optional)")}
        <Field id="decision-decider" label="Decider" error={f.decider_id}>
          <FormSelect
            id="decision-decider"
            name="decider_id"
            required
            defaultValue={v.decider_id ?? deciders[0]?.id ?? ""}
            className={INPUT}
          >
            {deciders.map((d) => (
              <option key={d.id} value={d.id}>
                {d.label}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field id="decision-by" label="Needed by" error={f.required_by}>
          <input
            id="decision-by"
            name="required_by"
            type="date"
            required
            defaultValue={v.required_by ?? ""}
            className={INPUT}
          />
        </Field>
        <Field id="decision-brand" label="Brand (optional)" error={f.brand_id}>
          <FormSelect
            id="decision-brand"
            name="brand_id"
            defaultValue={v.brand_id ?? ""}
            className={INPUT}
          >
            <option value="">No brand</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </FormSelect>
        </Field>
        <FormActions>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving" : "Raise decision"}
          </Button>
          <FormMessage state={state} />
        </FormActions>
      </FormGrid>
    </form>
  );
}

interface Decided {
  status: string;
  decision: string | null;
  required_by: string;
  /** The version: a save over a newer one is refused. */
  updated_at: string;
}

/** The Founder's or Business Head's answer: decided (with what), deferred to a new day, or cancelled. */
export function DecideForm({ id, current }: { id: string; current: Decided }) {
  const filled = useFilled(current, "updated_at");
  return <DecideFields key={filled.round} id={id} filled={filled} />;
}

function DecideFields({ id, filled }: { id: string; filled: Filled<Decided> }) {
  const [state, action, pending] = useFilledAction(decideDecision, filled);
  const { status, decision, required_by, updated_at } = filled.start;
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const off = pending || filled.loading;
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Decide"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={updated_at} />
      <Field id="decide-text" label="What was decided" error={f.decision}>
        <textarea
          id="decide-text"
          name="decision"
          rows={3}
          defaultValue={v.decision ?? decision ?? ""}
          className={INPUT}
        />
      </Field>
      {status === "open" || status === "deferred" ? (
        <Field
          id="decide-new-day"
          label="New day"
          error={f.required_by}
          hint="Needed only when you defer: the day you will decide it by."
        >
          <input
            id="decide-new-day"
            name="required_by"
            type="date"
            defaultValue={
              v.required_by ?? (status === "deferred" ? required_by : "")
            }
            className={INPUT}
          />
        </Field>
      ) : null}
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="status" value="decided" disabled={off}>
          {status === "decided" ? "Save decision" : "Decide"}
        </Button>
        {status === "open" || status === "deferred" ? (
          <Button
            type="submit"
            name="status"
            value="deferred"
            variant="outline"
            disabled={off}
          >
            {status === "deferred" ? "Defer again" : "Defer"}
          </Button>
        ) : null}
        {status === "open" ? (
          <Button
            type="submit"
            name="status"
            value="cancelled"
            variant="outline"
            disabled={off}
          >
            Cancel decision
          </Button>
        ) : (
          <Button
            type="submit"
            name="status"
            value="open"
            variant="outline"
            disabled={off}
          >
            Re-open
          </Button>
        )}
      </div>
    </form>
  );
}
