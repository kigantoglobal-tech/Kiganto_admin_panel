"use client";

import {
  startTransition,
  useActionState,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import { answerOr } from "@/lib/keep-typed";
import { cn } from "@/lib/utils";
import { type RuleState, saveRule } from "../actions";
import {
  type AlertRule,
  draftLadder,
  LEVELS,
  limitText,
  paramLabel,
  type Params,
  previewSentence,
  readDraft,
  resolveLadder,
  type RuleDraft,
  type RuleValues,
  ruleValues,
  SEVERITIES,
  type Severity,
  type StepDraft,
  targetLabel,
  TARGETS,
  type Timing,
  TIMINGS,
  toRuleDraft,
  toStepDrafts,
  valuesText,
} from "../_lib/rules";

interface Row {
  /** The values the form was filled from, as JSON text: their own version. */
  value: string;
}

type Send = { values: RuleValues; confirmed: boolean } | { problem: string };

/**
 * Changes one rule. Only the parts this person may change have fields; the
 * sentence under them says who would be told, while it is being typed.
 */
export function RuleForm({ rule }: { rule: AlertRule }) {
  const filled = useFilled<Row>(
    { value: valuesText(ruleValues(rule)) },
    "value",
  );
  const [state, save, pending] = useActionState<RuleState, Send>(
    async (_, next) => {
      if ("problem" in next) return { error: next.problem };
      const answer = await answerOr<RuleState>(
        saveRule({
          code: rule.code,
          values: next.values,
          seen: JSON.parse(filled.start.value) as RuleValues,
          confirmed: next.confirmed,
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
      rule={rule}
      filled={filled}
      state={state}
      pending={pending}
      send={(next) => startTransition(() => save(next))}
    />
  );
}

function Fields({
  rule,
  filled,
  state,
  pending,
  send,
}: {
  rule: AlertRule;
  filled: Filled<Row>;
  state: RuleState;
  pending: boolean;
  send: (next: Send) => void;
}) {
  const [draft, setDraft] = useState<RuleDraft>(() =>
    toRuleDraft(JSON.parse(filled.start.value) as RuleValues),
  );
  const [asking, setAsking] = useState(false);
  const id = useId();
  const set = (part: Partial<RuleDraft>) => {
    setAsking(false);
    setDraft((was) => ({ ...was, ...part }));
  };
  const mayChange = (column: keyof RuleValues) =>
    rule.editable_columns.includes(column);
  const submit = (confirmed: boolean) => {
    const read = readDraft(rule, draft);
    setAsking(!("problem" in read) && !confirmed);
    send("problem" in read ? read : { values: read.values, confirmed });
  };
  const standard = () =>
    resolveLadder(rule.standard_ladder, draft.params as Params);
  const ladder = draft.steps ? draftLadder(draft.steps) : standard();

  return (
    <form
      aria-label={`Change ${rule.name}`}
      noValidate
      className="flex flex-col gap-4 text-sm"
      onSubmit={(event) => {
        event.preventDefault();
        submit(false);
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label className="flex min-w-0 items-center gap-2">
          <input
            type="checkbox"
            className="size-4 shrink-0"
            checked={draft.enabled}
            onChange={(event) => set({ enabled: event.target.checked })}
          />
          <span>Switched on</span>
        </label>
        {mayChange("manual_resolve") ? (
          <label className="flex min-w-0 items-center gap-2">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={draft.manual_resolve}
              onChange={(event) =>
                set({ manual_resolve: event.target.checked })
              }
            />
            <span>A person must close it (it does not clear by itself)</span>
          </label>
        ) : null}
        {mayChange("severity") ? (
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${id}-severity`} className="font-medium">
              Severity
            </label>
            <select
              id={`${id}-severity`}
              className={cn(INPUT, "w-full min-w-0")}
              value={draft.severity}
              onChange={(event) =>
                set({ severity: event.target.value as Severity })
              }
            >
              {SEVERITIES.map((value) => (
                <option key={value} value={value}>
                  {enumLabel("severity", value)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {Object.entries(rule.limits).map(([key, limit]) => (
          <div key={key} className="flex min-w-0 flex-col gap-1">
            <label htmlFor={`${id}-${key}`} className="font-medium break-words">
              {paramLabel(rule.code, key)}
            </label>
            <input
              id={`${id}-${key}`}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              className={cn(INPUT, "w-full min-w-0")}
              aria-describedby={`${id}-${key}-limit`}
              value={draft.params[key] ?? ""}
              onChange={(event) =>
                set({ params: { ...draft.params, [key]: event.target.value } })
              }
            />
            <span
              id={`${id}-${key}-limit`}
              className="text-muted-foreground text-xs"
            >
              {limitText(limit)}. The standard is{" "}
              {String(rule.param_defaults[key])}.
            </span>
          </div>
        ))}
      </div>

      {mayChange("escalation") ? (
        <fieldset className="flex min-w-0 flex-col gap-3">
          <legend className="mb-2 font-medium">Who is told later</legend>
          <label className="flex min-w-0 items-center gap-2">
            <input
              type="checkbox"
              className="size-4 shrink-0"
              checked={draft.steps === null}
              onChange={(event) =>
                set({
                  steps: event.target.checked ? null : toStepDrafts(standard()),
                })
              }
            />
            <span>Use the standard steps of this rule</span>
          </label>
          {draft.steps?.map((step, index) => (
            <StepFields
              key={LEVELS[index]}
              level={LEVELS[index]}
              step={step}
              onChange={(next) =>
                set({
                  steps: draft.steps!.map((old, i) =>
                    i === index ? next : old,
                  ),
                })
              }
            />
          ))}
        </fieldset>
      ) : null}

      <p
        className="bg-muted rounded-lg p-3 break-words"
        data-preview=""
        aria-live="polite"
      >
        {draft.enabled
          ? previewSentence(rule, ladder)
          : "Nobody is told: the rule is switched off."}
      </p>

      {asking && state.confirm && !pending ? (
        <Confirm
          rule={rule}
          yes={() => submit(true)}
          no={() => setAsking(false)}
        />
      ) : null}
      {state.error ? (
        <p role="alert" className="text-status-critical break-words">
          {state.error}
        </p>
      ) : null}
      {state.saved ? (
        <p role="status" className="text-status-ok">
          Saved. It counts from the next time the rule runs.
        </p>
      ) : null}
      <FilledNotice filled={filled} state={state} />
      <SaveFilled
        filled={filled}
        pending={pending}
        label="Save"
        ariaLabel={`Save ${rule.name}`}
      />
    </form>
  );
}

function Confirm({
  rule,
  yes,
  no,
}: {
  rule: AlertRule;
  yes: () => void;
  no: () => void;
}) {
  const question = useRef<HTMLParagraphElement>(null);
  useEffect(() => question.current?.focus(), []);
  return (
    <div
      role="group"
      aria-label={`Switch off ${rule.name}?`}
      className="flex flex-col gap-2 rounded-lg border p-3"
    >
      <p ref={question} tabIndex={-1} className="outline-none">
        {rule.name} is a serious rule. When it is off, nobody is told
        {rule.open_count
          ? `, and its ${rule.open_count} open ${rule.open_count === 1 ? "alert closes" : "alerts close"} at the next run`
          : ""}
        . Switch it off?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" onClick={yes}>
          Switch it off
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={no}>
          Keep it on
        </Button>
      </div>
    </div>
  );
}

function StepFields({
  level,
  step,
  onChange,
}: {
  level: number;
  step: StepDraft;
  onChange: (step: StepDraft) => void;
}) {
  const id = useId();
  const targets = [
    ...Object.keys(TARGETS),
    // One a later release has added.
    ...step.to.filter((target) => !(target in TARGETS)),
  ];
  return (
    <div
      role="group"
      aria-label={`Step ${level}`}
      className="flex min-w-0 flex-col gap-3 rounded-lg border p-3"
    >
      <label className="flex items-center gap-2 font-medium">
        <input
          type="checkbox"
          className="size-4 shrink-0"
          checked={step.on}
          onChange={(event) => onChange({ ...step, on: event.target.checked })}
        />
        <span>Use step {level}</span>
      </label>
      {step.on ? (
        <>
          <div
            role="group"
            aria-label={`Who is told in step ${level}`}
            className="flex flex-wrap gap-x-4 gap-y-2"
          >
            {targets.map((target) => (
              <label key={target} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  className="size-4 shrink-0"
                  checked={step.to.includes(target)}
                  onChange={(event) =>
                    onChange({
                      ...step,
                      to: event.target.checked
                        ? [...step.to, target]
                        : step.to.filter((item) => item !== target),
                    })
                  }
                />
                <span>{targetLabel(target).replace(/^the /, "")}</span>
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-timing`} className="font-medium">
                When
              </label>
              <select
                id={`${id}-timing`}
                className={cn(INPUT, "w-full min-w-0")}
                value={step.timing}
                onChange={(event) => {
                  const timing = event.target.value as Timing;
                  onChange({
                    ...step,
                    timing,
                    // A clock time is no number of hours, and the other way round.
                    when:
                      timing === "next_working_day_at"
                        ? "09:30"
                        : step.timing === "next_working_day_at"
                          ? "1"
                          : step.when,
                  });
                }}
              >
                {TIMINGS.map((timing) => (
                  <option key={timing.value} value={timing.value}>
                    {timing.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-when`} className="font-medium">
                {step.timing === "after_hours"
                  ? "Hours"
                  : step.timing === "after_working_days"
                    ? "Working days"
                    : "Time"}
              </label>
              <input
                id={`${id}-when`}
                type={step.timing === "next_working_day_at" ? "time" : "text"}
                inputMode="decimal"
                autoComplete="off"
                className={cn(INPUT, "w-full min-w-0")}
                value={step.when}
                onChange={(event) =>
                  onChange({ ...step, when: event.target.value })
                }
              />
            </div>
          </div>
          {step.ownerRole ? (
            <p className="text-muted-foreground">
              Only when the owner of the alert is {targetLabel(step.ownerRole)}.
            </p>
          ) : null}
        </>
      ) : null}
    </div>
  );
}
