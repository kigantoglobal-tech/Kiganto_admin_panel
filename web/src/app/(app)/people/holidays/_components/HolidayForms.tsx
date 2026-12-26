"use client";

import {
  type ReactNode,
  startTransition,
  useActionState,
  useRef,
  useState,
} from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { formatDate } from "@/lib/format";
import type { PeopleFormState } from "../../actions";
import {
  FilledNotice,
  useFilled,
  useFilledAction,
} from "../../_components/Filled";
import { addHoliday, changeHoliday, removeHoliday } from "../actions";
import type { Holiday } from "../_lib/model";

function Message({ state }: { state: PeopleFormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  return state.saved ? (
    <p role="status" className="text-status-ok text-sm">
      {state.message}
    </p>
  ) : null;
}

export function AddHolidayForm({ from }: { from: string }) {
  const [state, action, pending] = useActionState(addHoliday, {});
  return (
    <form
      action={action}
      aria-label="Add a holiday"
      className="flex max-w-xl flex-col gap-4"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="holiday-day" label="Day" error={state.fields?.day}>
          <input
            id="holiday-day"
            name="day"
            type="date"
            required
            min={from}
            defaultValue={state.values?.day ?? ""}
            className={INPUT}
          />
        </Field>
        <Field id="holiday-name" label="Name" error={state.fields?.name}>
          <input
            id="holiday-name"
            name="name"
            required
            maxLength={100}
            autoComplete="off"
            defaultValue={state.values?.name ?? ""}
            className={INPUT}
          />
        </Field>
      </div>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding" : "Add holiday"}
        </Button>
      </div>
    </form>
  );
}

/**
 * The holidays of a year. A holiday that has passed is only shown. What was
 * removed goes with its form, so the list says it, and takes the focus.
 */
export function HolidayList({
  rows,
  today,
  canChange,
}: {
  rows: Holiday[];
  /** Today in India, YYYY-MM-DD. */
  today: string;
  canChange: boolean;
}) {
  const [said, setSaid] = useState("");
  const line = useRef<HTMLParagraphElement>(null);
  const removed = (row: Holiday) => {
    setSaid(`Removed ${row.name}. It counts as a working day again.`);
    line.current?.focus();
  };
  return (
    <>
      <p
        ref={line}
        role="status"
        tabIndex={-1}
        className={said ? "text-status-ok text-sm outline-none" : "sr-only"}
      >
        {said}
      </p>
      <ul className="divide-y" aria-label="Holidays" hidden={rows.length === 0}>
        {rows.map((row) => (
          <li
            key={row.id}
            data-holiday={row.day}
            className="flex flex-col gap-2 py-2.5 text-sm"
          >
            <div className="flex flex-wrap items-baseline gap-x-4 gap-y-0.5">
              <time dateTime={row.day} className="w-36 shrink-0 tabular-nums">
                {formatDate(row.day)}
              </time>
              <span className="min-w-0 font-medium break-words">
                {row.name}
              </span>
              {row.day < today ? (
                <span className="text-muted-foreground">Passed</span>
              ) : row.day === today ? (
                <span className="text-muted-foreground">Today</span>
              ) : null}
            </div>
            {canChange && row.day >= today ? (
              <Change row={row}>
                <ChangeForm row={row} today={today} onRemoved={removed} />
              </Change>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}

function Change({ row, children }: { row: Holiday; children: ReactNode }) {
  return (
    <details>
      <summary
        className="text-link w-fit cursor-pointer underline underline-offset-4"
        aria-label={`Change or remove ${row.name}, ${formatDate(row.day)}`}
      >
        Change or remove
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  );
}

function ChangeForm({
  row,
  today,
  onRemoved,
}: {
  row: Holiday;
  today: string;
  onRemoved: (row: Holiday) => void;
}) {
  const filled = useFilled(row);
  const { start } = filled;
  const [state, change, changing] = useFilledAction(changeHoliday, filled);
  const [gone, remove, removing] = useFilledAction(async (previous, data) => {
    const next = await removeHoliday(previous, data);
    if (next.saved) startTransition(() => onRemoved(start));
    return next;
  }, filled);
  const v = state.values ?? {};
  const busy = changing || removing || filled.loading;
  const hidden = (
    <>
      <input type="hidden" name="id" value={start.id} />
      <input type="hidden" name="seen" value={start.updated_at} />
    </>
  );
  return (
    <div className="flex max-w-xl flex-col gap-3">
      <form
        action={change}
        aria-label={`Change ${start.name}`}
        className="flex flex-col gap-3"
      >
        {hidden}
        <div key={filled.round} className="grid gap-4 sm:grid-cols-2">
          <Field id={`day-${row.id}`} label="Day" error={state.fields?.day}>
            <input
              id={`day-${row.id}`}
              name="day"
              type="date"
              required
              min={today}
              defaultValue={v.day ?? start.day}
              className={INPUT}
            />
          </Field>
          <Field id={`name-${row.id}`} label="Name" error={state.fields?.name}>
            <input
              id={`name-${row.id}`}
              name="name"
              required
              maxLength={100}
              autoComplete="off"
              defaultValue={v.name ?? start.name}
              className={INPUT}
            />
          </Field>
        </div>
        <Message state={state} />
        <div>
          <Button type="submit" size="sm" disabled={busy}>
            {changing ? "Saving" : "Save"}
          </Button>
        </div>
      </form>
      <FilledNotice filled={filled} state={gone.stale ? gone : state} />
      <form
        action={remove}
        aria-label={`Remove ${start.name}`}
        className="flex flex-wrap items-center gap-3"
      >
        {hidden}
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={busy}
          aria-label={`Remove from the list: ${start.name}`}
        >
          Remove from the list
        </Button>
        <Message state={gone} />
      </form>
    </div>
  );
}
