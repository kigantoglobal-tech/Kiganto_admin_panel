"use client";

import {
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/people/_components/Filled";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { saveLead } from "../actions";
import { type LeadChoice, leadVerb, type LeadScope } from "../_lib/leads";

/** Who leads one department or heads one unit. */
export function LeadForm({
  scope,
  id,
  name,
  current,
  holder,
  choices,
}: {
  scope: LeadScope;
  id: string;
  name: string;
  /** Only what the form saves: a name here would look like someone else's change after a save. */
  current: { person_id: string | null };
  /** Who holds it now, for the case that they are not on offer. */
  holder: string | null;
  choices: readonly LeadChoice[];
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(saveLead, filled);
  const was = filled.start;
  // Someone who no longer fits is not on offer; the field still shows them.
  const missing =
    was.person_id !== null &&
    !choices.some((c) => c.person_id === was.person_id);
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label={`Who ${leadVerb(scope)} ${name}`}
    >
      <input type="hidden" name="scope" value={scope} />
      <input type="hidden" name="id" value={id} />
      <input
        type="hidden"
        name="was"
        value={JSON.stringify({ person_id: was.person_id })}
      />
      <div key={filled.round}>
        <Field
          id="lead-person"
          label={scope === "unit" ? "Head" : "Lead"}
          error={state.fields?.person_id}
          hint={
            scope === "unit"
              ? "The Business Head, an Operations Head, or the Digital Marketing Head of this unit."
              : "Only people of this department who are not an employee or a sales executive. Give someone the role Team Lead first, if needed."
          }
        >
          <FormSelect
            id="lead-person"
            name="person_id"
            defaultValue={state.values?.person_id ?? was.person_id ?? ""}
            className={INPUT}
          >
            <option value="">Nobody</option>
            {missing ? (
              <option value={was.person_id!}>
                {`${holder ?? "The one who is set"}, does not fit any more`}
              </option>
            ) : null}
            {choices.map((c) => (
              <option key={c.person_id} value={c.person_id}>
                {`${c.name}, ${roleLabel(c.role)}${c.leaves_on ? `, last day ${formatDate(c.leaves_on)}` : ""}${c.hint ? `, ${c.hint}` : ""}`}
              </option>
            ))}
          </FormSelect>
        </Field>
      </div>
      {state.error ? (
        <p role="alert" className="text-status-critical text-sm break-words">
          {state.error}
        </p>
      ) : state.saved ? (
        <p role="status" className="text-status-ok text-sm">
          {state.message ?? "Saved."}
        </p>
      ) : null}
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending || filled.loading}>
          {pending
            ? "Saving"
            : scope === "unit"
              ? "Save the head"
              : "Save the lead"}
        </Button>
      </div>
    </form>
  );
}
