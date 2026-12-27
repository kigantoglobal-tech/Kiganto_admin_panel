"use client";

import {
  type ReactNode,
  useActionState,
  useEffect,
  useRef,
  useState,
} from "react";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { type Again, keepTyped } from "@/lib/keep-typed";
import { type FormState, type Start, WAS } from "../_lib/form-state";

/**
 * The forms of the agency pages (P3-T07; shared since P3-T06). React resets a form after its action; every field
 * falls back to what the action sent back, then to what the form was opened
 * with, so a refused save keeps what the person chose (FormSelect says how).
 *
 * A form over a stored row keeps the values it was opened with next to its
 * fields and sends them along (save.ts compares them with the row). They come
 * from the page once: a refresh of the page gives new values, but a field
 * keeps what it shows, so new "opened with" values under old fields would let
 * an old form overwrite a newer row. The two change only together:
 * - untouched, the form follows the page;
 * - with something typed, it waits, says so, and offers to load the new values;
 * - after the person's own save it goes on from what was stored.
 *
 * The wording is that of brands/_components/Filled.tsx (P2-T10), which is to
 * become the shared one; it compares the whole row, this one field by field,
 * because several forms here edit one row.
 */

type Action = (previous: FormState, formData: FormData) => Promise<FormState>;

/** What an action answered, and which fill of the fields it was for. */
interface Answered extends FormState {
  round: number;
  saves: number;
  /** The row the page showed when the save came back. */
  page?: string;
}

/** One form: its fields get their value, error and unique id from here. */
export function useFields(
  action: Action,
  prefix: string,
  current?: Start,
  /** What a second press does; a form that adds a row with values filled in says "look". */
  again: Again = current ? "harmless" : "look",
) {
  const [opened, setOpened] = useState({
    start: current ?? {},
    page: JSON.stringify(current),
    round: 0,
    byHand: false,
  });
  const page = useRef(current);
  useEffect(() => {
    page.current = current;
  });
  const [answered, run, pending] = useActionState<Answered, FormData>(
    async (previous, data) => {
      const next = await keepTyped(action, again)(previous, data);
      const before = previous.round === opened.round ? previous : undefined;
      return {
        ...next,
        round: opened.round,
        saves: previous.saves + (next.saved ? 1 : 0),
        // After a refusal the fields still go on from the last save.
        stored: next.stored ?? before?.stored,
        page: next.saved ? JSON.stringify(page.current) : before?.page,
      };
    },
    { round: 0, saves: 0 },
  );
  // An answer about an earlier fill of the fields is out of date.
  const state: Omit<Answered, "round" | "saves"> =
    answered.round === opened.round ? answered : {};
  const start = state.stored ?? opened.start;
  // The fields are made anew when they are filled again.
  const fill = `${opened.round}:${answered.saves}`;
  const [typedIn, setTypedIn] = useState<string | null>(null);

  const differs = (row: Start | undefined): row is Start =>
    row !== undefined &&
    Object.keys(row).some((name) => row[name] !== (start[name] ?? ""));
  // Just after a save the page may still show the row from before it: that is not newer.
  const moved = JSON.stringify(current) !== (state.page ?? opened.page);
  const newer =
    moved && differs(current)
      ? current
      : differs(state.latest)
        ? state.latest
        : null;
  const load = (byHand: boolean) => {
    if (!newer) return;
    setOpened({
      start: newer,
      page: JSON.stringify(current),
      round: opened.round + 1,
      byHand,
    });
  };
  if (newer && !pending && typedIn !== fill && !state.values) load(false);

  const value = (name: string) => state.values?.[name] ?? start[name] ?? "";
  /** Sent next to the field: what it was opened with. */
  const was = (name: string) =>
    current && name in start ? (
      <input type="hidden" name={`${WAS}${name}`} value={start[name]} />
    ) : null;
  const wrap = (
    name: string,
    label: string,
    hint: string | undefined,
    control: ReactNode,
  ) => (
    <>
      <Field
        id={`${prefix}-${name}`}
        label={label}
        error={state.fields?.[name]}
        hint={hint}
      >
        {control}
      </Field>
      {was(name)}
    </>
  );
  const input = (
    name: string,
    label: string,
    options: {
      type?: string;
      hint?: string;
      numeric?: boolean;
      required?: boolean;
    } = {},
  ) =>
    wrap(
      name,
      label,
      options.hint,
      <input
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        type={options.type ?? "text"}
        inputMode={options.numeric ? "decimal" : undefined}
        required={options.required}
        autoComplete="off"
        defaultValue={value(name)}
      />,
    );
  const area = (name: string, label: string, hint?: string, rows = 2) =>
    wrap(
      name,
      label,
      hint,
      <textarea
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        rows={rows}
        defaultValue={value(name)}
      />,
    );
  const select = (
    name: string,
    label: string,
    options: readonly Option[],
    empty?: string,
    hint?: string,
  ) =>
    wrap(
      name,
      label,
      hint,
      <FormSelect
        id={`${prefix}-${name}`}
        name={name}
        className={INPUT}
        defaultValue={value(name)}
      >
        {empty !== undefined ? <option value="">{empty}</option> : null}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </FormSelect>,
    );
  const tick = (name: string, label: string) => (
    <>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          name={name}
          defaultChecked={(state.values ?? start)[name] === "on"}
          className="size-4"
        />
        {label}
      </label>
      {was(name)}
    </>
  );
  return {
    state,
    run,
    pending,
    input,
    area,
    select,
    tick,
    fill,
    touch: () => setTypedIn(fill),
    /** The page has a newer row than the fields, and something is typed here. */
    outdated: newer !== null && !pending,
    /** The person asked for the new values and nothing happened since. */
    loaded: opened.byHand && !state.saved && !state.error && !state.note,
    load: () => load(true),
  };
}
export type Fields = ReturnType<typeof useFields>;

/** The button that was pressed is gone, so focus comes here. */
function Loaded() {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => line.current?.focus(), []);
  return (
    <p ref={line} tabIndex={-1} role="status" className="text-sm outline-none">
      The new values are loaded.
    </p>
  );
}

/** Says that the fields are out of date, and loads the new values when asked. */
function OutdatedNotice({ form }: { form: Fields }) {
  if (form.outdated)
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p>
          {form.state.stale
            ? ""
            : "This was changed after you opened the form. You can still save what nobody else changed. "}
          Loading the new values replaces what you typed.
        </p>
        <Button type="button" variant="outline" size="sm" onClick={form.load}>
          Load the new values
        </Button>
      </div>
    );
  return form.loaded ? <Loaded /> : null;
}

export function Shell({
  label,
  form,
  button,
  hidden = {},
  children,
}: {
  label: string;
  form: Fields;
  button: string;
  hidden?: Record<string, string>;
  children: ReactNode;
}) {
  return (
    <form
      action={form.run}
      aria-label={label}
      className="flex max-w-xl flex-col gap-4"
      noValidate
      onChange={form.touch}
    >
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      <div key={form.fill} className="contents">
        {children}
      </div>
      <FormMessage state={form.state} />
      {form.state.note ? (
        <p role="status" className="text-muted-foreground text-sm">
          {form.state.note}
        </p>
      ) : null}
      <OutdatedNotice form={form} />
      <div>
        <Button type="submit" disabled={form.pending}>
          {form.pending ? "Saving" : button}
        </Button>
      </div>
    </form>
  );
}
