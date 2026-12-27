"use client";

import { useEffect, useRef, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { stepsOffer, suggestedDays } from "../_lib/steps";

/**
 * "Start with the five steps": the first milestones of a new project (Q-33),
 * each with its due day. A milestone needs one, so the days are spread between
 * the project's start and target end once both are known, and stay empty until
 * then; a day the person typed stays as typed. The form gets one value under
 * `name`: the steps as JSON, or an empty list when the box is not ticked.
 *
 * The fields keep `defaultValue`, not `value`: React resets the form after a
 * refused save, and that puts back what is in `defaultValue` (FormSelect.tsx).
 */
export function StepDates({
  id,
  name,
  steps,
  on: startsOn,
  error,
}: {
  id: string;
  name: string;
  steps: readonly string[];
  on: boolean;
  error?: string;
}) {
  const box = useRef<HTMLFieldSetElement>(null);
  const [on, setOn] = useState(startsOn);
  const [range, setRange] = useState({ start: "", end: "" });
  const [typed, setTyped] = useState<Record<number, string>>({});

  // The start and the end are fields of the same form (TechForm).
  useEffect(() => {
    const form = box.current?.form;
    if (!form) return;
    const read = () => {
      const day = (field: string) =>
        (form.elements.namedItem(field) as HTMLInputElement | null)?.value ??
        "";
      setRange((was) => {
        const now = { start: day("start_on"), end: day("target_end_on") };
        return was.start === now.start && was.end === now.end ? was : now;
      });
    };
    read();
    form.addEventListener("input", read);
    form.addEventListener("change", read);
    return () => {
      form.removeEventListener("input", read);
      form.removeEventListener("change", read);
    };
  }, []);

  const suggested = suggestedDays(range.start, range.end, steps.length);
  const days = steps.map((_, i) => typed[i] ?? suggested[i] ?? "");
  const rows = steps.map((step, i) => ({ name: step, due_on: days[i] }));
  const hint = `${id}-hint`;
  const problem = `${id}-error`;
  return (
    <fieldset
      ref={box}
      className="flex min-w-0 flex-col gap-3 rounded-xl border p-3"
      aria-describedby={error ? `${problem} ${hint}` : hint}
    >
      <legend className="sr-only">First milestones</legend>
      <input type="hidden" name={name} value={JSON.stringify(on ? rows : [])} />
      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4"
          defaultChecked={on}
          onChange={(event) => setOn(event.target.checked)}
        />
        {stepsOffer(steps.length)}
      </label>
      <p id={hint} className="text-muted-foreground text-xs">
        {on
          ? "They become the milestones of the project. With a start and a target end the days are spread evenly between them; check them, and change any."
          : `${steps.join(", ")}. You can add milestones on the project's page instead.`}
      </p>
      {on ? (
        <ol className="grid gap-3 sm:grid-cols-2">
          {steps.map((step, i) => (
            <li key={step + i} className="flex min-w-0 flex-col gap-1">
              <label htmlFor={`${id}-${i}`} className="text-sm font-medium">
                {i + 1}. {step}, due
              </label>
              <input
                id={`${id}-${i}`}
                type="date"
                required
                className={INPUT}
                defaultValue={days[i]}
                onChange={(event) => {
                  const day = event.target.value;
                  setTyped((was) => ({ ...was, [i]: day }));
                }}
              />
            </li>
          ))}
        </ol>
      ) : null}
      {error ? (
        <p id={problem} className="text-status-critical text-xs">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
