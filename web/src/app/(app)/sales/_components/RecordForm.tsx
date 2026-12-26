"use client";

import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { formatTime } from "@/lib/format";
import type { Saved, Values } from "../_lib/errors";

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
  /** Saves a draft every 5 seconds while something changed (docs/09 §6). */
  draft?: (values: Values, base: string | null) => Promise<Saved>;
}

const INPUT = "bg-background w-full rounded-lg border px-3 py-2 text-sm";
export const DRAFT_EVERY = 5000;

/**
 * Every sales form. The values live in React state, not in the inputs, and
 * the form is sent with onSubmit: React resets a `<form action>` after each
 * save, which put a select back on its first option (P2-T01 review). Here a
 * refused or finished save leaves everything as it was typed.
 */
export function RecordForm({
  title,
  fields,
  initial = {},
  base = null,
  action,
  submitLabel,
  openLabel,
  draft,
}: RecordFormProps) {
  const router = useRouter();
  const id = useId();
  const [open, setOpen] = useState(!openLabel);
  // Only what was typed: a field nobody touched follows the saved record.
  const [edits, setEdits] = useState<Values>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [refusal, setRefusal] = useState<Extract<Saved, { ok: false }> | null>(
    null,
  );
  const [message, setMessage] = useState<string | null>(null);
  const [draftNote, setDraftNote] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  /** The updated_at our own last save gave, while the page still holds the older one. */
  const saved = useRef<{ from: string | null; to: string } | null>(null);
  const drafting = useRef<Promise<unknown> | null>(null);
  const [dirty, setDirty] = useState(false);

  const valueOf = (name: string) => edits[name] ?? initial[name] ?? "";
  const all = () => {
    const values: Values = {};
    for (const field of fields) values[field.name] = valueOf(field.name);
    return values;
  };
  const currentBase = () =>
    saved.current && saved.current.from === base ? saved.current.to : base;

  function set(name: string, value: string) {
    setEdits((before) => ({ ...before, [name]: value }));
    setDirty(true);
    setMessage(null);
  }

  // One draft, 5 seconds after the first change since the last one.
  const saveDraft = useRef<() => void>(() => undefined);
  useEffect(() => {
    saveDraft.current = () => {
      if (!draft || pending) return;
      setDirty(false);
      const run = draft(all(), currentBase())
        .then((result) => {
          if (result.ok) {
            if (result.base) saved.current = { from: base, to: result.base };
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
      let result: Saved;
      try {
        result = await action(all(), currentBase());
      } catch (error) {
        // redirect() after a save travels as an error Next.js handles.
        if (
          typeof (error as { digest?: unknown } | null)?.digest === "string" &&
          (error as { digest: string }).digest.startsWith("NEXT_REDIRECT")
        ) {
          throw error;
        }
        result = {
          ok: false,
          error: "This could not be saved. What you typed is still here.",
        };
      }
      if (!result.ok) {
        setErrors(result.fields ?? {});
        setRefusal(result);
        return;
      }
      if (result.base) saved.current = { from: base, to: result.base };
      setDirty(false);
      setDraftNote(null);
      setMessage(result.message ?? "Saved.");
      if (openLabel) {
        setEdits({});
        setOpen(false);
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      {openLabel ? (
        <div>
          <Button
            type="button"
            variant="outline"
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
              ? "bg-card grid max-w-3xl gap-4 rounded-xl border p-4 sm:grid-cols-2"
              : "grid max-w-3xl gap-4 sm:grid-cols-2"
          }
          onSubmit={(event) => {
            event.preventDefault();
            if (!pending) submit();
          }}
        >
          {fields.map((field) => (
            <Field
              key={field.name}
              id={`${id}-${field.name}`}
              field={field}
              value={valueOf(field.name)}
              error={errors[field.name]}
              onChange={(value) => set(field.name, value)}
            />
          ))}
          <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
            <Button type="submit" disabled={pending}>
              {pending ? "Saving" : submitLabel}
            </Button>
            {openLabel ? (
              <Button
                type="button"
                variant="ghost"
                onClick={() => setOpen(false)}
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
}: {
  refusal: Extract<Saved, { ok: false }> | null;
  message: string | null;
  onStage?: (stage: string) => void;
}) {
  const next = refusal?.next;
  return (
    <div aria-live="polite">
      {refusal ? (
        <p role="alert" className="text-status-critical text-sm">
          {refusal.error}{" "}
          {next?.href ? (
            <a href={next.href} className="font-medium underline">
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
  const box = `flex flex-col gap-1 ${wide ? "sm:col-span-2" : ""}`;

  if (type === "checks") {
    const chosen = value.split(",").filter(Boolean);
    return (
      <fieldset className={box} aria-describedby={describedBy}>
        <legend className="mb-1 text-sm font-medium">{label}</legend>
        <div className="grid gap-1 sm:grid-cols-2">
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
