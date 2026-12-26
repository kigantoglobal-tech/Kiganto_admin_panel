"use client";

import { type ReactNode, useEffect, useId, useState } from "react";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { istLocalToDate } from "@/components/notifications/model";
import { Button } from "@/components/ui/button";
import { roleLabel } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import {
  actOnAlert,
  AlertsError,
  type HandoverPerson,
  loadAlert,
  loadHandoverPeople,
  makeAlertTask,
} from "./data";
import { type AlertAction, type AlertDetails, snoozeChoices } from "./model";
import { forget, useUnsent } from "./unsent";

export type FormKind = Exclude<AlertAction, "wake"> | "make_task";

const TITLES: Readonly<Record<FormKind, string>> = {
  acknowledge: "I'm on it",
  note: "Change the note",
  resolve: "Resolve",
  snooze: "Snooze",
  hand_over: "Hand over",
  make_task: "Create task",
};

/**
 * The small form of one action, at the foot of the alert. It writes over the
 * alert as the person saw it when they opened the form (`seen`): when someone
 * else acted meanwhile nothing is done, the form keeps what was typed, and the
 * window shows the alert as it is now. Escape closes the form, not the window.
 */
export function AlertForm({
  kind,
  alert,
  seen,
  onSettled,
  onCancel,
}: {
  kind: FormKind;
  alert: AlertDetails;
  seen: string;
  /** Shows the answer, and `said` when the action was done. */
  onSettled: (
    result: { done: boolean; alert: AlertDetails | null },
    said: string,
  ) => void;
  onCancel: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(
        e instanceof AlertsError
          ? e.message
          : "That did not work. Nothing was changed. Try again in a moment.",
      );
    } finally {
      setBusy(false);
    }
  }
  const act = (
    action: AlertAction,
    said: string,
    input: { note?: string; until?: Date; ownerId?: string },
  ) =>
    void run(async () => {
      const result = await actOnAlert({ id: alert.id, seen, action, ...input });
      if (result.done) forget(draft);
      onSettled(result, said);
    });

  const parts = { id, alert, busy, setError, onCancel };
  const draft = `${alert.id}:${kind}`;
  return (
    <section
      aria-labelledby={`${id}-title`}
      data-alert-form={kind}
      className="flex flex-col gap-3 text-sm"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onCancel();
      }}
    >
      <h3 id={`${id}-title`} className="font-semibold">
        {TITLES[kind]}
      </h3>
      {error ? (
        <p role="alert" className="text-status-critical font-medium">
          {error}
        </p>
      ) : null}
      {kind === "acknowledge" ? (
        <WordsForm
          {...parts}
          draft={draft}
          label="What are you doing about it?"
          hint="While someone is on it nobody else is told, for up to 24 hours from the first time."
          submit="I'm on it"
          onSubmit={(note) => act(kind, "You are on it.", { note })}
        />
      ) : kind === "note" ? (
        <WordsForm
          {...parts}
          draft={draft}
          label="What are you doing about it?"
          start={alert.ack_note ?? ""}
          submit="Save the note"
          onSubmit={(note) => act(kind, "The note is saved.", { note })}
        />
      ) : kind === "resolve" ? (
        <WordsForm
          {...parts}
          draft={draft}
          label="How was it fixed?"
          hint="This closes the alert. If the cause is still there, the rule opens a new one."
          submit="Resolve the alert"
          onSubmit={(note) => act(kind, "The alert is closed.", { note })}
        />
      ) : kind === "snooze" ? (
        <SnoozeForm
          {...parts}
          onSubmit={(until) => act(kind, "The alert is snoozed.", { until })}
        />
      ) : kind === "hand_over" ? (
        <HandOverForm
          {...parts}
          onSubmit={(person) =>
            act(kind, `It is with ${person.person_name} now.`, {
              ownerId: person.person_id,
            })
          }
        />
      ) : (
        <TaskForm
          {...parts}
          draft={draft}
          onSubmit={(input) =>
            void run(async () => {
              const { created } = await makeAlertTask({
                id: alert.id,
                ...input,
              });
              forget(draft);
              const said = created
                ? "The task is made."
                : "Someone had already made a task from this alert.";
              // The task stands, whatever the read after it says.
              const next = await loadAlert(alert.id).catch(() => undefined);
              if (next === undefined)
                onSettled(
                  {
                    done: true,
                    alert: {
                      ...alert,
                      may: { ...alert.may, make_task: false },
                    },
                  },
                  `${said} The alert could not be read again just now, so its key is not shown yet.`,
                );
              else onSettled({ done: true, alert: next }, said);
            })
          }
        />
      )}
    </section>
  );
}

