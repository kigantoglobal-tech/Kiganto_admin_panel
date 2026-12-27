"use client";

import { Plus, Trash2 } from "lucide-react";
import { useId } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  choiceLabel,
  type Draft,
  limitText,
  partLabel,
  type Rule,
  toDraft,
  WEEKDAYS,
} from "../_lib/settings";

/** An entry to start with in a list: empty fields, the first choice. */
function empty(rule: Rule): Draft {
  if (rule.type === "group")
    return Object.fromEntries(
      rule.fields.map((field) => [field.name, empty(field.rule)]),
    );
  return rule.type === "choice" || rule.type === "yes_no"
    ? toDraft(rule, undefined)
    : "";
}

/** The field for a value, by its rule. Groups and lists nest. */
export function ValueField({
  rule,
  draft,
  label,
  onChange,
}: {
  rule: Rule;
  draft: Draft;
  /** What the control is called; for a group the name of the set. */
  label: string;
  onChange: (draft: Draft) => void;
}) {
  const id = useId();
  const limit = limitText(rule);
  const described = limit ? { "aria-describedby": `${id}-limit` } : {};

  if (rule.type === "group") {
    const parts = draft as Record<string, Draft>;
    return (
      <div
        role="group"
        aria-label={label}
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3"
      >
        {rule.fields.map((field) => (
          <ValueField
            key={field.name}
            rule={field.rule}
            draft={parts[field.name]}
            label={partLabel(field.name)}
            onChange={(next) => onChange({ ...parts, [field.name]: next })}
          />
        ))}
      </div>
    );
  }

  if (rule.type === "list") {
    const entries = draft as Draft[];
    return (
      <div className="flex flex-col gap-3">
        <ul className="flex flex-col gap-3" aria-label={label}>
          {entries.map((entry, index) => (
            <li
              // Entries have no id of their own; the fields are controlled, so the position is enough.
              key={index}
              className="flex flex-col gap-3 rounded-lg border p-3"
            >
              <ValueField
                rule={rule.item}
                draft={entry}
                label={`Entry ${index + 1}`}
                onChange={(next) =>
                  onChange(entries.map((old, i) => (i === index ? next : old)))
                }
              />
              <div>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={`Remove entry ${index + 1}`}
                  onClick={() =>
                    onChange(entries.filter((_, i) => i !== index))
                  }
                >
                  <Trash2 aria-hidden="true" />
                  Remove
                </Button>
              </div>
            </li>
          ))}
        </ul>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={entries.length >= rule.max}
            onClick={() => onChange([...entries, empty(rule.item)])}
          >
            <Plus aria-hidden="true" />
            Add an entry
          </Button>
          <span className="text-muted-foreground text-xs">{limit}</span>
        </div>
      </div>
    );
  }

  if (rule.type === "yes_no")
    return (
      <label className="flex min-w-0 items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={draft === true}
          onChange={(event) => onChange(event.target.checked)}
          className="size-4 shrink-0"
        />
        <span className="min-w-0 break-words">{label}</span>
      </label>
    );

  const common = {
    id,
    className: cn(INPUT, "w-full min-w-0"),
    ...described,
  };
  const text = {
    ...common,
    value: String(draft),
    autoComplete: "off",
    onChange: (event: { target: { value: string } }) =>
      onChange(event.target.value),
  };

  let control;
  if (rule.type === "choice" || rule.type === "weekday") {
    const options =
      rule.type === "weekday"
        ? WEEKDAYS.map((day, index) => ({ value: index + 1, label: day }))
        : [
            ...rule.options,
            // A stored value that is no longer offered stays visible until it is changed.
            ...(rule.options.includes(draft as string | number)
              ? []
              : [draft as string | number]),
          ].map((option) => ({ value: option, label: choiceLabel(option) }));
    control = (
      <select
        {...common}
        value={String(draft)}
        onChange={(event) =>
          onChange(
            options.find(
              (option) => String(option.value) === event.target.value,
            )?.value ?? draft,
          )
        }
      >
        {options.map((option) => (
          <option key={String(option.value)} value={String(option.value)}>
            {option.label}
          </option>
        ))}
      </select>
    );
  } else if (rule.type === "time") {
    control = <input type="time" {...text} />;
  } else if (rule.type === "date") {
    control = <input type="date" {...text} />;
  } else if (rule.type === "json") {
    control = (
      <textarea
        {...text}
        rows={5}
        spellCheck={false}
        className={cn(INPUT, "w-full min-w-0 font-mono")}
      />
    );
  } else {
    control = (
      <input
        type="text"
        inputMode={
          rule.type === "number" || rule.type === "money"
            ? "decimal"
            : undefined
        }
        {...text}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-1 text-sm">
      <label htmlFor={id} className="font-medium break-words">
        {label}
      </label>
      {control}
      {limit ? (
        <span id={`${id}-limit`} className="text-muted-foreground text-xs">
          {limit}
        </span>
      ) : null}
    </div>
  );
}
