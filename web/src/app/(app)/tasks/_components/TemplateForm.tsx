"use client";

import {
  type FormEvent,
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import type { BrandFormState } from "@/app/(app)/brands/actions";
import {
  type Filled,
  FilledNotice,
  SaveFilled,
  useFilled,
} from "@/app/(app)/brands/_components/Filled";
import { Button } from "@/components/ui/button";
import { enumLabel, ENUM_VALUES, roleLabel } from "@/lib/enums";
import { formatDate } from "@/lib/format";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import type { Option } from "../_lib/data";
import {
  dueDay,
  LAST_DAY,
  nextDates,
  recurrenceText,
  type Weekday,
  WEEKDAYS,
} from "../_lib/recurrence";
import {
  draftOf,
  draftRule,
  MOST_TASKS,
  NEW_TASK,
  REVIEWER_ROLES,
  startOf,
  type TaskDraft,
  type TemplateDraft,
  type TemplateInput,
  type TemplateStart,
  type When,
} from "../_lib/template-schema";
import type { Lead } from "../_lib/templates";
import { saveTemplate, switchTemplate } from "../template-actions";
import { Field, FormMessage, INPUT } from "./BlockerForms";

const WIDE = `${INPUT} w-full min-w-0`;
const DATES = Array.from({ length: 31 }, (_, i) => i + 1);

// ------------------------------------------------------------------ next dates

/**
 * The next three dates of a rule and who gets the tasks. The nightly job of
 * tonight starts with tomorrow, so that is where this starts.
 */
export function NextDates({
  rule,
  offset,
  lead,
  holidays,
  today,
}: {
  rule: string | null;
  /** Working days until the first task is due. */
  offset: number;
  lead: Lead;
  holidays: readonly string[];
  today: string;
}) {
  if (lead.problem)
    return (
      <p className="text-status-attention" data-next-dates="none">
        Nothing is created: {lead.problem}.
      </p>
    );
  const works = { weekdays: lead.weekdays, holidays: new Set(holidays) };
  const dates = nextDates(rule, addDays(today, 1), works);
  if (dates.length === 0) return null;
  return (
    <div data-next-dates={dates.join(" ")}>
      <p>For {lead.name}, the next dates:</p>
      <ul className="list-disc pl-5">
        {dates.map((day) => {
          const due = dueDay(day, offset, works);
          return (
            <li key={day}>
              {formatDate(day)}
              {due === day ? "" : `, due ${formatDate(due)}`}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

// ------------------------------------------------------------------ on and off

export function SwitchTemplate({
  id,
  name,
  active,
}: {
  id: string;
  name: string;
  active: boolean;
}) {
  const [state, action, pending] = useActionState<BrandFormState, FormData>(
    switchTemplate,
    {},
  );
  const label = active ? "Switch off" : "Switch on";
  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="on" value={active ? "no" : "yes"} />
      <Button
        type="submit"
        variant="outline"
        size="sm"
        disabled={pending}
        aria-label={pending ? undefined : `${label} ${name}`}
      >
        {pending ? "Saving" : label}
      </Button>
      {state.error ? <FormMessage state={state} /> : null}
    </form>
  );
}

// ------------------------------------------------------------------ the form

interface Props {
  template: TemplateStart | null;
  teams: readonly Option[];
  /** null: could not be loaded. */
  services: readonly Option[] | null;
  leads: Readonly<Record<string, Lead>>;
  holidays: readonly string[];
  today: string;
}

const NOTHING: TemplateStart = {
  id: "",
  name: "",
  department_id: null,
  service_id: null,
  recurrence: null,
  items: [],
  version: "",
};

export function TemplateForm(props: Props) {
  const filled = useFilled(props.template ?? NOTHING, "version");
  return <Fields key={filled.round} {...props} filled={filled} />;
}

type Row = TaskDraft & { key: number };
type Draft = Omit<TemplateDraft, "tasks"> & { tasks: Row[] };

const keyed = (draft: TemplateDraft): Draft => ({
  ...draft,
  tasks: draft.tasks.map((task, key) => ({ ...task, key })),
});

function Fields({
  template,
  teams,
  services,
  leads,
  holidays,
  today,
  filled,
}: Props & { filled: Filled<TemplateStart> }) {
  const start = template === null ? null : filled.start;
  const [draft, setDraft] = useState<Draft>(() => {
    const empty = keyed(draftOf(start));
    // One department to choose from is chosen.
    return start === null && teams.length === 1
      ? { ...empty, department: teams[0].id }
      : empty;
  });
  const [state, setState] = useState<BrandFormState>({});
  const [pending, startSaving] = useTransition();
  const busy = useRef(false);
  const focus = useRef<string | null>(null);
  const errors = state.fields ?? {};

  useEffect(() => {
    if (focus.current) document.getElementById(focus.current)?.focus();
    focus.current = null;
  }, [draft.tasks.length]);

  const set = (change: Partial<Draft>) => setDraft({ ...draft, ...change });
  const setTask = (key: number, change: Partial<TaskDraft>) =>
    set({
      tasks: draft.tasks.map((task) =>
        task.key === key ? { ...task, ...change } : task,
      ),
    });

  function submit(event: FormEvent) {
    event.preventDefault();
    // A second press before the button is off is not a second save.
    if (busy.current) return;
    busy.current = true;
    const input: TemplateInput = {
      id: start?.id ?? null,
      seen: start?.version ?? null,
      name: draft.name,
      department: draft.department,
      service: draft.service,
      when: draft.when as Exclude<When, "">,
      days: draft.days,
      date: draft.date,
      tasks: draft.tasks.map(({ from, title, effort, offset, reviewer }) => ({
        from,
        title,
        effort,
        offset,
        reviewer,
      })),
    };
    startSaving(async () => {
      try {
        const next = await saveTemplate(input);
        startTransition(() => {
          setState(next);
          if (next.stored) {
            const stored = startOf(next.stored as unknown as TemplateStart);
            filled.stored(stored);
            // The tasks have places in the stored list now.
            setDraft(keyed(draftOf(stored)));
          }
        });
      } finally {
        busy.current = false;
      }
    });
  }

  const lead = draft.department ? leads[draft.department] : undefined;
  const rule = draftRule(draft, start?.recurrence ?? null);
  const keeps = start !== null && draftOf(start).when === "kept";
  const date = Number(draft.date);

  return (
    <form
      onSubmit={submit}
      noValidate
      aria-label={start ? "Change recurring work" : "Add recurring work"}
      className="flex max-w-2xl flex-col gap-5"
    >
      <Field id="template-name" label="Name (required)" error={errors.name}>
        <input
          id="template-name"
          required
          maxLength={120}
          value={draft.name}
          onChange={(e) => set({ name: e.target.value })}
          className={WIDE}
        />
      </Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id="template-department"
          label="Department (required)"
          error={errors.department}
          hint="Its lead gets the tasks and can hand them on."
        >
          <select
            id="template-department"
            required
            value={draft.department}
            onChange={(e) => set({ department: e.target.value })}
            className={WIDE}
          >
            <option value="">Choose a department</option>
            {teams.map((team) => (
              <option key={team.id} value={team.id}>
                {team.label}
              </option>
            ))}
          </select>
        </Field>
        <Field
          id="template-service"
          label="Service (optional)"
          error={errors.service}
          hint={
            services === null
              ? "The services could not be loaded. The one it has stays."
              : "To find it again. The tasks do not name it."
          }
        >
          <select
            id="template-service"
            value={draft.service}
            onChange={(e) => set({ service: e.target.value })}
            className={WIDE}
          >
            <option value="">No service</option>
            {services === null && draft.service ? (
              <option value={draft.service}>The service it has now</option>
            ) : null}
            {(services ?? []).map((service) => (
              <option key={service.id} value={service.id}>
                {service.label}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field
        id="template-when"
        label="How often (required)"
        error={errors.when}
        hint={
          draft.when === "day"
            ? "Every day the lead works. Days off and holidays are left out."
            : draft.when === "kept"
              ? "This came from an import and has no field here. It stays as it is until you choose another."
              : undefined
        }
      >
        <select
          id="template-when"
          required
          value={draft.when}
          onChange={(e) => set({ when: e.target.value as When })}
          className={WIDE}
        >
          <option value="">Choose how often</option>
          {keeps ? (
            <option value="kept">
              As it is now: {recurrenceText(start.recurrence)}
            </option>
          ) : null}
          <option value="day">Every working day</option>
          <option value="week">Every week</option>
          <option value="month">Every month</option>
        </select>
      </Field>

      {draft.when === "week" ? (
        <fieldset
          className="flex flex-col gap-2"
          aria-describedby={`template-days-hint${errors.days ? " template-days-error" : ""}`}
        >
          <legend className="mb-1 text-sm font-medium">
            On these days (required)
          </legend>
          <div className="flex flex-wrap gap-x-4 gap-y-2">
            {WEEKDAYS.map(([code, name]) => (
              <label key={code} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={draft.days.includes(code)}
                  onChange={(e) =>
                    set({
                      days: e.target.checked
                        ? [...draft.days, code]
                        : draft.days.filter((d: Weekday) => d !== code),
                    })
                  }
                  className="size-4"
                />
                {name}
              </label>
            ))}
          </div>
          <p id="template-days-hint" className="text-muted-foreground text-xs">
            On a day off or a holiday the task is still created. It is then due
            on the next working day.
          </p>
          {errors.days ? (
            <p
              id="template-days-error"
              className="text-status-critical text-sm"
            >
              {errors.days}
            </p>
          ) : null}
        </fieldset>
      ) : null}

      {draft.when === "month" ? (
        <Field
          id="template-date"
          label="On this day of the month (required)"
          error={errors.date}
          hint={`${
            date > 28
              ? `A month without day ${date} is left out. Choose the last day to have every month. `
              : ""
          }On a day off or a holiday the task is still created. It is then due on the next working day.`}
        >
          <select
            id="template-date"
            required
            value={draft.date}
            onChange={(e) => set({ date: e.target.value })}
            className={WIDE}
          >
            <option value="">Choose a day</option>
            {DATES.map((day) => (
              <option key={day} value={day}>
                Day {day}
              </option>
            ))}
            <option value={LAST_DAY}>The last day</option>
          </select>
        </Field>
      ) : null}

      <section
        aria-labelledby="template-tasks-heading"
        className="flex flex-col gap-3"
      >
        <h2 id="template-tasks-heading" className="text-base font-semibold">
          Tasks it creates
        </h2>
        {errors.tasks ? (
          <p role="alert" className="text-status-critical text-sm">
            {errors.tasks}
          </p>
        ) : null}
        <ol className="flex flex-col gap-3">
          {draft.tasks.map((task, i) => {
            const id = `template-task-${task.key}`;
            const n = i + 1;
            return (
              <li
                key={task.key}
                className="bg-card grid grid-cols-1 gap-3 rounded-lg border p-3 sm:grid-cols-3"
              >
                <div className="sm:col-span-3">
                  <Field
                    id={`${id}-title`}
                    label={`Task ${n} (required)`}
                    error={errors[`tasks.${i}.title`]}
                  >
                    <input
                      id={`${id}-title`}
                      required
                      maxLength={200}
                      value={task.title}
                      onChange={(e) =>
                        setTask(task.key, { title: e.target.value })
                      }
                      className={WIDE}
                    />
                  </Field>
                </div>
                <Field
                  id={`${id}-effort`}
                  label={`Effort of task ${n}`}
                  error={errors[`tasks.${i}.effort`]}
                >
                  <select
                    id={`${id}-effort`}
                    value={task.effort}
                    onChange={(e) =>
                      setTask(task.key, {
                        effort: e.target.value as TaskDraft["effort"],
                      })
                    }
                    className={WIDE}
                  >
                    {ENUM_VALUES.effort.map((effort) => (
                      <option key={effort} value={effort}>
                        {enumLabel("effort", effort)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  id={`${id}-offset`}
                  label={`Working days to do task ${n}`}
                  error={errors[`tasks.${i}.offset`]}
                  hint="0: due the same day."
                >
                  <input
                    id={`${id}-offset`}
                    inputMode="numeric"
                    maxLength={3}
                    value={task.offset}
                    onChange={(e) =>
                      setTask(task.key, { offset: e.target.value })
                    }
                    className={WIDE}
                  />
                </Field>
                <Field
                  id={`${id}-reviewer`}
                  label={`Reviewer of task ${n} (optional)`}
                  error={errors[`tasks.${i}.reviewer`]}
                  hint="A note for the lead. The task starts without a reviewer."
                >
                  <select
                    id={`${id}-reviewer`}
                    value={task.reviewer}
                    onChange={(e) =>
                      setTask(task.key, { reviewer: e.target.value })
                    }
                    className={WIDE}
                  >
                    <option value="">No note</option>
                    {task.reviewer &&
                    !(REVIEWER_ROLES as readonly string[]).includes(
                      task.reviewer,
                    ) ? (
                      <option value={task.reviewer}>{task.reviewer}</option>
                    ) : null}
                    {REVIEWER_ROLES.map((role) => (
                      <option key={role} value={role}>
                        {roleLabel(role)}
                      </option>
                    ))}
                  </select>
                </Field>
                {draft.tasks.length > 1 ? (
                  <div className="sm:col-span-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        focus.current = "template-add-task";
                        set({
                          tasks: draft.tasks.filter((t) => t.key !== task.key),
                        });
                        setState({ ...state, fields: undefined });
                      }}
                    >
                      Take out task {n}
                    </Button>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
        {draft.tasks.length < MOST_TASKS ? (
          <div>
            <Button
              id="template-add-task"
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const key = Math.max(...draft.tasks.map((t) => t.key)) + 1;
                focus.current = `template-task-${key}-title`;
                set({ tasks: [...draft.tasks, { ...NEW_TASK, key }] });
              }}
            >
              Add a task
            </Button>
          </div>
        ) : null}
        <p className="text-muted-foreground text-xs">
          Each task is due at the end of the working day. It starts without a
          brand or a brief: whoever gets it adds them on the task.
        </p>
      </section>

      <section
        aria-label="What it will create"
        aria-live="polite"
        className="bg-muted/30 rounded-lg p-3 text-sm"
      >
        {!lead ? (
          <p>Choose the department to see who gets the tasks.</p>
        ) : lead.problem === null && rule === null ? (
          <p>Choose how often to see the next dates.</p>
        ) : (
          <>
            <p className="font-medium">{recurrenceText(rule)}</p>
            <NextDates
              rule={rule}
              offset={Number(draft.tasks[0]?.offset) || 0}
              lead={lead}
              holidays={holidays}
              today={today}
            />
          </>
        )}
      </section>

      {start ? (
        <p className="text-muted-foreground text-sm">
          Tasks that were created already stay as they are, up to 7 days ahead.
          Your change holds from tonight.
        </p>
      ) : null}
      <FormMessage state={state} />
      {start ? <FilledNotice filled={filled} state={state} /> : null}
      <SaveFilled
        filled={filled}
        pending={pending}
        label={start ? "Save changes" : "Add recurring work"}
      />
    </form>
  );
}