interface PartProps {
  id: string;
  alert: AlertDetails;
  busy: boolean;
  setError: (message: string | null) => void;
  onCancel: () => void;
}

function Buttons({
  busy,
  submit,
  onCancel,
  disabled = false,
}: {
  busy: boolean;
  submit: string;
  onCancel: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={busy || disabled}>
        {busy ? "Saving" : submit}
      </Button>
      <Button type="button" variant="ghost" onClick={onCancel}>
        Cancel
      </Button>
    </div>
  );
}

function Field({
  id,
  label,
  hint,
  children,
}: {
  id: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-muted-foreground text-xs">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

const BOX = `${INPUT} w-full min-w-0`;

function WordsForm({
  id,
  busy,
  setError,
  draft,
  label,
  hint,
  start = "",
  submit,
  onSubmit,
  onCancel,
}: PartProps & {
  draft: string;
  label: string;
  hint?: string;
  start?: string;
  submit: string;
  onSubmit: (words: string) => void;
}) {
  const [words, setWords] = useUnsent(draft, start);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (words.trim()) onSubmit(words.trim());
        else setError("Say it in a few words first.");
      }}
    >
      <Field id={`${id}-words`} label={label} hint={hint}>
        <textarea
          id={`${id}-words`}
          value={words}
          onChange={(event) => setWords(event.target.value)}
          rows={2}
          maxLength={500}
          autoFocus
          aria-required
          aria-describedby={hint ? `${id}-words-hint` : undefined}
          className={BOX}
        />
      </Field>
      <Buttons busy={busy} submit={submit} onCancel={onCancel} />
    </form>
  );
}

function SnoozeForm({
  id,
  alert,
  busy,
  setError,
  onSubmit,
  onCancel,
}: PartProps & { onSubmit: (until: Date) => void }) {
  const [custom, setCustom] = useState("");
  // Used up since the form was opened: nothing to choose from.
  const limit = new Date(alert.snooze_until ?? 0);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const until = istLocalToDate(custom);
        if (!until) setError("Pick a date and time in the future.");
        else if (until > limit)
          setError(`Pick a time up to ${formatDateTime(limit)}.`);
        else onSubmit(until);
      }}
    >
      <p className="text-muted-foreground text-xs">
        {alert.severity === "high" || alert.severity === "critical"
          ? "A high or critical alert can be snoozed for 24 hours in all. "
          : "This alert can be snoozed for 7 days in all. "}
        {alert.snooze_until
          ? `Now up to ${formatDateTime(limit)}.`
          : "Its time is used up."}
      </p>
      {alert.snooze_until ? (
        <div className="flex flex-col gap-2">
          {snoozeChoices(alert.snooze_until).map((choice, i) => (
            <Button
              key={choice.id}
              type="button"
              variant="outline"
              className="h-auto min-h-8 w-full flex-wrap justify-between gap-x-3 py-1 whitespace-normal"
              disabled={busy}
              autoFocus={i === 0}
              onClick={() => onSubmit(choice.until)}
            >
              <span>{choice.label}</span>
              <span className="text-muted-foreground text-xs">
                {formatDateTime(choice.until)}
              </span>
            </Button>
          ))}
        </div>
      ) : null}
      <Field id={`${id}-until`} label="Until another time (IST)">
        <input
          id={`${id}-until`}
          type="datetime-local"
          value={custom}
          onChange={(event) => setCustom(event.target.value)}
          className={BOX}
        />
      </Field>
      <Buttons busy={busy} submit="Snooze until then" onCancel={onCancel} />
    </form>
  );
}

