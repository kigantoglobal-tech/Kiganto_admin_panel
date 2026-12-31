"use client";

import { ExternalLink, RefreshCw, Unplug } from "lucide-react";
import { useId, useState } from "react";
import { Chip } from "@/components/data/Chip";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import {
  BOOKS,
  type Choice,
  fileState,
  type Kind,
  kindName,
  lookError,
  type OpenRow,
  type Question,
  type RowCount,
  type SheetFile,
  sheetHref,
  type SheetTab,
} from "../_lib/sheets";
import { disconnectSheet, lookNow, prepareSheet } from "../actions";
import { TabCard } from "./TabCard";
import { useSheetAction } from "./useSheetAction";

export function FileCard({
  file,
  tabs,
  rows,
  counts,
  questions,
  kinds,
  people,
  departments,
  meId,
  manages,
  now,
}: {
  file: SheetFile;
  tabs: SheetTab[];
  rows: OpenRow[];
  counts: RowCount[];
  questions: Question[];
  kinds: Kind[];
  people: Choice[];
  departments: Choice[];
  meId: string;
  manages: boolean;
  now: string;
}) {
  const heading = useId();
  const [asking, setAsking] = useState<"take off" | "make" | null>(null);
  const { busy, run, message } = useSheetAction();
  const state = fileState(file, new Date(now));
  const name = file.title || "A sheet without a name yet";
  // Whoever can open a file reads every tab: one file holds the tabs of one book, and private kinds get a sheet of their own.
  const books = new Set(
    kinds.filter((k) => tabs.some((t) => t.kind === k.kind)).map((k) => k.book),
  );
  const [book, setBook] = useState<string>([...books][0] ?? "daily");
  const makeable = kinds.filter(
    (k) => k.book === book && !tabs.some((t) => t.title === k.kind),
  );
  return (
    <li
      id={`file-${file.id}`}
      className="bg-card flex flex-col gap-4 rounded-xl border p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2
          id={heading}
          className="min-w-0 text-base font-semibold break-words"
        >
          {name}
        </h2>
        <Chip tone={state.tone}>{state.label}</Chip>
      </div>
      {file.error ? (
        <p role="status" className="text-status-critical text-sm">
          {lookError(file.error)}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <a
          href={sheetHref(file.file_id)}
          target="_blank"
          rel="noreferrer"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          <ExternalLink aria-hidden="true" />
          Open in Google Sheets
        </a>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={busy}
          onClick={() =>
            run(() => lookNow(file.id), "The sheet is being looked at.")
          }
        >
          <RefreshCw aria-hidden="true" />
          Look again
        </Button>
        {manages ? (
          <>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={asking === "make"}
              onClick={() => setAsking(asking === "make" ? null : "make")}
            >
              Make tabs for me
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              aria-expanded={asking === "take off"}
              onClick={() =>
                setAsking(asking === "take off" ? null : "take off")
              }
            >
              <Unplug aria-hidden="true" />
              Take off
            </Button>
          </>
        ) : null}
        {file.last_ok_at ? (
          <span className="text-muted-foreground">
            Last read {formatDateTime(file.last_ok_at)}
          </span>
        ) : null}
      </div>
      {file.share_warning ? (
        <p role="alert" className="text-status-critical text-sm break-words">
          {file.share_warning}
        </p>
      ) : null}
      {file.share_note && manages ? (
        <p className="text-muted-foreground text-sm break-words">
          {file.share_note}
        </p>
      ) : null}
      {asking === "take off" ? (
        <div
          role="group"
          aria-label={`Take off ${name}?`}
          className="flex flex-col gap-2 rounded-lg border p-3 text-sm"
        >
          <p>
            Nothing more is taken from this sheet. What was saved stays in the
            panel, and the sheet in Google stays as it is.
          </p>
          <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              disabled={busy}
              onClick={() =>
                run(
                  () => disconnectSheet(file.id),
                  "Taken off.",
                  () => setAsking(null),
                )
              }
            >
              Take it off
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setAsking(null)}
            >
              Keep it
            </Button>
          </div>
        </div>
      ) : null}
      {asking === "make" ? (
        <form
          aria-label="Make tabs"
          className="flex flex-col gap-3 rounded-lg border p-3 text-sm"
          onSubmit={(event) => {
            event.preventDefault();
            const chosen = new FormData(event.currentTarget)
              .getAll("kind")
              .map(String);
            run(
              () => prepareSheet(file.id, chosen),
              "The tabs are being made. They appear here in a moment.",
              () => setAsking(null),
            );
          }}
        >
          <p>
            The panel adds a tab with the right headings and lists for each kind
            you choose. Tabs that are there already are not touched. Whoever can
            open the file reads every tab in it, so contracts, deals and the
            daily work each have a file of their own.
          </p>
          <label className="flex flex-wrap items-center gap-2">
            This file is for
            <select
              value={book}
              onChange={(event) => setBook(event.target.value)}
              className="bg-background h-9 rounded-md border px-2"
            >
              {BOOKS.filter(([b]) => books.size === 0 || books.has(b)).map(
                ([b, label]) => (
                  <option key={b} value={b}>
                    {label}
                  </option>
                ),
              )}
            </select>
          </label>
          <fieldset className="grid gap-x-4 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-1 font-medium">What to make</legend>
            {makeable.map((k) => (
              <label key={k.kind} className="flex items-center gap-2">
                <input type="checkbox" name="kind" value={k.kind} />
                {kindName(k.kind)}
              </label>
            ))}
          </fieldset>
          <div>
            <Button type="submit" size="sm" disabled={busy}>
              Make them
            </Button>
          </div>
        </form>
      ) : null}
      {message}
      {tabs.length > 0 ? (
        <ul aria-labelledby={heading} className="flex flex-col gap-3">
          {tabs.map((tab) => (
            <TabCard
              key={tab.id}
              tab={tab}
              rows={rows.filter((r) => r.tab_id === tab.id)}
              count={counts.find((c) => c.tab_id === tab.id)}
              questions={questions.filter((q) => q.tab_id === tab.id)}
              kinds={kinds}
              people={people}
              departments={departments}
              meId={meId}
              manages={manages}
              shareNote={file.share_note}
            />
          ))}
        </ul>
      ) : file.status === "connected" ? (
        <p className="text-muted-foreground text-sm">
          No tab was found in this sheet.
        </p>
      ) : null}
    </li>
  );
}
