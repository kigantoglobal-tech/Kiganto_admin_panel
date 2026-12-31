"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";
import { answerOr, asError } from "@/lib/keep-typed";
import { nextOnceId, ONCE, SAVED_BEFORE, SENT, sentText } from "@/lib/once";
import {
  CLASH_REASON,
  CLASH_SEEN,
  type Saved,
  type Values,
} from "../_lib/errors";

export interface FieldSpec {
  name: string;
  label: string;
  type?:
    | "text"
    | "textarea"
    | "date"
    | "datetime-local"
    | "url"
    | "email"
    | "tel"
    /** Rupees as typed; the server stores paise (G-08). */
    | "money"
    | "number"
    | "select"
    /** Check boxes; the value is the chosen codes joined by commas. */
    | "checks";
  required?: boolean;
  options?: { value: string; label: string }[];
  hint?: string;
  /** Takes the full width of the form. */
  wide?: boolean;
  /**
   * Asked only while another field has one of these values. A stored value is
   * always shown. A field that is not shown is sent empty.
   */
  when?: { field: string; in: string[] };
}

export interface RecordFormProps {
  /** The form's accessible name. */
  title: string;
  fields: FieldSpec[];
  initial?: Values;
  /** The record's updated_at when it was read; null for a new record. */
  base?: string | null;
  action: (values: Values, base: string | null) => Promise<Saved>;
  submitLabel: string;
  /** Shows a button that opens the form. Without it the form is always open. */
  openLabel?: string;
  /** Its accessible name when a page has several, starting with the label. */
  openName?: string;
  /** The action adds a record, with the id this form sends (lib/once.ts). */
  adds?: boolean;
  /** Saves a draft every 5 seconds while something changed (docs/09 §6). */
  draft?: (values: Values, base: string | null) => Promise<Saved>;
}

const INPUT = "bg-background w-full rounded-lg border px-3 py-2 text-sm";

/** What a typed field showed when the person began to type, and in which version of the record. */
interface Typed {
  was: string;
  base: string | null;
}

/** Whether two values of a field are the same to a reader: "1,25,000" is "125000". */
function same(field: FieldSpec, a: string, b: string): boolean {
  const plain = (value: string) =>
    field.type === "money" ? value.replace(/[,\s]/g, "") : value.trim();
  return plain(a) === plain(b);
}

/** A value as the form shows it. */
function shown(field: FieldSpec, value: string): string {
  if (value === "") return "empty";
  const name = (code: string) =>
    field.options?.find((option) => option.value === code)?.label ?? code;
  return field.type === "checks"
    ? value.split(",").map(name).join(", ")
    : name(value);
}

type Clash = { lines: string[]; seen: string };

export const DRAFT_EVERY = 5000;

/**
 * Every sales form. The values live in React state, not in the inputs, and
 * the form is sent with onSubmit: React resets a `<form action>` after each
 * save, which put a select back on its first option (P2-T01 review). Here a
 * refused or finished save leaves everything as it was typed.
 *
 * Someone else may change the record while the form is open. A field nobody
 * typed in follows the new record. When a typed field was changed too, the
 * form says so and sends the version that was typed over, so the database
 * refuses the save: neither person's value is lost unseen (AGENT_RULES,
 * "Stale forms"). Fields are compared one by one, because several forms on
 * the page edit the same record.
 */
