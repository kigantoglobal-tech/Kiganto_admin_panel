"use client";

import {
  type ComponentProps,
  createContext,
  type ReactNode,
  useActionState,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import { useKeptNotice } from "@/lib/kept-notice";
import { cn } from "@/lib/utils";
import { Field, INPUT } from "../../../tasks/_components/BlockerForms";
import {
  editIssue,
  type IssueFormState,
  logIssue,
  moveIssue,
} from "./IssuesActions";
import {
  type IssueMove,
  type IssueRow,
  isoToIstInput,
  keepsItsTime,
  MOVE_DONE,
  MOVE_LABEL,
  movesOf,
  NO_LOGIN,
  type Option,
  type OwnerOption,
  shortSummary,
} from "./IssuesModel";

function Message({ state }: { state: IssueFormState }) {
  if (state.error) {
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  }
  return state.saved ? (
    <p role="status" className="text-status-ok text-sm">
      Saved.
    </p>
  ) : null;
}

const Notify = createContext<(text: string) => void>(() => {});

/**
 * Says that a move was saved. The issue may go to the other list and take its
 * form along, so this is said, and gets the keyboard focus, above the lists.
 */
export function IssueNotices({ children }: { children: ReactNode }) {
  const [notice, say] = useKeptNotice("issues");
  const place = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice.text) place.current?.focus();
  }, [notice]);
  return (
    <Notify value={say}>
      <p
        ref={place}
        role="status"
        tabIndex={-1}
        data-issue-notice=""
        className="text-status-ok text-sm break-words empty:hidden"
      >
        {notice.text}
      </p>
      {children}
    </Notify>
  );
}

/** What Field puts on its control, passed on to the select. */
type Described = Pick<
  ComponentProps<"select">,
  "aria-describedby" | "aria-invalid"
>;

function Choice({
  id,
  name,
  value,
  empty,
  options,
  ...described
}: {
  id: string;
  name: string;
  value: string;
  empty: string;
  options: Option[];
} & Described) {
  return (
    <FormSelect
      {...described}
      id={id}
      name={name}
      defaultValue={value}
      className={INPUT}
    >
      <option value="">{empty}</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>
          {o.label}
        </option>
      ))}
    </FormSelect>
  );
}

const SEVERITIES = ENUM_VALUES.severity.map((s) => ({
  id: s,
  label: enumLabel("severity", s),
}));

function SeveritySelect({
  id,
  value,
  ...described
}: { id: string; value: string } & Described) {
  return (
    <FormSelect
      {...described}
      id={id}
      name="severity"
      defaultValue={value}
      className={INPUT}
    >
      {SEVERITIES.map((s) => (
        <option key={s.id} value={s.id}>
          {s.label}
        </option>
      ))}
    </FormSelect>
  );
}

/** The people, with a word about those who cannot be told yet. */
function people(owners: OwnerOption[]): Option[] {
  return owners.map((o) =>
    o.hasLogin ? o : { id: o.id, label: `${o.label} (${NO_LOGIN})` },
  );
}

/** The options, with the current choice kept even when it is no longer offered. */
function withCurrent(
  options: Option[],
  current: { id: string; name: string } | null,
): Option[] {
  if (!current || options.some((o) => o.id === current.id)) return options;
  return [{ id: current.id, label: current.name }, ...options];
}

