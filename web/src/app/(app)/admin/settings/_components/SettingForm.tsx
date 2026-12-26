"use client";

import { startTransition, useActionState, useState } from "react";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { saveSetting, type SettingState } from "../actions";
import {
  type Draft,
  fromDraft,
  type Json,
  type Read,
  type Rule,
  toDraft,
} from "../_lib/settings";
import { ValueField } from "./ValueField";

interface Row {
  /** The stored value as JSON text: what the fields were filled from, and its own version. */
  value: string;
}

/** The fields of one settings key. What was typed stays until it is saved or the new value is loaded. */
export function SettingForm({
  settingKey,
  label,
  rule,
  value,
}: {
  settingKey: string;
  label: string;
  rule: Rule;
  value: Json;
}) {
  const filled = useFilled<Row>({ value: JSON.stringify(value) }, "value");
  const [state, save, pending] = useActionState<SettingState, Read>(
    async (_, next) => {
      if ("problem" in next) return { error: next.problem };
      const answer = await saveSetting({
        key: settingKey,
        value: next.value,
        seen: JSON.parse(filled.start.value) as Json,
      }).catch((): SettingState => ({
        error:
          "The server did not answer. What you typed is still here: try again in a moment.",
      }));
      const stored = answer.stored as Partial<Row> | undefined;
      if (stored) startTransition(() => filled.stored(stored));
      return answer;
    },
    {},
  );

  return (
    <Fields
      key={filled.round}
      label={label}
      rule={rule}
      filled={filled}
      state={state}
      pending={pending}
      submit={(next) => startTransition(() => save(next))}
    />
  );
}

function Fields({
  label,
  rule,
  filled,
  state,
  pending,
  submit,
}: {
  label: string;
  rule: Rule;
  filled: Filled<Row>;
  state: SettingState;
  pending: boolean;
  submit: (next: Read) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    toDraft(rule, JSON.parse(filled.start.value) as Json),
  );
  return (
    <form
      aria-label={`Change ${label}`}
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        submit(fromDraft(rule, draft));
      }}
    >
      <ValueField rule={rule} draft={draft} label={label} onChange={setDraft} />
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm break-words">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="text-status-ok text-sm">
          Saved.
        </p>
      ) : null}
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label="Save"
        ariaLabel={`Save ${label}`}
      />
    </form>
  );
}
