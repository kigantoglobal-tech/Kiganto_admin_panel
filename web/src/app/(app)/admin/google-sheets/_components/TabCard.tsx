"use client";

import { useId, useState } from "react";
import { Chip } from "@/components/data/Chip";
import { Button } from "@/components/ui/button";
import { formatDateTime } from "@/lib/format";
import {
  type Choice,
  type Kind,
  kindName,
  type OpenRow,
  type Question,
  type RowCount,
  type SheetTab,
  tabState,
} from "../_lib/sheets";
import { answerRow, setTab, startTab, stopTab } from "../actions";
import { useSheetAction } from "./useSheetAction";

const field = "bg-background h-9 w-full min-w-0 rounded-lg border px-2";
const LISTED = 20;

/** What happens with a record that a row stands for from now on (sheet_rows_take). */
const afterThisOne = (c: Question["choices"][number]): string =>
  c.gone
    ? "Good: the row stands for it. What differs is changed in it."
    : c.near
      ? "Good: the row stands for it. Another connected sheet has it too, so what differs stays as the panel has it. To change it, type it in the row again afterwards."
      : "Good: the row stands for it. What differs stays as the panel has it. To change it, type it in the row again afterwards.";

/** One tab: what it holds, whose rights it has, and which rows are not saved. */
export function TabCard({
  tab,
  rows,
  count,
  questions,
  kinds,
  people,
  departments,
  meId,
  manages,
  shareNote,
}: {
  tab: SheetTab;
  rows: OpenRow[];
  count: RowCount | undefined;
  questions: Question[];
  kinds: Kind[];
  people: Choice[];
  departments: Choice[];
  meId: string;
  manages: boolean;
  shareNote: string | null;
}) {
  const ids = { kind: useId(), person: useId(), team: useId() };
  const { busy, run, message } = useSheetAction();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState(false);
  const [kind, setKind] = useState(tab.kind ?? "");
  const [person, setPerson] = useState(tab.person_id ?? meId);
  const [team, setTeam] = useState(tab.department_id ?? "");
  const state = tabState(tab);
  const running = tab.status === "live" || tab.status === "first";
  const mine = tab.person_id === meId;
  const owner =
    people.find((p) => p.id === tab.person_id)?.name ??
    (mine ? "you" : "somebody you do not see");
  const problems = rows.filter(
    (r) => r.status === "waiting" || r.status === "refused",
  );
  const gone = count?.gone ?? 0;
  const open_ = Math.max(count?.open ?? 0, problems.length);
  const chosen = kinds.find((k) => k.kind === kind);
  const leaders = tab.preview?.leaders ?? [];
  const roles = leaders.filter((p) => !p.of);
  const leads = leaders.filter((p) => p.of);
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-3 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 className="min-w-0 font-semibold break-words">
          {tab.title}
          {tab.kind && running ? (
            <span className="text-muted-foreground font-normal">
              {" "}
              · {kindName(tab.kind)}
            </span>
          ) : null}
        </h3>
        <Chip tone={state.tone}>{state.label}</Chip>
      </div>
      {tab.stopped_for ? (
        <p className="text-status-critical">{tab.stopped_for}</p>
      ) : null}
      {tab.status === "found" && tab.notes?.problem ? (
        <p className="text-status-attention">{tab.notes.problem}</p>
      ) : null}
      {running ? (
        <p>
          {tab.rows_total} {tab.rows_total === 1 ? "row" : "rows"}, acting for{" "}
          {owner}.{" "}
          {tab.saved_at
            ? `Last saved ${formatDateTime(tab.saved_at)}.`
            : "Nothing was saved yet."}
          {gone > 0
            ? ` ${gone} ${gone === 1 ? "row is" : "rows are"} no longer in the sheet; the records stay in the panel.`
            : ""}
        </p>
      ) : null}

      {tab.status === "ready" ? (
        <div className="flex flex-col gap-2">
          <Recognised tab={tab} />
          {tab.preview ? (
            <>
              <p>
                {tab.preview.rows === 0
                  ? "The tab has no rows yet. What is typed later is taken at once."
                  : `The first ${tab.preview.checked} of ${tab.preview.rows} rows were checked: ${tab.preview.ok} can be saved.`}
              </p>
              <Problems
                rows={tab.preview.problems.map((p) => ({
                  row_no: p.row,
                  message: p.text,
                }))}
              />
            </>
          ) : null}
          {mine ? (
            <div className="bg-muted flex flex-col gap-2 rounded-lg p-3">
              <p>
                <strong>This tab acts for you.</strong> Everybody who can edit
                the sheet in Google can then write in the panel what you may
                write, in your name. Look at who it is shared with before you
                start. The first take-over sends no messages; after it, every
                change does what it does in the panel, alerts included.
              </p>
              {shareNote ? (
                <p className="font-medium break-words">{shareNote}</p>
              ) : null}
              {leaders.length > 0 ? (
                <div className="flex flex-col gap-1">
                  {roles.length > 0 ? (
                    <>
                      <p>
                        <strong>
                          {roles.length === 1
                            ? "This person would get a leading role:"
                            : "These people would get a leading role:"}
                        </strong>
                      </p>
                      <ul className="list-disc pl-5 break-words">
                        {roles.map((p) => (
                          <li key={p.row}>
                            Row {p.row}: {p.name ?? "no name"}, {p.email} (
                            {p.role.replaceAll("_", " ")})
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  {leads.length > 0 ? (
                    <>
                      <p>
                        <strong>Who would lead or manage whom:</strong>
                      </p>
                      <ul
                        tabIndex={0}
                        aria-label="Who would lead or manage whom"
                        className="max-h-60 list-disc overflow-y-auto pl-5 break-words"
                      >
                        {leads.map((p) => (
                          <li key={p.row}>
                            Row {p.row}:{" "}
                            {p.role === "manager"
                              ? `${p.of} reports to ${p.email}`
                              : `${p.email} leads ${p.of}`}
                          </li>
                        ))}
                      </ul>
                    </>
                  ) : null}
                  <label className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      className="mt-1"
                      checked={sure}
                      onChange={(event) => setSure(event.target.checked)}
                    />
                    I know them, and this is right. Afterwards a role, a lead or
                    a manager is changed in the panel only.
                  </label>
                </div>
              ) : null}
              <div>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || (leaders.length > 0 && !sure)}
                  onClick={() =>
                    run(
                      () => startTab(tab.id, tab.preview?.leaders_key ?? null),
                      "The rows are being taken over.",
                    )
                  }
                >
                  Take over
                </Button>
              </div>
            </div>
          ) : (
            <p>
              It acts for {owner}, so only they can start it. Ask them to open
              Admin, Google Sheets and press Take over.
            </p>
          )}
        </div>
      ) : null}

      {running && (problems.length > 0 || questions.length > 0) ? (
        <div className="flex flex-col gap-2">
          <p className="text-status-attention font-medium">
            {open_} {open_ === 1 ? "row is" : "rows are"} not saved
          </p>
          {questions.length > 0 ? (
            <ul aria-label="Questions" className="flex flex-col gap-2">
              {questions.map((q) => (
                <li
                  key={q.id}
                  className="flex flex-col gap-2 rounded-lg border p-3"
                >
                  <p className="break-words">
                    <span className="font-medium">
                      Row {q.row_no ?? "?"} says now:
                    </span>{" "}
                    {q.says}
                  </p>
                  <p>
                    {q.choices.length === 0
                      ? "The panel may have this one already, but you may not see that record. The Founder or the Business Head can say what it is."
                      : q.choices.some((c) => c.said && !c.gone)
                        ? "This row was said to be one of these, but that one is taken or cancelled by now. Take one of the two lines out of the sheet, or say here that it is another one."
                        : q.choices.some((c) => c.gone)
                          ? "Is it one of these, moved or corrected? They are not in the sheet any more. This is what the panel has:"
                          : "The panel has one already that looks the same. Is it this one?"}
                  </p>
                  <ul className="flex max-h-80 flex-col gap-2 overflow-y-auto">
                    {q.choices.map((c) => (
                      <li
                        key={c.record}
                        className="flex flex-wrap items-center gap-2"
                      >
                        {c.said && !c.gone ? null : (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busy}
                            aria-label={`Row ${q.row_no ?? "?"} is this one: ${c.text}`}
                            onClick={() =>
                              run(
                                () => answerRow(q.id, q.question, c.record),
                                afterThisOne(c),
                              )
                            }
                          >
                            This one
                          </Button>
                        )}
                        <span className="min-w-0 break-words">
                          {c.text}
                          {c.cancelled
                            ? " (cancelled in the panel)"
                            : c.row === null
                              ? ""
                              : c.gone
                                ? ` (was row ${c.row})`
                                : ` (row ${c.row} has it now)`}
                        </span>
                      </li>
                    ))}
                  </ul>
                  {q.choices.length === 0 ? null : (
                    <div>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy}
                        aria-label={`Row ${q.row_no ?? "?"} is none of them`}
                        onClick={() =>
                          run(
                            () => answerRow(q.id, q.question, null),
                            "Good: it is saved as a new one.",
                          )
                        }
                      >
                        None of them, it is new
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          ) : null}
          <Problems
            rows={problems.filter((r) => !questions.some((q) => q.id === r.id))}
          />
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {manages && !running ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {tab.status === "found" || tab.status === "off"
              ? "Use this tab"
              : "Choose again"}
          </Button>
        ) : null}
        {(running || tab.status === "ready") && (manages || mine) ? (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={busy}
            onClick={() =>
              run(
                () => stopTab(tab.id),
                "Stopped. What was saved stays in the panel.",
              )
            }
          >
            Stop
          </Button>
        ) : null}
      </div>
      {open && manages && !running ? (
        <form
          noValidate
          aria-label={`Use the tab ${tab.title}`}
          className="grid gap-3 rounded-lg border p-3 sm:grid-cols-3"
          onSubmit={(event) => {
            event.preventDefault();
            run(
              () => setTab({ tab: tab.id, kind, person, department: team }),
              "The first rows are being checked. Nothing is taken over yet.",
              () => setOpen(false),
            );
          }}
        >
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={ids.kind} className="font-medium">
              What the rows are
            </label>
            <select
              id={ids.kind}
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className={field}
            >
              <option value="">Choose</option>
              {kinds.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {kindName(k.kind)}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={ids.person} className="font-medium">
              Whose rights it has
            </label>
            <select
              id={ids.person}
              value={person}
              onChange={(event) => setPerson(event.target.value)}
              className={field}
            >
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            {chosen?.book === "daily" ? (
              <p className="text-muted-foreground text-sm">
                For the copy of one team choose its Team Lead: the sheet can
                then do no more than they can, and its list of clients names
                only theirs. Everybody who can open the file sees that list,
                also colleagues who see fewer clients in the panel. For somebody
                who sees the whole company there is no such list.
              </p>
            ) : null}
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={ids.team} className="font-medium">
              Team (optional)
            </label>
            <select
              id={ids.team}
              value={team}
              onChange={(event) => setTeam(event.target.value)}
              className={field}
            >
              <option value="">No team</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>
          <div className="text-muted-foreground flex flex-col gap-1 sm:col-span-3">
            <p>
              Everybody who can edit the sheet in Google can write what this
              person may write in the panel, and no more. The person starts it
              themselves.
            </p>
            {chosen && chosen.private_to.length > 0 ? (
              <p>
                Private data: the sheet may be shared only with those who read
                it in the panel. Otherwise it is not connected.
              </p>
            ) : null}
            {chosen ? (
              <p className="break-words">
                Headings: {chosen.columns.join(", ")}
                {chosen.extras.length > 0
                  ? `. You may add: ${chosen.extras.join(", ")}`
                  : ""}
                .
              </p>
            ) : null}
          </div>
          <div className="sm:col-span-3">
            <Button type="submit" size="sm" disabled={busy}>
              Check the first rows
            </Button>
          </div>
        </form>
      ) : null}
      {message}
    </li>
  );
}

function Recognised({ tab }: { tab: SheetTab }) {
  if (!tab.notes) return null;
  const { used, unused, missing } = tab.notes;
  return (
    <dl className="grid gap-1 break-words">
      <div>
        <dt className="inline font-medium">Columns taken: </dt>
        <dd className="inline">{used.join(", ") || "none"}</dd>
      </div>
      {unused.length > 0 ? (
        <div>
          <dt className="inline font-medium">Left alone: </dt>
          <dd className="inline">{unused.join(", ")}</dd>
        </div>
      ) : null}
      {missing.length > 0 ? (
        <div>
          <dt className="inline font-medium">Not in the sheet: </dt>
          <dd className="inline">{missing.join(", ")}</dd>
        </div>
      ) : null}
    </dl>
  );
}

function Problems({
  rows,
}: {
  rows: { row_no: number | null; message: string | null }[];
}) {
  if (rows.length === 0) return null;
  return (
    <ul className="flex flex-col gap-1 break-words">
      {rows.slice(0, LISTED).map((r, i) => (
        <li key={`${r.row_no}-${i}`}>
          <span className="font-medium">Row {r.row_no ?? "?"}:</span>{" "}
          {r.message ?? "not saved"}
        </li>
      ))}
      {rows.length > LISTED ? (
        <li className="text-muted-foreground">
          And {rows.length - LISTED} more. The last column of the sheet says it
          for every row.
        </li>
      ) : null}
    </ul>
  );
}
