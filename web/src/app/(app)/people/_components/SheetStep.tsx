"use client";

import { Lock, Plus, Trash2 } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { loadSheetStep, saveSheetStep } from "./SheetStep.actions";
import {
  COLUMN_TYPE_LABEL,
  COLUMN_TYPES,
  type ColumnType,
  choiceProblem,
  colLetter,
  headerPreview,
  isSheetLink,
  MAX_CUSTOM,
  type SheetChoice,
  splitOptions,
  type TemplateColumn,
} from "./SheetStep.schema";

/**
 * Step 5 of the joiner panel (P1-T22, docs/09 §8, docs/02 F28): who makes the
 * Google Sheet, a new sheet or a link to an existing one, the optional
 * template columns on or off, HR's own columns, and the header row it will
 * get. The database checks the choice again when it is saved and makes the
 * sheet at Create (HR, now) or at the joiner's click (the joiner).
 */

export type SheetSetupBy = "hr" | "joiner" | "none";

const inputClass =
  "bg-background focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-2.5 text-sm outline-none focus-visible:ring-3";

type Loaded = {
  template: { id: string; name: string } | null;
  columns: TemplateColumn[];
};

export function SheetStep({
  setupId,
  role,
  departmentId,
  setupBy,
  onSetupBy,
}: {
  setupId: string | null;
  role: string;
  departmentId: string;
  setupBy: SheetSetupBy;
  onSetupBy: (value: SheetSetupBy) => void;
}) {
  const formId = useId();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mode, setMode] = useState<"new" | "link">("new");
  const [link, setLink] = useState("");
  const [choice, setChoice] = useState<SheetChoice>({ off: [], custom: [] });
  const [status, setStatus] = useState<
    | { kind: "idle" }
    | { kind: "saving" }
    | { kind: "saved" }
    | { kind: "error"; message: string }
  >({ kind: "idle" });

  useEffect(() => {
    let live = true;
    if (role === "") return;
    loadSheetStep({
      setupId,
      role,
      departmentId: departmentId === "" ? null : departmentId,
    }).then((r) => {
      if (!live) return;
      if (!r.ok) {
        setLoadError(r.message);
        return;
      }
      setLoadError(null);
      setLoaded({ template: r.template, columns: r.columns });
      setLink(r.link);
      setMode(r.link ? "link" : "new");
      setChoice(r.choice);
    });
    return () => {
      live = false;
    };
  }, [setupId, role, departmentId]);

  const changed = (next: SheetChoice) => {
    setChoice(next);
    setStatus({ kind: "idle" });
  };
  const problem =
    loaded && setupBy !== "none" ? choiceProblem(loaded.columns, choice) : null;
  const linkProblem =
    mode === "link" && !isSheetLink(link)
      ? "Paste a Google Sheets link (https://docs.google.com/spreadsheets/d/...)"
      : null;

  async function save() {
    if (!setupId || problem || linkProblem) return;
    setStatus({ kind: "saving" });
    const r = await saveSheetStep({
      setupId,
      link: mode === "link" ? link.trim() : "",
      choice,
    });
    setStatus(r.ok ? { kind: "saved" } : { kind: "error", message: r.message });
  }

  const who: [SheetSetupBy, string][] = [
    ["hr", "HR makes it: the sheet is made when the person is created"],
    ["joiner", "The joiner, at first sign-in"],
    ["none", "No sheet: they use the panel forms"],
  ];

  return (
    <div className="flex flex-col gap-4" data-sheet-step="">
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">
          Who makes their Google Sheet
        </legend>
        {who.map(([value, text]) => (
          <label key={value} className="flex items-center gap-2 text-sm">
            <input
              type="radio"
              name="sheet_setup_by"
              checked={setupBy === value}
              onChange={() => onSetupBy(value)}
            />
            {text}
          </label>
        ))}
      </fieldset>

      {setupBy === "none" ? (
        <p className="text-muted-foreground text-sm">
          No sheet. Their daily update is written in the panel. HR can still
          make a sheet later from their progress.
        </p>
      ) : role === "" ? (
        <p className="text-muted-foreground text-sm">
          Pick the role and department in step 2 to see the sheet&apos;s
          columns.
        </p>
      ) : loadError ? (
        <p role="alert" className="text-destructive text-sm">
          {loadError}
        </p>
      ) : !loaded ? (
        <p className="text-muted-foreground text-sm" aria-live="polite">
          Loading the sheet template.
        </p>
      ) : !loaded.template ? (
        <p className="text-sm" data-no-template="">
          There is no sheet template for this role and department, so no sheet
          will be made. They use the panel forms; the Portal Admin can add a
          template in Settings.
        </p>
      ) : (
        <>
          <p className="text-muted-foreground text-xs">
            Template: {loaded.template.name}
          </p>
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-medium">Sheet</legend>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="sheet_mode"
                checked={mode === "new"}
                onChange={() => {
                  setMode("new");
                  setStatus({ kind: "idle" });
                }}
              />
              A new sheet in the shared drive &quot;People sheets&quot;
            </label>
            <label className="flex items-center gap-2 text-sm">
              <input
                type="radio"
                name="sheet_mode"
                checked={mode === "link"}
                onChange={() => {
                  setMode("link");
                  setStatus({ kind: "idle" });
                }}
              />
              Link a sheet they already have
            </label>
            {mode === "link" ? (
              <div className="flex flex-col gap-1 text-sm">
                <label htmlFor={`${formId}-link`}>
                  Link to the Google Sheet
                </label>
                <input
                  id={`${formId}-link`}
                  className={inputClass}
                  type="url"
                  inputMode="url"
                  value={link}
                  aria-invalid={linkProblem ? true : undefined}
                  aria-describedby={`${formId}-link-hint`}
                  onChange={(e) => {
                    setLink(e.target.value);
                    setStatus({ kind: "idle" });
                  }}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                />
                {linkProblem && link !== "" ? (
                  <span
                    id={`${formId}-link-hint`}
                    className="text-destructive text-xs"
                  >
                    {linkProblem}
                  </span>
                ) : (
                  <span
                    id={`${formId}-link-hint`}
                    className="text-muted-foreground text-xs"
                  >
                    Their own columns stay where they are; the missing ones are
                    added at the right end.
                  </span>
                )}
              </div>
            ) : null}
          </fieldset>

          <fieldset className="flex flex-col gap-1">
            <legend className="text-sm font-medium">Columns</legend>
            {loaded.columns.map((c) => (
              <label
                key={c.col_key}
                className="flex items-center gap-2 text-sm"
                data-column={c.col_key}
              >
                <input
                  type="checkbox"
                  checked={c.required || !choice.off.includes(c.col_key)}
                  disabled={c.required}
                  onChange={(e) =>
                    changed({
                      ...choice,
                      off: e.target.checked
                        ? choice.off.filter((k) => k !== c.col_key)
                        : [...choice.off, c.col_key],
                    })
                  }
                />
                {c.label}
                <span className="text-muted-foreground text-xs">
                  {COLUMN_TYPE_LABEL[c.col_type]}
                  {c.required ? ", required" : ", optional"}
                </span>
              </label>
            ))}
          </fieldset>

          <CustomColumns
            columns={choice.custom}
            onChange={(custom) => changed({ ...choice, custom })}
          />

          <HeaderPreview columns={headerPreview(loaded.columns, choice)} />

          <p className="text-muted-foreground flex items-start gap-1.5 text-xs">
            <Lock aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
            The header row is locked. Shared with: the person (can edit), their
            manager and HR (can view). A hidden last column keeps each
            row&apos;s id. Read every 15 minutes; nothing in the sheet is ever
            deleted.
          </p>

          {problem ? (
            <p role="alert" className="text-destructive text-sm">
              {problem}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={
                !setupId ||
                problem !== null ||
                linkProblem !== null ||
                status.kind === "saving"
              }
              onClick={save}
            >
              Save the sheet columns
            </Button>
            <span className="text-muted-foreground text-xs" aria-live="polite">
              {!setupId
                ? "Add the work email and full name first: the draft is saved, then the columns can be saved."
                : status.kind === "saving"
                  ? "Saving"
                  : status.kind === "saved"
                    ? "Saved"
                    : ""}
            </span>
          </div>
          {status.kind === "error" ? (
            <p role="alert" className="text-destructive text-sm">
              {status.message}
            </p>
          ) : null}
        </>
      )}
    </div>
  );
}

function CustomColumns({
  columns,
  onChange,
}: {
  columns: SheetChoice["custom"];
  onChange: (next: SheetChoice["custom"]) => void;
}) {
  const id = useId();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");
  const list = splitOptions(options);
  const canAdd =
    label.trim() !== "" &&
    label.trim().length <= 60 &&
    (type !== "list" || list.length > 0) &&
    columns.length < MAX_CUSTOM;

  return (
    <fieldset className="flex flex-col gap-2" data-custom-columns="">
      <legend className="text-sm font-medium">Columns of your own</legend>
      {columns.length === 0 ? (
        <p className="text-muted-foreground text-xs">None added.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {columns.map((c, i) => (
            <li
              key={`${c.label}-${i}`}
              className="flex items-center gap-2 text-sm"
            >
              <span>{c.label}</span>
              <span className="text-muted-foreground text-xs">
                {COLUMN_TYPE_LABEL[c.col_type]}
                {c.required ? ", required" : ", optional"}
                {c.col_type === "list" && c.options
                  ? `: ${c.options.join(", ")}`
                  : ""}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Remove the column ${c.label}`}
                onClick={() => onChange(columns.filter((_, j) => j !== i))}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-label`}>
          Column name
          <input
            id={`${id}-label`}
            className={inputClass}
            value={label}
            maxLength={60}
            onChange={(e) => setLabel(e.target.value)}
          />
        </label>
        <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-type`}>
          Type
          <select
            id={`${id}-type`}
            className={inputClass}
            value={type}
            onChange={(e) => setType(e.target.value as ColumnType)}
          >
            {COLUMN_TYPES.map((t) => (
              <option key={t} value={t}>
                {COLUMN_TYPE_LABEL[t]}
              </option>
            ))}
          </select>
        </label>
      </div>
      {type === "list" ? (
        <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-opts`}>
          Choices, one per line
          <textarea
            id={`${id}-opts`}
            className="bg-background focus-visible:ring-ring/50 min-h-16 rounded-lg border p-2 text-sm outline-none focus-visible:ring-3"
            value={options}
            onChange={(e) => setOptions(e.target.value)}
          />
        </label>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={required}
          onChange={(e) => setRequired(e.target.checked)}
        />
        Required
      </label>
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={!canAdd}
          onClick={() => {
            onChange([
              ...columns,
              {
                label: label.trim(),
                col_type: type,
                required,
                options: type === "list" ? list : null,
              },
            ]);
            setLabel("");
            setOptions("");
            setRequired(false);
            setType("text");
          }}
        >
          <Plus aria-hidden="true" />
          Add the column
        </Button>
      </div>
    </fieldset>
  );
}

function HeaderPreview({
  columns,
}: {
  columns: { label: string; required: boolean; custom: boolean }[];
}) {
  const captionId = useId();
  return (
    <figure className="flex flex-col gap-1" aria-labelledby={captionId}>
      <figcaption id={captionId} className="text-sm font-medium">
        Header row preview
      </figcaption>
      <div className="overflow-x-auto rounded-lg border">
        <table className="text-xs" data-header-preview="">
          <thead>
            <tr className="bg-muted/50">
              {columns.map((c, i) => (
                <th
                  key={`${c.label}-${i}`}
                  scope="col"
                  className="text-muted-foreground border-r px-2 py-1 text-left font-normal"
                >
                  {colLetter(i + 1)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {columns.map((c, i) => (
                <td
                  key={`${c.label}-${i}`}
                  className="border-r px-2 py-1 font-medium whitespace-nowrap"
                >
                  {c.label}
                  {c.required ? (
                    <span className="text-muted-foreground"> (required)</span>
                  ) : null}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </figure>
  );
}