export function RecordForm({
  title,
  fields,
  initial = {},
  base = null,
  action,
  submitLabel,
  openLabel,
  openName,
  adds = false,
  draft,
}: RecordFormProps) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!openLabel);
  // Only what was typed: a field nobody touched follows the saved record.
  const [edits, setEdits] = useState<Values>({});
  const [typed, setTyped] = useState<Record<string, Typed>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<Extract<Saved, { ok: false }> | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** The updated_at our own last save gave, while the page still holds the older one. */
  const saved = useRef<{ from: string | null; to: string } | null>(null);
  const [own, setOwn] = useState<{ from: string | null; to: string } | null>(
    null,
  );
  const drafting = useRef<Promise<unknown> | null>(null);
  /** What the last press sent, while nothing says that it was saved. */
  const last = useRef<Values>({});
  const [dirty, setDirty] = useState(false);
  /** Who is busy at the time that was sent: asks for a reason until it is saved. */
  const [clash, setClash] = useState<Clash | null>(null);
  const [reason, setReason] = useState("");

  const valueOf = (name: string) => edits[name] ?? initial[name] ?? "";
  const asked = ({ name, when }: FieldSpec) =>
    !when || when.in.includes(valueOf(when.field)) || Boolean(initial[name]);
  const all = () => {
    const values: Values = {};
    for (const field of fields)
      values[field.name] = asked(field) ? valueOf(field.name) : "";
    return values;
  };
  const currentBase = () =>
    saved.current && saved.current.from === base ? saved.current.to : base;

  // The page now shows what this form saved itself: that is not someone else's change.
  if (own !== null && own.to === base) {
    setOwn(null);
    setTyped((before) =>
      Object.fromEntries(
        Object.keys(before).map((name) => [
          name,
          { was: initial[name] ?? "", base },
        ]),
      ),
    );
  }
  const clashes =
    base === null || own?.from === base // the page is still from before our own save
      ? []
      : fields.filter(({ name }, index) => {
          const from = typed[name];
          const now = initial[name] ?? "";
          return (
            from !== undefined &&
            from.base !== base &&
            !same(fields[index], now, from.was) &&
            !same(fields[index], now, edits[name] ?? "")
          );
        });
  /** The version to save over; an old one when a typed field was changed meanwhile. */
  const baseToSend = () =>
    clashes.length > 0 ? typed[clashes[0].name].base : currentBase();
  /** Our own save is what the typed fields stand on from now on. */
  function savedAs(values: Values, to: string) {
    saved.current = { from: base, to };
    setOwn(saved.current);
    setTyped((before) =>
      Object.fromEntries(
        Object.keys(before).map((name) => [
          name,
          { was: values[name] ?? "", base: to },
        ]),
      ),
    );
  }
  function loadNew() {
    const names = clashes.map(({ name }) => name);
    const without = <T,>(all: Record<string, T>) =>
      Object.fromEntries(
        Object.entries(all).filter(([name]) => !names.includes(name)),
      );
    setEdits(without);
    setTyped(without);
    setRefusal(null);
    setMessage("The new values are loaded.");
    // The button goes, so the focus moves to the first field it filled.
    document.getElementById(`${id}-${names[0]}`)?.focus();
  }

  function set(name: string, value: string) {
    setEdits((before) => ({ ...before, [name]: value }));
    if (typed[name] === undefined) {
      const from = { was: initial[name] ?? "", base: currentBase() };
      setTyped((before) => ({ [name]: from, ...before }));
    }
    setDirty(true);
    setMessage(null);
  }

  // One draft, 5 seconds after the first change since the last one.
  const saveDraft = useRef<() => void>(() => undefined);
  useEffect(() => {
    saveDraft.current = () => {
      if (!draft || pending) return;
      setDirty(false);
      if (clashes.length > 0) {
        setDraftNote(
          "Draft not saved, because someone changed the same field.",
        );
        return;
      }
      const values = all();
      const run = draft(values, currentBase())
        .then((result) => {
          if (result.ok) {
            if (result.base) savedAs(values, result.base);
            setDraftNote(`Draft saved at ${formatTime(new Date())}.`);
          } else {
            setDraftNote(`Draft not saved. ${result.error}`);
          }
        })
        .catch(() => {
          setDraftNote("Draft not saved. Your text is still here.");
          setDirty(true);
        });
      drafting.current = run;
    };
  });
  useEffect(() => {
    if (!draft || !dirty || pending) return;
    const timer = setTimeout(() => saveDraft.current(), DRAFT_EVERY);
    return () => clearTimeout(timer);
  }, [draft, dirty, pending]);

  function submit() {
    setErrors({});
    setRefusal(null);
    setMessage(null);
    startTransition(async () => {
      // A draft on its way first, so the two saves do not meet.
      await drafting.current;
      const values = all();
      const from = baseToSend();
      // A new record carries its id, the same one until the server answered.
      const sent = adds
        ? {
            ...values,
            [ONCE]: nextOnceId(last.current, sentText(values), refusal?.error),
          }
        : values;
      last.current = { ...sent, [SENT]: sentText(values) };
      const result = await answerOr(
        action(
          clash
            ? { ...sent, [CLASH_REASON]: reason, [CLASH_SEEN]: clash.seen }
            : sent,
          from,
        ),
        asError,
        adds ? "once" : from === null ? "look" : "harmless",
      );
      if (result.ok) last.current = {};
      if (!result.ok) {
        setErrors(result.fields ?? {});
        setRefusal(result);
        if (result.clashes) setClash(result.clashes);
        else if (result.error === SAVED_BEFORE) setClash(null);
        return;
      }
      setClash(null);
      setReason("");
      if (result.base) savedAs(values, result.base);
      setDirty(false);
      setDraftNote(null);
      setMessage(result.message ?? "Saved.");
      if (openLabel) {
        setEdits({});
        setTyped({});
        setOpen(false);
      }
      router.refresh();
    });
  }

  return (
    // Two columns by the room the form has (it may stand in half a page), not
    // by the width of the window. Open, it takes the whole line of its place.
    <div
      className={
        open
          ? "@container flex w-full min-w-0 flex-col gap-2"
          : "flex flex-col gap-2"
      }
    >
      {openLabel ? (
        <div>
          <Button
            type="button"
            variant="outline"
            aria-label={openName}
            aria-expanded={open}
            onClick={() => {
              setOpen(!open);
              setMessage(null);
            }}
          >
            {openLabel}
          </Button>
        </div>
      ) : null}
      {open ? (
        <form
          aria-label={title}
          noValidate
          className={
            openLabel
              ? "bg-card grid max-w-3xl grid-cols-1 gap-4 rounded-xl border p-4 @lg:grid-cols-2"
              : "grid max-w-3xl grid-cols-1 gap-4 @lg:grid-cols-2"
          }
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending) submit();
          }}
        >
          {fields.filter(asked).map((field) => (
            <Field
              key={field.name}
              id={`${id}-${field.name}`}
              field={field}
              value={valueOf(field.name)}
              error={errors[field.name]}
              onChange={(value) => set(field.name, value)}
            />
          ))}
          {clashes.length > 0 ? (
            <div
              role="status"
              className="flex flex-col items-start gap-2 text-sm @lg:col-span-2"
            >
              <p>
                Someone changed this after you began to type, so it cannot be
                saved over. Now saved:{" "}
                {clashes
                  .map(
                    (field) =>
                      `${field.label}: ${shown(field, initial[field.name] ?? "")}`,
                  )
                  .join("; ")}
                . Loading the new values replaces what you typed in{" "}
                {clashes.length === 1 ? "this field" : "these fields"} only.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={loadNew}
              >
                Load the new values
              </Button>
            </div>
          ) : null}
          {clash ? (
            <div
              role="group"
              aria-labelledby={`${id}-clash`}
              className="border-status-attention/40 flex flex-col gap-3 rounded-lg border p-3 text-sm @lg:col-span-2"
            >
              <p id={`${id}-clash`} className="font-semibold">
                Someone is busy at this time
              </p>
              <ul className="list-disc pl-5">
                {clash.lines.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <Field
                id={`${id}-${CLASH_REASON}`}
                field={{
                  name: CLASH_REASON,
                  label: "Reason to save it anyway",
                  hint: "Not needed if you choose another time or person.",
                }}
                value={reason}
                error={errors[CLASH_REASON]}
                onChange={setReason}
              />
            </div>
          ) : null}
          <div className="flex flex-wrap items-center gap-2 @lg:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving" : submitLabel}
            </Button>
            {openLabel ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  setDirty(false); // no draft of a form that was put away
                }}
              >
                Not now
              </Button>
            ) : null}
            {draftNote ? (
              <span role="status" className="text-muted-foreground text-xs">
                {draftNote}
              </span>
            ) : null}
          </div>
        </form>
      ) : null}
      <Outcome refusal={refusal} message={message} />
    </div>
  );
}

