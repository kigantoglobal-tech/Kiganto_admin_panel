"use client";

import { ChevronDown, ChevronUp, Play, X } from "lucide-react";
import { Fragment, useState } from "react";
import { ScrollRegion } from "@/components/data/ScrollRegion";
import { StatusChip } from "@/components/data/StatusChip";
import { Button } from "@/components/ui/button";
import { formatDateTime, MISSING } from "@/lib/format";
import { answerOr } from "@/lib/keep-typed";
import { loadProblems } from "../actions";
import {
  canCancel,
  type HistoryRow,
  isStalled,
  type Problem,
} from "../_lib/contract";
import { ProblemsTable } from "./ProblemsTable";

/**
 * The import history (P1-T18 contract "States and what the page offers"):
 * status, counts, who uploaded and when, and when it was applied.
 * - ready: Apply (the same file again) and Cancel, for the uploader;
 * - validating or failed: Cancel, for the uploader;
 * - a validating import that has not moved for 5 minutes shows "Stalled";
 * - problems are read when opened (loadProblems), not with the list.
 * A table on wide screens, cards on a phone.
 */

export interface HistoryActions {
  /** The person may act on imports at all (uploaders). */
  canAct: boolean;
  meId: string;
  busyId: string | null;
  onApply: (row: HistoryRow) => void;
  onCancel: (row: HistoryRow) => void;
}

type ProblemsState =
  | { state: "loading" }
  | { state: "loaded"; problems: Problem[] }
  | { state: "error" };

export function countsText(row: HistoryRow): string {
  if (row.rows_total === null) return "Not counted yet";
  const total = `${row.rows_total.toLocaleString("en-IN")} ${row.rows_total === 1 ? "row" : "rows"}`;
  const ok =
    row.rows_ok === null ? MISSING : row.rows_ok.toLocaleString("en-IN");
  const bad =
    row.rows_error === null ? MISSING : row.rows_error.toLocaleString("en-IN");
  return `${total} · ${ok} passed · ${bad} with problems`;
}

function uploaderText(row: HistoryRow, meId: string): string {
  if (row.created_by === meId) return "you";
  const name = row.creator?.display_name || row.creator?.full_name;
  return name ?? "someone you cannot see";
}

function hasProblems(row: HistoryRow, stalled: boolean): boolean {
  return (row.rows_error ?? 0) > 0 || row.status === "failed" || stalled;
}

