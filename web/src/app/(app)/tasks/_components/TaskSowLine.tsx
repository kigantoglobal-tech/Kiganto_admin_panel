"use client";

import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import {
  type Filled,
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/brands/_components/Filled";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import type { SowLineOption } from "../_lib/data";
import { linkTaskToSowLine } from "../actions";

interface Linked {
  id: string;
  sow_item_id: string | null;
}

/** Which line of the brand's SOW this task delivers (P2-T04, docs/02 F6). */
export function TaskSowLine({
  task,
  lines,
}: {
  task: Linked;
  lines: SowLineOption[];
}) {
  const filled = useFilled(task, "sow_item_id");
  return <Fields key={filled.round} filled={filled} lines={lines} />;
}

function Fields({
  filled,
  lines,
}: {
  filled: Filled<Linked>;
  lines: SowLineOption[];
}) {
  const [state, action, pending] = useFilledAction(linkTaskToSowLine, filled);
  const { id, sow_item_id: stored } = filled.start;
  return (
    <form
      action={action}
      aria-label="Link to a SOW line"
      className="flex max-w-xl flex-col gap-3"
    >
      <input type="hidden" name="task_id" value={id} />
      <input type="hidden" name="seen" value={stored ?? ""} />
      <Field
        id="task-sow-line"
        label="SOW line it delivers"
        hint="Once the task is closed it counts as delivered on this line, in the month it was closed."
        error={state.fields?.sow_item_id}
      >
        <FormSelect
          id="task-sow-line"
          name="sow_item_id"
          defaultValue={state.values?.sow_item_id ?? stored ?? ""}
          className={INPUT}
        >
          <option value="">Not linked</option>
          {stored && !lines.some((line) => line.id === stored) ? (
            <option value={stored}>The line it has now</option>
          ) : null}
          {lines.map((line) => (
            <option key={line.id} value={line.id}>
              {line.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <FormMessage state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save SOW line"}
        </Button>
      </div>
    </form>
  );
}
