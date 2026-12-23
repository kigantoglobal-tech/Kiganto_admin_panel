"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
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
    raiseDecision,
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const area = (name: string, label: string, rows = 3) => (
    <Field id={`decision-${name}`} label={label} error={f[name]}>
      <textarea
        id={`decision-${name}`}
        name={name}
        rows={rows}
        defaultValue={v[name] ?? ""}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Raise a decision"
    >
      <Field id="decision-title" label="Decision needed" error={f.title}>
        <input
          id="decision-title"
          name="title"
          required
          maxLength={200}
          defaultValue={v.title ?? ""}
          className={INPUT}
          aria-invalid={f.title ? true : undefined}
          aria-describedby={f.title ? "decision-title-error" : undefined}
        />
      </Field>
      {area("context", "Context (optional)")}
      {area("options", "Options considered (optional)")}
      {area("recommendation", "Recommendation (optional)", 2)}
      {area("impact_if_delayed", "Impact if delayed (optional)", 2)}
      <Field id="decision-decider" label="Decider" error={f.decider_id}>
        <select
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
        </select>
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
        <select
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
        </select>
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Raise decision"}
        </Button>
      </div>
    </form>
  );
}

/** The Founder's or Business Head's answer: decided (with what), deferred or cancelled. */
export function DecideForm({
  id,
  status,
  decision,
}: {
  id: string;
  status: string;
  decision: string | null;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    decideDecision,
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Decide"
    >
      <input type="hidden" name="id" value={id} />
      <Field id="decide-text" label="What was decided" error={f.decision}>
        <textarea
          id="decide-text"
          name="decision"
          rows={3}
          defaultValue={v.decision ?? decision ?? ""}
          className={INPUT}
          aria-invalid={f.decision ? true : undefined}
          aria-describedby={f.decision ? "decide-text-error" : undefined}
        />
      </Field>
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" name="status" value="decided" disabled={pending}>
          {status === "decided" ? "Save decision" : "Decide"}
        </Button>
        {status === "open" ? (
          <>
            <Button
              type="submit"
              name="status"
              value="deferred"
              variant="outline"
              disabled={pending}
            >
              Defer
            </Button>
            <Button
              type="submit"
              name="status"
              value="cancelled"
              variant="outline"
              disabled={pending}
            >
              Cancel decision
            </Button>
          </>
        ) : (
          <Button
            type="submit"
            name="status"
            value="open"
            variant="outline"
            disabled={pending}
          >
            Re-open
          </Button>
        )}
      </div>
    </form>
  );
}