/** Log what a client raised (docs/02 F14). */
export function IssueLogForm({
  brandId,
  owners,
  departments,
  defaultOwner,
}: {
  brandId: string;
  owners: OwnerOption[];
  departments: Option[];
  defaultOwner: string | null;
}) {
  const [open, setOpen] = useState(false);
  // Closed, the form stays on the page, so what was typed is still there (G-15).
  const [opened, setOpened] = useState(false);
  const [state, action, pending] = useActionState<IssueFormState, FormData>(
    async (previous, formData) => {
      const next = await keepTyped(logIssue, "once")(previous, formData);
      if (next.saved) setOpen(false);
      return next;
    },
    {},
  );
  const base = useId();
  const v = state.values ?? {};
  const f = state.fields ?? {};
  const owner =
    defaultOwner && owners.some((o) => o.id === defaultOwner)
      ? defaultOwner
      : "";
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="button"
          variant={open ? "outline" : "default"}
          aria-expanded={open}
          onClick={() => {
            setOpened(true);
            setOpen(!open);
          }}
        >
          {open ? "Close the form" : "Log an issue"}
        </Button>
        {!open && state.saved ? <Message state={state} /> : null}
      </div>
      {opened ? (
        <form
          action={action}
          hidden={!open}
          aria-label="Log a client issue"
          className={cn(
            "bg-card max-w-xl flex-col gap-4 rounded-xl border p-4",
            open && "flex",
          )}
        >
          <input type="hidden" name="brand_id" value={brandId} />
          <Field
            id={`${base}-summary`}
            label="What the client asked or complained about"
            error={f.summary}
          >
            <textarea
              id={`${base}-summary`}
              name="summary"
              required
              maxLength={2000}
              rows={3}
              defaultValue={v.summary ?? ""}
              className={INPUT}
            />
          </Field>
          <Field
            id={`${base}-severity`}
            label="Severity"
            error={f.severity}
            hint="The time to answer is worked out from it, in working hours."
          >
            <SeveritySelect
              id={`${base}-severity`}
              value={v.severity ?? "medium"}
            />
          </Field>
          <Field
            id={`${base}-raised`}
            label="When the client raised it (IST)"
            error={f.raised_on}
          >
            <input
              id={`${base}-raised`}
              name="raised_on"
              type="datetime-local"
              required
              defaultValue={v.raised_on ?? isoToIstInput(new Date())}
              className={INPUT}
            />
          </Field>
          <Field
            id={`${base}-channel`}
            label="How it came in (optional)"
            error={f.channel}
          >
            <Choice
              id={`${base}-channel`}
              name="channel"
              value={v.channel ?? ""}
              empty="Not given"
              options={ENUM_VALUES.contact_channel.map((c) => ({
                id: c,
                label: enumLabel("contact_channel", c),
              }))}
            />
          </Field>
          <Field
            id={`${base}-owner`}
            label="Who answers"
            error={f.owner_id}
            hint="People who work on this brand."
          >
            <Choice
              id={`${base}-owner`}
              name="owner_id"
              value={v.owner_id ?? owner}
              empty="Not assigned"
              options={people(owners)}
            />
          </Field>
          <Field
            id={`${base}-department`}
            label="Department responsible (optional)"
            error={f.department_id}
          >
            <Choice
              id={`${base}-department`}
              name="department_id"
              value={v.department_id ?? ""}
              empty="No department"
              options={departments}
            />
          </Field>
          {state.error ? <Message state={state} /> : null}
          <div>
            <Button type="submit" disabled={pending}>
              {pending ? "Saving" : "Save issue"}
            </Button>
          </div>
        </form>
      ) : null}
    </div>
  );
}

/** The buttons of one issue; the parent shows them to the brand's writers only. */
export function IssueActions({
  issue,
  owners,
  departments,
}: {
  issue: IssueRow;
  owners: OwnerOption[];
  departments: Option[];
}) {
  const [panel, setPanel] = useState<IssueMove | "edit" | null>(null);
  const closed = issue.status === "resolved" || issue.status === "cancelled";
  const moves = movesOf(issue);
  return (
    <div className="flex flex-col gap-3">
      <div
        role="group"
        aria-label={`Change the issue: ${issue.summary}`}
        className="flex flex-wrap gap-2"
      >
        {moves.map((move, index) => (
          <Button
            key={move}
            type="button"
            size="sm"
            variant={index === 0 && !closed ? "default" : "outline"}
            aria-expanded={panel === move}
            onClick={() => setPanel(panel === move ? null : move)}
          >
            {MOVE_LABEL[move]}
          </Button>
        ))}
        {!closed ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={panel === "edit"}
            onClick={() => setPanel(panel === "edit" ? null : "edit")}
          >
            Assign or edit
          </Button>
        ) : null}
      </div>
      {panel === "edit" ? (
        <EditForm issue={issue} owners={owners} departments={departments} />
      ) : panel && moves.includes(panel) ? (
        <MoveForm
          key={panel}
          issue={issue}
          move={panel}
          onSaved={() => setPanel(null)}
        />
      ) : null}
    </div>
  );
}

const MOVE_TEXT: Readonly<Record<IssueMove, string>> = {
  responded:
    "The client has a first answer, and the issue stays open to solve.",
  resolved: "The issue is solved and the client knows.",
  open: "The issue goes back to open, and the time to answer starts again now. The earlier times stay in its history.",
  cancelled: "Only for an issue logged by mistake. It stays in the list.",
};

const KEEPS_TIME =
  "The issue goes back to open with the time to answer it had, because nobody answered the client.";

const moveDone = (issue: IssueRow, move: IssueMove) =>
  move === "open" && keepsItsTime(issue)
    ? "is open again, with the time to answer it had."
    : MOVE_DONE[move];

