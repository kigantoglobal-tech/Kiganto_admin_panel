"use client";

import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import {
  type Filled,
  FilledNotice,
  useFilled,
  useFilledAction,
} from "../../_components/Filled";
import { correctDeliverable } from "./DeliverablesActions";
import type { CorrectionValues } from "./DeliverablesModel";

/** The Team Lead corrects a line's count for a month and says why it is behind. */
export function CorrectionForm({
  current,
  name,
}: {
  current: CorrectionValues;
  /** The line and month, for the form's name. */
  name: string;
}) {
  const filled = useFilled(current, "version");
  return <CorrectionFields key={filled.round} filled={filled} name={name} />;
}

function CorrectionFields({
  filled,
  name,
}: {
  filled: Filled<CorrectionValues>;
  name: string;
}) {
  const [state, action, pending] = useFilledAction(correctDeliverable, filled);
  const row = filled.start;
  const v = state.values;
  const f = state.fields ?? {};
  const id = `correct-${row.id}`;
  return (
    <form
      action={action}
      aria-label={`Correct ${name}`}
      className="flex max-w-xl flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="seen" value={row.version} />
      <Field
        id={`${id}-qty`}
        label="Add or take away"
        hint="For example 2, or -1. It stays beside the count, also when the count changes. Empty means no correction."
        error={f.correction_qty}
      >
        <input
          id={`${id}-qty`}
          name="correction_qty"
          inputMode="text"
          autoComplete="off"
          maxLength={10}
          defaultValue={v?.correction_qty ?? row.correction_qty ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id={`${id}-why`}
        label="Reason for the correction"
        error={f.correction_note}
      >
        <textarea
          id={`${id}-why`}
          name="correction_note"
          rows={2}
          maxLength={1000}
          defaultValue={v?.correction_note ?? row.correction_note ?? ""}
          className={INPUT}
        />
      </Field>
      <Field
        id={`${id}-note`}
        label="Why it is behind (optional)"
        hint="Everyone who can open the brand reads this."
        error={f.note}
      >
        <textarea
          id={`${id}-note`}
          name="note"
          rows={2}
          maxLength={1000}
          defaultValue={v?.note ?? row.note ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save"}
        </Button>
      </div>
    </form>
  );
}
