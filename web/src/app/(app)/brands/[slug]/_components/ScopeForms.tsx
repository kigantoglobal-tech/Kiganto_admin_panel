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
import { endLoadedScope } from "./ScopeActions";

export interface ScopeNow {
  id: string;
  end_on: string | null;
  /** sows.updated_at, compared on saving. */
  version: string;
}

/** The last day of a scope that was loaded from a file, or taking it back. */
export function ScopeForm({
  current,
  name,
  canTakeBack,
}: {
  current: ScopeNow;
  /** For the form's name: "contract KG-1". */
  name: string;
  /** Only for 30 days after the load. */
  canTakeBack: boolean;
}) {
  const filled = useFilled(current, "version");
  return (
    <ScopeFields
      key={filled.round}
      filled={filled}
      name={name}
      canTakeBack={canTakeBack}
    />
  );
}

function ScopeFields({
  filled,
  name,
  canTakeBack,
}: {
  filled: Filled<ScopeNow>;
  name: string;
  canTakeBack: boolean;
}) {
  const [state, action, pending] = useFilledAction(endLoadedScope, filled);
  const row = filled.start;
  const v = state.values;
  const id = `scope-${row.id}`;
  return (
    <form
      action={action}
      aria-label={`End what ${name} covers`}
      className="flex max-w-xl flex-col gap-4"
      noValidate
    >
      <input type="hidden" name="id" value={row.id} />
      <input type="hidden" name="seen" value={row.version} />
      {row.end_on ? <input type="hidden" name="has_end" value="yes" /> : null}
      <Field
        id={`${id}-end`}
        label="Last day"
        hint={`Nothing is planned after it. ${row.end_on ? "Empty takes the last day off again. " : ""}A new scope is written on a deal.`}
        error={state.fields?.end_on}
      >
        <input
          id={`${id}-end`}
          name="end_on"
          type="date"
          defaultValue={v?.end_on ?? row.end_on ?? ""}
          className={INPUT}
        />
      </Field>
      {canTakeBack ? (
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="back"
            className="mt-0.5 size-4 shrink-0"
            defaultChecked={v?.back === "on"}
          />
          <span>
            It was loaded wrongly: take it back
            <span className="text-muted-foreground block text-xs">
              Only while nothing was delivered on it. Its lines and their plan
              for this month go, and work that names one of them has to name a
              line of the new scope afterwards. Load the right one under
              Imports. Leave the last day empty.
            </span>
          </span>
        </label>
      ) : null}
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