function HandOverForm({
  id,
  alert,
  busy,
  setError,
  onSubmit,
  onCancel,
}: PartProps & { onSubmit: (person: HandoverPerson) => void }) {
  const [people, setPeople] = useState<HandoverPerson[] | null>(null);
  const [chosen, setChosen] = useState("");
  useEffect(() => {
    let live = true;
    loadHandoverPeople(alert.id).then(
      (rows) => {
        if (live) setPeople(rows);
      },
      () => {
        if (live) setError("The list of people could not be loaded.");
      },
    );
    return () => {
      live = false;
    };
  }, [alert.id, setError]);
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const person = people?.find((p) => p.person_id === chosen);
        if (person) onSubmit(person);
        else setError("Choose who takes it over.");
      }}
    >
      {people?.length === 0 ? (
        <p>Nobody you can hand it to can open the record it is about.</p>
      ) : (
        <Field
          id={`${id}-person`}
          label="Who takes it over?"
          hint={
            people
              ? "Only people who can open the record it is about are listed."
              : "Loading people…"
          }
        >
          <select
            id={`${id}-person`}
            value={chosen}
            onChange={(event) => setChosen(event.target.value)}
            autoFocus
            aria-describedby={`${id}-person-hint`}
            className={BOX}
          >
            <option value="">Choose a person</option>
            {people?.map((p) => (
              <option key={p.person_id} value={p.person_id}>
                {p.person_name}, {roleLabel(p.role)}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Buttons
        busy={busy}
        disabled={!people?.length}
        submit="Hand it over"
        onCancel={onCancel}
      />
    </form>
  );
}

function TaskForm({
  id,
  alert,
  busy,
  setError,
  draft,
  onSubmit,
  onCancel,
}: PartProps & {
  draft: string;
  onSubmit: (input: {
    title: string;
    description: string;
    assigneeId: string | null;
    due: Date | null;
  }) => void;
}) {
  const [task, setTask] = useUnsent(draft, {
    title: alert.title,
    description: alert.detail,
    assignee: alert.task_for[0]?.id ?? "",
    due: "",
  });
  const { title, description, assignee, due } = task;
  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const at = due ? istLocalToDate(due) : null;
        if (!title.trim()) setError("Add a title: the action to take.");
        else if (due && !at) setError("Pick a due time in the future.");
        else
          onSubmit({
            title: title.trim(),
            description: description.trim(),
            assigneeId: assignee || null,
            due: at,
          });
      }}
    >
      <Field id={`${id}-task`} label="Title">
        <input
          id={`${id}-task`}
          value={title}
          onChange={(event) => setTask({ ...task, title: event.target.value })}
          maxLength={200}
          autoFocus
          aria-required
          className={BOX}
        />
      </Field>
      <Field id={`${id}-what`} label="Expected outcome">
        <textarea
          id={`${id}-what`}
          value={description}
          onChange={(event) =>
            setTask({ ...task, description: event.target.value })
          }
          rows={2}
          maxLength={2000}
          className={BOX}
        />
      </Field>
      <Field id={`${id}-who`} label="For">
        <select
          id={`${id}-who`}
          value={assignee}
          onChange={(event) =>
            setTask({ ...task, assignee: event.target.value })
          }
          className={BOX}
        >
          {alert.task_for.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id={`${id}-due`}
        label="Due (IST)"
        hint="Left empty: the end of the second working day from today."
      >
        <input
          id={`${id}-due`}
          type="datetime-local"
          value={due}
          onChange={(event) => setTask({ ...task, due: event.target.value })}
          aria-describedby={`${id}-due-hint`}
          className={BOX}
        />
      </Field>
      <Buttons busy={busy} submit="Create task" onCancel={onCancel} />
    </form>
  );
}