export function ImportHistory({
  rows,
  now,
  actions,
}: {
  rows: readonly HistoryRow[];
  now: Date;
  actions: HistoryActions;
}) {
  const [open, setOpen] = useState<Record<string, ProblemsState>>({});

  async function toggle(row: HistoryRow) {
    if (open[row.id]) {
      setOpen((current) => {
        const next = { ...current };
        delete next[row.id];
        return next;
      });
      return;
    }
    setOpen((current) => ({ ...current, [row.id]: { state: "loading" } }));
    const result = await answerOr(loadProblems(row.id), () => ({
      ok: false as const,
    }));
    setOpen((current) =>
      current[row.id]
        ? {
            ...current,
            [row.id]: result.ok
              ? { state: "loaded", problems: result.problems }
              : { state: "error" },
          }
        : current,
    );
  }

  function status(row: HistoryRow, stalled: boolean) {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5">
        <StatusChip enumName="import_status" value={row.status} />
        {stalled ? (
          <span className="text-status-attention border-status-attention/40 bg-card inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium">
            Stalled
          </span>
        ) : null}
      </span>
    );
  }

  function buttons(row: HistoryRow, stalled: boolean, view: "t" | "c") {
    const own = actions.canAct && row.created_by === actions.meId;
    const busy = actions.busyId !== null;
    const problemsOpen = open[row.id] !== undefined;
    return (
      <div className="flex flex-wrap gap-2">
        {own && row.status === "ready" ? (
          <Button
            type="button"
            size="sm"
            disabled={busy}
            onClick={() => actions.onApply(row)}
            aria-label={`Apply ${row.file_name}`}
          >
            <Play aria-hidden="true" />
            Apply
          </Button>
        ) : null}
        {own && canCancel(row.status) ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() => actions.onCancel(row)}
            aria-label={`Cancel ${row.file_name}`}
          >
            <X aria-hidden="true" />
            Cancel
          </Button>
        ) : null}
        {hasProblems(row, stalled) ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            aria-expanded={problemsOpen}
            aria-controls={`problems-${row.id}-${view}`}
            onClick={() => void toggle(row)}
            aria-label={`${problemsOpen ? "Hide" : "Show"} problems of ${row.file_name}`}
          >
            {problemsOpen ? (
              <ChevronUp aria-hidden="true" />
            ) : (
              <ChevronDown aria-hidden="true" />
            )}
            {problemsOpen ? "Hide problems" : "Show problems"}
          </Button>
        ) : null}
      </div>
    );
  }

  function problemsPanel(row: HistoryRow, view: "t" | "c") {
    const state = open[row.id];
    if (!state) return null;
    return (
      <div id={`problems-${row.id}-${view}`} className="py-2">
        {state.state === "loading" ? (
          <p role="status" className="text-muted-foreground text-sm">
            Loading the problems
          </p>
        ) : state.state === "error" ? (
          <p role="alert" className="text-status-critical text-sm">
            The problems could not be loaded. Try again in a moment.
          </p>
        ) : state.problems.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No problems were recorded for this import.
          </p>
        ) : (
          <ProblemsTable problems={state.problems} fileName={row.file_name} />
        )}
      </div>
    );
  }

  return (
    <>
      <ScrollRegion
        label="Imports, newest first"
        className="hidden rounded-xl border md:block"
      >
        <table className="w-full text-[13px]">
          <caption className="sr-only">Imports, newest first</caption>
          <thead className="bg-surface-2 text-muted-foreground text-left">
            <tr>
              <th scope="col" className="h-9 px-3 font-medium">
                File
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                Status
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                Rows
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                Uploaded
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                Applied
              </th>
              <th scope="col" className="h-9 px-3 font-medium">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const stalled = isStalled(row, now);
              return (
                <Fragment key={row.id}>
                  <tr className="border-t align-top" data-import-id={row.id}>
                    <td className="px-3 py-2">
                      <span className="block font-medium break-all">
                        {row.file_name}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs">
                        {row.sheet}
                      </span>
                    </td>
                    <td className="px-3 py-2">{status(row, stalled)}</td>
                    <td className="px-3 py-2 tabular-nums">
                      {countsText(row)}
                    </td>
                    <td className="px-3 py-2">
                      {formatDateTime(row.created_at, { now })}
                      <span className="text-muted-foreground block text-xs">
                        by {uploaderText(row, actions.meId)}
                      </span>
                    </td>
                    <td className="px-3 py-2">
                      {formatDateTime(row.applied_at, {
                        now,
                        missing: "Not applied",
                      })}
                    </td>
                    <td className="px-3 py-2">{buttons(row, stalled, "t")}</td>
                  </tr>
                  {open[row.id] ? (
                    <tr>
                      <td colSpan={6} className="px-3">
                        {problemsPanel(row, "t")}
                      </td>
                    </tr>
                  ) : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </ScrollRegion>

      <ul
        className="flex flex-col gap-3 md:hidden"
        aria-label="Imports, newest first"
      >
        {rows.map((row) => {
          const stalled = isStalled(row, now);
          return (
            <li
              key={row.id}
              className="bg-card flex flex-col gap-2 rounded-xl border p-3 text-sm"
              data-import-id={row.id}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-medium break-all">{row.file_name}</p>
                  <p className="text-muted-foreground font-mono text-xs">
                    {row.sheet}
                  </p>
                </div>
                {status(row, stalled)}
              </div>
              <p className="tabular-nums">{countsText(row)}</p>
              <p className="text-muted-foreground text-xs">
                Uploaded {formatDateTime(row.created_at, { now })} by{" "}
                {uploaderText(row, actions.meId)}
                {row.applied_at
                  ? ` · applied ${formatDateTime(row.applied_at, { now })}`
                  : ""}
              </p>
              {buttons(row, stalled, "c")}
              {problemsPanel(row, "c")}
            </li>
          );
        })}
      </ul>
    </>
  );
}