/** What came of a save: the plain reason and where to fix it, or what was done. */
export function Outcome({
  refusal,
  message,
  onStage,
  at = "",
}: {
  refusal: Extract<Saved, { ok: false }> | null;
  message: string | null;
  onStage?: (stage: string) => void;
  /** The deal's page, when this stands on another one: the sections are there. */
  at?: string;
}) {
  const next = refusal?.next;
  return (
    <div aria-live="polite">
      {refusal ? (
        <p role="alert" className="text-status-critical text-sm">
          {refusal.error}{" "}
          {next?.href ? (
            <a href={`${at}${next.href}`} className="font-medium underline">
              {next.label}
            </a>
          ) : next?.stage && onStage ? (
            <button
              type="button"
              className="font-medium underline"
              onClick={() => onStage(next.stage ?? "")}
            >
              {next.label}
            </button>
          ) : null}
        </p>
      ) : null}
      {message ? <p className="text-status-ok text-sm">{message}</p> : null}
    </div>
  );
}

function Field({
  id,
  field,
  value,
  error,
  onChange,
}: {
  id: string;
  field: FieldSpec;
  value: string;
  error?: string;
  onChange: (value: string) => void;
}) {
  const { type = "text", options = [], required } = field;
  const label = `${field.label}${required ? " (required)" : ""}`;
  const wide = field.wide || type === "textarea" || type === "checks";
  const describedBy =
    [error ? `${id}-error` : "", field.hint ? `${id}-hint` : ""]
      .filter(Boolean)
      .join(" ") || undefined;
  const notes = (
    <>
      {field.hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {field.hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-status-critical text-sm">
          {error}
        </p>
      ) : null}
    </>
  );
  const box = `flex flex-col gap-1 ${wide ? "@lg:col-span-2" : ""}`;

  if (type === "checks") {
    const chosen = value.split(",").filter(Boolean);
    return (
      <fieldset className={box} aria-describedby={describedBy}>
        <legend className="mb-1 text-sm font-medium">{label}</legend>
        <div className="grid grid-cols-1 gap-1 @lg:grid-cols-2">
          {options.map((option) => (
            <label
              key={option.value}
              className="flex items-center gap-2 text-sm"
            >
              <input
                type="checkbox"
                checked={chosen.includes(option.value)}
                onChange={(event) =>
                  onChange(
                    options
                      .map((item) => item.value)
                      .filter((code) =>
                        code === option.value
                          ? event.target.checked
                          : chosen.includes(code),
                      )
                      .join(","),
                  )
                }
              />
              {option.label}
            </label>
          ))}
        </div>
        {notes}
      </fieldset>
    );
  }

  const shared = {
    id,
    value,
    required,
    className: INPUT,
    "aria-invalid": error ? true : undefined,
    "aria-describedby": describedBy,
    onChange: (
      event: React.ChangeEvent<
        HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
      >,
    ) => onChange(event.target.value),
  };
  return (
    <div className={box}>
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {type === "textarea" ? (
        <textarea {...shared} rows={2} maxLength={4000} />
      ) : type === "select" ? (
        <select {...shared}>
          {options.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      ) : (
        <input
          {...shared}
          type={type === "money" || type === "number" ? "text" : type}
          inputMode={
            type === "money" || type === "number" ? "decimal" : undefined
          }
          placeholder={
            type === "url"
              ? "https://"
              : type === "money"
                ? "1,25,000"
                : undefined
          }
        />
      )}
      {notes}
    </div>
  );
}
