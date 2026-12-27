"use client";

import { type FormEvent, useActionState, useId, useState } from "react";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import {
  FilledNotice,
  SaveFilled,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { weightText, weightTotal } from "../_lib/model";
import { saveTarget, saveWeights, setCounting } from "../actions";

const UNIT_HINT: Readonly<Record<string, string>> = {
  inr: "in rupees",
  pct: "in percent",
  days: "in days",
  hours: "in hours",
};

export interface TargetStart {
  target: string;
  baseline: string;
  from: string;
  /** updated_at of the newest target shown; empty: there is none. */
  version: string;
}

/**
 * Sets a target from a day on (docs/02 F19). The version is the one the fields
 * were filled with, so an old form never overwrites a newer target.
 */
export function TargetForm({
  code,
  name,
  unit,
  scope,
  earliest,
  start,
  lastMeasured,
}: {
  code: string;
  name: string;
  unit: string;
  /** "role", "company" or "person:<id>". */
  scope: string;
  /** First day of the running period. */
  earliest: string;
  start: TargetStart;
  lastMeasured: string | null;
}) {
  const id = useId();
  const filled = useFilled(start, "version");
  const [state, action, pending] = useFilledAction(saveTarget, filled);
  const value = (field: "target" | "baseline" | "from") =>
    state.values?.[field] ?? filled.start[field];
  const inUnit = UNIT_HINT[unit] ? ` ${UNIT_HINT[unit]}` : "";
  return (
    <form
      action={action}
      aria-label={`Target of ${name}`}
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="seen" value={filled.start.version} />
      <div key={filled.round} className="flex flex-col gap-4">
        <Field
          id={`${id}-target`}
          label={`Target${inUnit}`}
          error={state.fields?.target}
        >
          <input
            id={`${id}-target`}
            name="target"
            inputMode="decimal"
            autoComplete="off"
            required
            className={INPUT}
            defaultValue={value("target")}
          />
        </Field>
        <Field
          id={`${id}-baseline`}
          label={`Baseline${inUnit}`}
          hint={`Where it stood before the target. A KPI counts only with one.${lastMeasured ? ` Last measured: ${lastMeasured}.` : ""}`}
          error={state.fields?.baseline}
        >
          <input
            id={`${id}-baseline`}
            name="baseline"
            inputMode="decimal"
            autoComplete="off"
            className={INPUT}
            defaultValue={value("baseline")}
          />
        </Field>
        <Field
          id={`${id}-from`}
          label="Valid from"
          hint="The running period or later. Finished periods keep the target they had."
          error={state.fields?.from}
        >
          <input
            id={`${id}-from`}
            name="from"
            type="date"
            required
            min={earliest}
            className={INPUT}
            defaultValue={value("from")}
          />
        </Field>
      </div>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save target" />
    </form>
  );
}

export interface WeightRow {
  code: string;
  name: string;
  weight: number | null;
}
interface WeightStart {
  /** {code: weight or null} as stored: what the fields were filled from. */
  version: string;
  weights: Record<string, number | null>;
}

/** The weights of one list, saved together: they add up to 100, or all are empty. */
export function WeightsForm({
  role,
  department,
  label,
  rows,
}: {
  role: string;
  department: string | null;
  label: string;
  rows: readonly WeightRow[];
}) {
  const id = useId();
  const weights = Object.fromEntries(rows.map((r) => [r.code, r.weight]));
  const filled = useFilled<WeightStart>(
    { version: JSON.stringify(weights), weights },
    "version",
  );
  const [state, action, pending] = useFilledAction(saveWeights, filled);
  const shown = (code: string) =>
    state.values?.[code] ?? String(filled.start.weights[code] ?? "");
  const [typed, setTyped] = useState<{ round: number; total: string } | null>(
    null,
  );
  const sum = (values: (string | null)[]) => {
    const { hundredths, any } = weightTotal(values);
    return any
      ? `The weights add up to ${weightText(hundredths)} of 100.`
      : "No weights yet.";
  };
  const total =
    typed && typed.round === filled.round
      ? typed.total
      : sum(rows.map((r) => shown(r.code)));
  const recount = (event: FormEvent<HTMLFormElement>) => {
    const data = new FormData(event.currentTarget);
    setTyped({
      round: filled.round,
      total: sum(rows.map((r) => String(data.get(r.code) ?? ""))),
    });
  };
  return (
    <form
      action={action}
      onInput={recount}
      aria-label={`Weights of ${label}`}
      className="flex max-w-xl flex-col gap-4"
    >
      <input type="hidden" name="role" value={role} />
      <input type="hidden" name="department" value={department ?? ""} />
      <input type="hidden" name="seen" value={filled.start.version} />
      <div key={filled.round} className="grid gap-4 sm:grid-cols-2">
        {rows.map((r) => (
          <Field
            key={r.code}
            id={`${id}-${r.code}`}
            label={`${r.code} ${r.name}`}
            error={state.fields?.[r.code]}
          >
            <input
              id={`${id}-${r.code}`}
              name={r.code}
              inputMode="decimal"
              autoComplete="off"
              className={INPUT}
              defaultValue={shown(r.code)}
            />
          </Field>
        ))}
      </div>
      <p role="status" className="text-sm">
        {total}
      </p>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <SaveFilled filled={filled} pending={pending} label="Save weights" />
    </form>
  );
}

/** Start or stop counting a KPI. A refusal says what is missing first. */
export function CountingButton({
  code,
  name,
  counts,
}: {
  code: string;
  name: string;
  counts: boolean;
}) {
  const [state, action, pending] = useActionState<BrandFormState, FormData>(
    keepTyped(setCounting, "harmless"),
    {},
  );
  const label = counts ? "Stop counting" : "Start counting";
  return (
    <form
      action={action}
      aria-label={`Whether ${name} counts`}
      className="flex flex-col gap-1"
    >
      <input type="hidden" name="code" value={code} />
      <input type="hidden" name="counts" value={counts ? "no" : "yes"} />
      <div>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          disabled={pending}
          aria-label={`${label}: ${name}`}
        >
          {label}
        </Button>
      </div>
      <FormMessage state={state} />
    </form>
  );
}
