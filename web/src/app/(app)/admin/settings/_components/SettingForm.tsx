"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { Button } from "@/components/ui/button";
import { answerOr } from "@/lib/keep-typed";
import { saveSetting, type SettingState } from "../actions";
import {
  ASK_FIRST,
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

type Send = Read & { confirmed: boolean };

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
  const [state, save, pending] = useActionState<SettingState, Send>(
    async (_, next) => {
      if ("problem" in next) return { error: next.problem };
      const answer = await answerOr<SettingState>(
        saveSetting({
          key: settingKey,
          value: next.value,
          confirmed: next.confirmed,
          seen: JSON.parse(filled.start.value) as Json,
        }),
        (error) => ({ error }),
        "harmless",
      );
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
      question={ASK_FIRST[settingKey]}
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
  question,
  rule,
  filled,
  state,
  pending,
  submit,
}: {
  label: string;
  question: string | undefined;
  rule: Rule;
  filled: Filled<Row>;
  state: SettingState;
  pending: boolean;
  submit: (next: Send) => void;
}) {
  const [draft, setDraft] = useState<Draft>(() =>
    toDraft(rule, JSON.parse(filled.start.value) as Json),
  );
  const [asking, setAsking] = useState(false);
  const send = (confirmed: boolean) => {
    const read = fromDraft(rule, draft);
    setAsking(!("problem" in read) && !confirmed);
    submit({ ...read, confirmed });
  };
  return (
    <form
      aria-label={`Change ${label}`}
      noValidate
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        send(false);
      }}
    >
      <ValueField
        rule={rule}
        draft={draft}
        label={label}
        onChange={(next) => {
          setAsking(false);
          setDraft(next);
        }}
      />
      {question && asking && state.confirm && !pending ? (
        <Question
          label={label}
          text={question}
          yes={() => send(true)}
          no={() => setAsking(false)}
        />
      ) : null}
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

function Question({
  label,
  text,
  yes,
  no,
}: {
  label: string;
  text: string;
  yes: () => void;
  no: () => void;
}) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => line.current?.focus(), []);
  return (
    <div
      role="group"
      aria-label={`Change ${label}?`}
      className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
    >
      <p ref={line} tabIndex={-1} className="outline-none">
        {text}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={yes}>
          Change it
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={no}>
          Keep it as it is
        </Button>
      </div>
    </div>
  );
}