function MoveForm({
  issue: current,
  move,
  onSaved,
}: {
  issue: IssueRow;
  move: IssueMove;
  onSaved: () => void;
}) {
  const notify = useContext(Notify);
  // The issue as the person saw it when they opened this form. A refresh of
  // the page changes neither the text nor the status it is saved from.
  const [issue] = useState(current);
  const [state, action, pending] = useActionState<IssueFormState, FormData>(
    async (previous, formData) => {
      const next = await keepTyped(moveIssue, "harmless")(previous, formData);
      if (next.saved) {
        notify(
          `Saved. “${shortSummary(issue.summary)}” ${moveDone(issue, move)}`,
        );
        onSaved();
      }
      return next;
    },
    {},
  );
  const base = useId();
  const asksTime =
    issue.responded_at === null &&
    (move === "responded" || move === "resolved");
  return (
    <form
      action={action}
      aria-label={`${MOVE_LABEL[move]}: ${issue.summary}`}
      className="bg-card flex max-w-xl flex-col gap-3 rounded-xl border p-4"
    >
      <input type="hidden" name="id" value={issue.id} />
      <input type="hidden" name="from" value={issue.status} />
      <input type="hidden" name="to" value={move} />
      <p className="text-sm">
        {move === "open" && keepsItsTime(issue) ? KEEPS_TIME : MOVE_TEXT[move]}
      </p>
      {asksTime ? (
        <Field
          id={`${base}-at`}
          label="When the client was answered (IST)"
          error={state.fields?.responded_at}
          hint="It is recorded once and does not change later. Check it before you confirm."
        >
          <input
            id={`${base}-at`}
            name="responded_at"
            type="datetime-local"
            required
            defaultValue={
              state.values?.responded_at ?? isoToIstInput(new Date())
            }
            className={INPUT}
          />
        </Field>
      ) : null}
      <Message state={state} />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving" : `Confirm: ${MOVE_LABEL[move].toLowerCase()}`}
        </Button>
      </div>
    </form>
  );
}

function EditForm({
  issue: current,
  owners,
  departments,
}: {
  issue: IssueRow;
  owners: OwnerOption[];
  departments: Option[];
}) {
  // The fields and the version they belong to, from when the form was opened.
  // A refresh of the page changes neither: a newer version under older fields
  // would undo someone else's change. Only the person's own save moves on.
  const [issue] = useState(current);
  const [state, action, pending] = useActionState<
    IssueFormState & { stored: Record<string, string> },
    FormData
  >(
    async (previous, formData) => {
      const next = await keepTyped(editIssue, "harmless")(previous, formData);
      const stored = { ...previous.stored };
      if (next.saved) {
        for (const [name, value] of formData.entries()) {
          if (typeof value === "string") stored[name] = value;
        }
        if (next.updated_at) stored.updated_at = next.updated_at;
      }
      return { ...next, stored };
    },
    {
      stored: {
        updated_at: issue.updated_at,
        owner_id: issue.owner?.id ?? "",
        department_id: issue.department?.id ?? "",
        severity: issue.severity,
        summary: issue.summary,
      },
    },
  );
  const base = useId();
  const v = state.values ?? state.stored;
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      aria-label={`Assign or edit: ${issue.summary}`}
      className="bg-card flex max-w-xl flex-col gap-4 rounded-xl border p-4"
    >
      <input type="hidden" name="id" value={issue.id} />
      <input type="hidden" name="updated_at" value={state.stored.updated_at} />
      <Field
        id={`${base}-owner`}
        label="Who answers"
        error={f.owner_id}
        hint="People who work on this brand."
      >
        <Choice
          id={`${base}-owner`}
          name="owner_id"
          value={v.owner_id ?? ""}
          empty="Not assigned"
          options={withCurrent(people(owners), issue.owner)}
        />
      </Field>
      <Field
        id={`${base}-department`}
        label="Department responsible (optional)"
        error={f.department_id}
      >
        <Choice
          id={`${base}-department`}
          name="department_id"
          value={v.department_id ?? ""}
          empty="No department"
          options={withCurrent(departments, issue.department)}
        />
      </Field>
      {issue.responded_at === null ? (
        <Field
          id={`${base}-severity`}
          label="Severity"
          error={f.severity}
          hint="Changing it moves the time to answer. Once that time has passed, it cannot be set lower."
        >
          <SeveritySelect
            id={`${base}-severity`}
            value={v.severity ?? state.stored.severity}
          />
        </Field>
      ) : null}
      <Field
        id={`${base}-summary`}
        label="What the client asked or complained about"
        error={f.summary}
      >
        <textarea
          id={`${base}-summary`}
          name="summary"
          required
          maxLength={2000}
          rows={3}
          defaultValue={v.summary ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

/** Brings the issue a link names (?issue=) into view once. */
export function IssueFocus({ elementId }: { elementId: string }) {
  useEffect(() => {
    document.getElementById(elementId)?.scrollIntoView({ block: "center" });
  }, [elementId]);
  return null;
}
