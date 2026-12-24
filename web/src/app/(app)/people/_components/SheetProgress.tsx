"use client";

import { CircleAlert, ExternalLink, Plus } from "lucide-react";
import { useCallback, useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  addSheetColumn,
  loadSheetView,
  makeSheetNow,
  type SheetView,
  setSheetColumnOff,
} from "./SheetProgress.actions";
import {
  COLUMN_TYPE_LABEL,
  COLUMN_TYPES,
  type ColumnType,
  colLetter,
  isSheetLink,
  sheetStatusText,
  splitOptions,
} from "./SheetStep.schema";

/**
 * The person's Google Sheet in the progress panel (P1-T22, docs/02 F28):
 * status and link, the columns with their place in the sheet, the rows read
 * with red cells and the reason in plain words, and for HR: make it now, add a
 * column (written by the next read), turn an optional column off. Missing
 * data is shown as missing (G-10).
 */
export function SheetProgress({
  personId,
  setupBy,
  canEdit,
}: {
  personId: string;
  setupBy: string;
  canEdit: boolean;
}) {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "error"; message: string }
    | { kind: "ready"; sheet: SheetView | null }
  >({ kind: "loading" });
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const r = await loadSheetView(personId);
    setState(
      r.ok
        ? { kind: "ready", sheet: r.sheet }
        : { kind: "error", message: r.message },
    );
  }, [personId]);

  useEffect(() => {
    let live = true;
    loadSheetView(personId).then((r) => {
      if (!live) return;
      setState(
        r.ok
          ? { kind: "ready", sheet: r.sheet }
          : { kind: "error", message: r.message },
      );
    });
    return () => {
      live = false;
    };
  }, [personId]);

  async function run(action: () => Promise<{ ok: boolean; message?: string }>) {
    setBusy(true);
    setNotice(null);
    const r = await action();
    setBusy(false);
    if (!r.ok) setNotice(r.message ?? "That did not work. Try again.");
    await load();
  }

  if (state.kind === "loading")
    return (
      <p className="text-muted-foreground text-sm" aria-live="polite">
        Loading the sheet.
      </p>
    );
  if (state.kind === "error")
    return (
      <p role="alert" className="text-destructive text-sm">
        {state.message}
      </p>
    );
  const sheet = state.sheet;
  if (!sheet)
    return (
      <p className="text-sm" data-sheet-state="none">
        {setupBy === "none"
          ? "No sheet: they use the panel forms."
          : "No sheet record: there is no sheet template for their role and department."}
      </p>
    );

  const active = sheet.columns.filter((c) => !c.archived);
  const pending = sheet.status === "pending";
  return (
    <div
      className="flex flex-col gap-3"
      data-sheet-state={sheet.status ?? "unknown"}
    >
      <p className="text-sm">
        {sheetStatusText(
          sheet.status,
          sheet.setup_by,
          sheet.make_requested_at !== null,
        )}
        {sheet.linked ? " (their own sheet, linked)" : ""}.
      </p>
      {sheet.url && isSheetLink(sheet.url) ? (
        <a
          href={sheet.url}
          target="_blank"
          rel="noopener noreferrer"
          className="text-link inline-flex items-center gap-1 text-sm underline-offset-4 hover:underline"
        >
          Open the Google Sheet
          <ExternalLink aria-hidden="true" className="size-3.5" />
          <span className="sr-only">(opens in a new tab)</span>
        </a>
      ) : null}
      {!pending ? (
        <p className="text-muted-foreground text-sm">
          {sheet.rows_synced} rows read, {sheet.rows_invalid} with red cells
          {sheet.last_synced_at
            ? `. Last read ${formatDateTime(sheet.last_synced_at)}`
            : ". Not read yet"}
          .
        </p>
      ) : null}
      {sheet.status === "sync_error" && sheet.last_sync_error ? (
        <p className="text-destructive flex items-start gap-1.5 text-sm">
          <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
          Last error: {sheet.last_sync_error}
        </p>
      ) : null}
      {canEdit && pending ? (
        <div>
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => run(() => makeSheetNow(personId))}
          >
            {sheet.make_requested_at ? "Ask again" : "Make it now"}
          </Button>
        </div>
      ) : null}
      {notice ? (
        <p role="alert" className="text-destructive text-sm">
          {notice}
        </p>
      ) : null}

      <div className="overflow-x-auto">
        <table className="w-full text-sm" data-sheet-columns="">
          <caption className="text-muted-foreground pb-1 text-left text-xs">
            Columns ({active.length} in use)
          </caption>
          <thead>
            <tr className="text-muted-foreground text-left text-xs">
              <th scope="col" className="py-1 pr-2 font-normal">
                Column
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                Name
              </th>
              <th scope="col" className="py-1 pr-2 font-normal">
                Type
              </th>
              <th scope="col" className="py-1 font-normal">
                State
              </th>
            </tr>
          </thead>
          <tbody>
            {sheet.columns.map((c) => (
              <tr
                key={c.id}
                className={cn(
                  "border-t",
                  c.archived && "text-muted-foreground",
                )}
                data-column={c.col_key}
              >
                <td className="py-1 pr-2">
                  {c.sheet_col ? colLetter(c.sheet_col) : "Not yet"}
                </td>
                <td className="py-1 pr-2">
                  {c.label}
                  {c.source === "custom" ? (
                    <span className="text-muted-foreground text-xs">
                      {" "}
                      (added)
                    </span>
                  ) : null}
                </td>
                <td className="py-1 pr-2">
                  {COLUMN_TYPE_LABEL[c.col_type]}
                  {c.required ? ", required" : ""}
                </td>
                <td className="py-1">
                  {c.archived
                    ? "Off"
                    : c.sheet_col === null && !pending
                      ? "Written by the next read"
                      : "In use"}
                  {canEdit && !c.required && !pending ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      className="ml-2"
                      disabled={busy}
                      aria-label={`${c.archived ? "Turn on" : "Turn off"} the column ${c.label}`}
                      onClick={() =>
                        run(() =>
                          setSheetColumnOff({
                            columnId: c.id,
                            off: !c.archived,
                          }),
                        )
                      }
                    >
                      {c.archived ? "Turn on" : "Turn off"}
                    </Button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {canEdit && sheet.status !== "archived" ? (
        <AddColumn
          busy={busy}
          onAdd={(column) =>
            run(() => addSheetColumn({ workSheetId: sheet.id, column }))
          }
        />
      ) : null}

      <SheetRows sheet={sheet} />
    </div>
  );
}

/** The rows read: red cells with their reason. */
export function SheetRows({ sheet }: { sheet: SheetView }) {
  const shown = sheet.columns.filter((c) => !c.archived && c.sheet_col);
  if (sheet.rows.length === 0)
    return (
      <p className="text-muted-foreground text-sm" data-sheet-rows="none">
        {sheet.status === "pending"
          ? "No rows yet: the sheet is not made."
          : "No rows read yet."}
      </p>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-xs" data-sheet-rows="">
        <caption className="text-muted-foreground pb-1 text-left text-xs">
          Rows read: red cells first, then the latest
        </caption>
        <thead>
          <tr className="text-muted-foreground text-left">
            <th scope="col" className="py-1 pr-2 font-normal">
              Row
            </th>
            {shown.map((c) => (
              <th
                key={c.id}
                scope="col"
                className="py-1 pr-2 font-normal whitespace-nowrap"
              >
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {sheet.rows.map((r) => (
            <tr
              key={r.id}
              className="border-t align-top"
              data-row-status={r.status}
            >
              <th scope="row" className="py-1 pr-2 font-normal">
                {r.sheet_row ?? "Removed"}
              </th>
              {shown.map((c) => {
                const err = r.errors.find((e) => e.col_key === c.col_key);
                const v = r.cells[c.col_key];
                // A red cell shows what was typed (QA-2): the value never passed, so it is not in cells.
                const text = err
                  ? (err.raw ?? "")
                  : c.col_type === "date" && typeof v === "string" && v
                    ? formatDate(v)
                    : c.col_type === "money" && typeof v === "number"
                      ? formatRupees(v)
                      : v === null || v === undefined
                        ? ""
                        : String(v);
                return (
                  <td
                    key={c.id}
                    data-cell-error={err ? "" : undefined}
                    className={cn(
                      "py-1 pr-2",
                      err &&
                        "bg-destructive/10 text-destructive rounded-sm px-1",
                    )}
                  >
                    {text === "" ? (
                      <span className="text-muted-foreground">empty</span>
                    ) : (
                      text
                    )}
                    {err ? (
                      <span className="block text-[11px]">{err.message}</span>
                    ) : null}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AddColumn({
  busy,
  onAdd,
}: {
  busy: boolean;
  onAdd: (column: {
    label: string;
    col_type: ColumnType;
    required: boolean;
    options: string[] | null;
  }) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [type, setType] = useState<ColumnType>("text");
  const [required, setRequired] = useState(false);
  const [options, setOptions] = useState("");
  const list = splitOptions(options);
  if (!open)
    return (
      <div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          onClick={() => setOpen(true)}
        >
          <Plus aria-hidden="true" />
          Add a column
        </Button>
      </div>
    );
  const can =
    label.trim() !== "" && (type !== "list" || list.length > 0) && !busy;
  return (
    <form
      className="flex flex-col gap-2 rounded-lg border p-3"
      aria-label="Add a column"
      onSubmit={(e) => {
        e.preventDefault();
        if (!can) return;
        onAdd({
          label: label.trim(),
          col_type: type,
          required,
          options: type === "list" ? list : null,
        });
        setLabel("");
        setOptions("");
        setOpen(false);
      }}
    >
      <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-l`}>
        Column name
        <input
          id={`${id}-l`}
          className="bg-background h-9 rounded-lg border px-2.5 text-sm"
          value={label}
          maxLength={60}
          onChange={(e) => setLabel(e.target.value)}
        />
      </label>
      <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-t`}>
        Type
        <select
          id={`${id}-t`}
          className="bg-background h-9 rounded-lg border px-2.5 text-sm"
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
      {type === "list" ? (
        <label className="flex flex-col gap-1 text-sm" htmlFor={`${id}-o`}>
          Choices, one per line
          <textarea
            id={`${id}-o`}
            className="bg-background min-h-16 rounded-lg border p-2 text-sm"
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
      <p className="text-muted-foreground text-xs">
        It goes at the right end of the sheet; the next read (within 15 minutes)
        writes it and tells the person.
      </p>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={!can}>
          Add the column
        </Button>
        <Button
          type="button"
          size="sm"
          variant="ghost"
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
    </form>
  );
}
