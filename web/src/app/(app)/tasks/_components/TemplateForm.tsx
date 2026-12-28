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
import {
  APP_ROLES,
  type AppRole,
  enumLabel,
  ENUM_VALUES,
  roleLabel,
} from "@/lib/enums";
import { formatDate, formatTime } from "@/lib/format";
import { addDays } from "@/app/(app)/updates/_lib/dates";
import { answerOr, keepTyped } from "@/lib/keep-typed";
import type { Option } from "../_lib/data";
import {
  dueDay,
  LAST_DAY,
  namesText,
  nextDates,
  recurrenceText,
  type Stop,
  stopText,
  type Weekday,
  WEEKDAYS,
} from "../_lib/recurrence";
import {
  draftOf,
  draftRule,
  MOST_TASKS,
  namesClient,
  NEW_TASK,
  NO_DAY,
  NO_TIME,
  type Receiver,
  REVIEWER_ROLES,
  startOf,
  type TaskDraft,
  type TemplateDraft,
  type TemplateInput,
  type TemplateStart,
  type When,
} from "../_lib/template-schema";
import type {
  BrandOption,
  Lead,
  OfficeHours,
  PersonOption,
} from "../_lib/templates";
import { saveTemplate, switchTemplate } from "../template-actions";
import { Field, FormMessage, INPUT } from "./BlockerForms";

const WIDE = `${INPUT} w-full min-w-0`;
const DATES = Array.from({ length: 31 }, (_, i) => i + 1);

/** Who gets the tasks, in the words of the form. */
export const GIVES: Readonly<Record<Receiver, string>> = {
  lead: "The lead of the department, who can hand them on",
  person: "One person",
  role: "Everybody with a role",
  brand_managers:
    "The Account Manager of each active client, one task a client",
};
const WHOLE_WEEK = [1, 2, 3, 4, 5, 6];

/**
 * Who a choice in the form means, for the dates below it. The database asks
 * again every night (private.recurring_receivers).
 */
export function meant(
  draft: Pick<TemplateDraft, "gives" | "department" | "person" | "role">,
  leads: Readonly<Record<string, Lead>>,
  people: readonly PersonOption[] | null,
): Lead | undefined {
  const group = (name: string, problem: string | null = null): Lead => ({
    name,
    problem,
    weekdays: WHOLE_WEEK,
  });
  switch (draft.gives) {
    case "lead":
      return draft.department ? leads[draft.department] : undefined;
    case "person": {
      const one = people?.find((p) => p.id === draft.person);
      return one
        ? { name: one.label, problem: null, weekdays: one.weekdays }
        : draft.person
          ? group("the person it has now")
          : undefined;
    }
    case "role": {
      if (!draft.role) return undefined;
      const names = (people ?? [])
        .filter(
          (p) =>
            p.role === draft.role &&
            (!draft.department || p.department === draft.department),
        )
        .map((p) => p.label);
      if (people === null) return group("everybody with this role");
      return names.length === 0
        ? group("", "nobody has this role there now")
        : group(namesText(names));
    }
    case "brand_managers":
      return group("the Account Manager of each active client");
  }
}

// ------------------------------------------------------------------ next dates

/** "15:00" or "15:00:00" as people read it: "3:00 pm". */
export const timeWords = (time: string) =>
  formatTime(`2027-01-01T${time.slice(0, 5)}:00+05:30`);

/**
 * The next three dates of a rule and who gets the tasks. The nightly job of
 * tonight starts with tomorrow, so that is where this starts, or with the
 * first day.
 */
export function NextDates({
  rule,
  offset,
  time = null,
  startsOn = null,
  stop = null,
  lead,
  holidays,
  today,
}: {
  rule: string | null;
  /** Working days until the first task is due. */
  offset: number;
  /** When it is due on its day; null: at the end of it. */
  time?: string | null;
  startsOn?: string | null;
  /** The client stops it, or has a last day. */
  stop?: Stop | null;
  lead: Lead;
  holidays: readonly string[];
  today: string;
}) {
  const problem =
    lead.problem ?? (stop?.reason ? stopText(stop.reason, lead.name) : null);
  if (problem)
    return (
      <p className="text-status-attention" data-next-dates="none">
        Nothing is created: {problem}.
      </p>
    );
  const works = { weekdays: lead.weekdays, holidays: new Set(holidays) };
  const tomorrow = addDays(today, 1);
  const all = nextDates(
    rule,
    startsOn && startsOn > tomorrow ? startsOn : tomorrow,
    works,
  );
  const last = stop?.lastDay ?? null;
  const dates = last ? all.filter((day) => day <= last) : all;
  if (all.length === 0) return null;
  const end = last ? (
    <p className="text-status-attention">
      The client&apos;s last day is {formatDate(last)}. Nothing is created for a
      day after it.
    </p>
  ) : null;
  if (dates.length === 0) return <div data-next-dates="none">{end}</div>;
  return (
    <div data-next-dates={dates.join(" ")}>
      <p>For {lead.name}, the next dates:</p>
      <ul className="list-disc pl-5">
        {dates.map((day) => {
          const due = dueDay(day, offset, works);
          return (
            <li key={day}>
              {formatDate(day)}
              {due === day
                ? time
                  ? `, due at ${timeWords(time)}`
                  : ""
                : `, due ${formatDate(due)}${time ? ` at ${timeWords(time)}` : ""}`}
            </li>
          );
        })}
      </ul>
      {end}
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
    keepTyped(switchTemplate, "harmless"),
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
  /** May give work to the whole company, and to every Account Manager. */
  company: boolean;
  /** Whom a template can name; null: could not be loaded. */
  people: readonly PersonOption[] | null;
  /** null: could not be loaded. */
  services: readonly Option[] | null;
  /** Clients this person may name; null: could not be loaded. */
  brands: readonly BrandOption[] | null;
  /** null: not known here. */
  hours: OfficeHours | null;
  /** What stops the stored template now. */
  stop: Stop | null;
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
  brand_id: null,
  instructions: null,
  due_time: null,
  starts_on: null,
  gives_to: "lead",
  person_id: null,
  for_role: null,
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
  company,
  people,
  services,
  brands,
  hours,
  stop,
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
    // Half a date or time reads as empty, and would be saved as none.
    const form = event.currentTarget as HTMLFormElement;
    const half = (id: string) =>
      form.querySelector<HTMLInputElement>(`#${id}`)?.validity.badInput;
    const fields: Record<string, string> = {
      ...(half("template-time") ? { time: NO_TIME } : {}),
      ...(half("template-start") ? { start: NO_DAY } : {}),
    };
    if (Object.keys(fields).length > 0) {
      setState({
        fields,
        error: "Nothing was saved. Check the marked fields.",
      });
      return;
    }
    busy.current = true;
    const input: TemplateInput = {
      id: start?.id ?? null,
      seen: start?.version ?? null,
      name: draft.name,
      gives: draft.gives,
      person: draft.person,
      role: draft.role as AppRole | "",
      department: draft.department,
      service: draft.service,
      when: draft.when as Exclude<When, "">,
      days: draft.days,
      date: draft.date,
      brand: draft.brand,
      instructions: draft.instructions,
      time: draft.time,
      start: draft.start,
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
        const next = await answerOr(
          saveTemplate(input),
          (error) => ({ error }),
          input.id ? "harmless" : "look",
        );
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

  const lead = meant(draft, leads, people);
  const toLead = draft.gives === "lead";
  // Somebody of the department, when one is chosen.
  const offered = (people ?? []).filter(
    (p) => !draft.department || p.department === draft.department,
  );
  const rule = draftRule(draft, start?.recurrence ?? null);
  const keeps = start !== null && draftOf(start).when === "kept";
  const date = Number(draft.date);
  const brand = brands?.find((b) => b.id === draft.brand);
  // For the stored client and department the database has said it; a new
  // choice is looked at tonight, but a paused client can be told already.
  const stopNow: Stop | null =
    !draft.brand || !namesClient(draft.gives)
      ? null
      : template?.brand_id === draft.brand &&
          template.gives_to === draft.gives &&
          (template.person_id ?? "") === draft.person &&
          (template.department_id ?? "") === draft.department
        ? stop
        : brand?.paused
          ? { reason: "paused", lastDay: null }
          : null;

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
      <Field
        id="template-gives"
        label="Who gets the tasks (required)"
        error={errors.gives}
        hint={
          toLead
            ? "Whoever the lead gives a task to is checked by the lead."
            : "Their Team Lead or head checks each task, the Head of Sales those of Sales, HR those of Talent, and the Business Head the rest. Nobody gets one that is due on a day of their leave, before they start or after they left."
        }
      >
        <select
          id="template-gives"
          required
          value={draft.gives}
          onChange={(e) => set({ gives: e.target.value as Receiver })}
          className={WIDE}
        >
          {(Object.keys(GIVES) as Receiver[])
            .filter(
              (way) =>
                company || way !== "brand_managers" || draft.gives === way,
            )
            .map((way) => (
              <option key={way} value={way}>
                {GIVES[way]}
              </option>
            ))}
        </select>
      </Field>
      {draft.gives === "person" ? (
        <Field
          id="template-person"
          label="Person (required)"
          error={errors.person}
          hint={
            people === null
              ? "The people could not be loaded. The person it has stays."
              : draft.department
                ? "Somebody of the department below."
                : undefined
          }
        >
          <select
            id="template-person"
            required
            value={draft.person}
            onChange={(e) => set({ person: e.target.value })}
            className={WIDE}
          >
            <option value="">Choose a person</option>
            {draft.person && !offered.some((p) => p.id === draft.person) ? (
              <option value={draft.person}>
                {people?.find((p) => p.id === draft.person)?.label ??
                  "The person it has now"}
              </option>
            ) : null}
            {offered.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({roleLabel(p.role as AppRole)})
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      {draft.gives === "role" ? (
        <Field
          id="template-role"
          label="Role (required)"
          error={errors.role}
          hint="Also whoever gets this role later. Each of them gets a task of their own."
        >
          <select
            id="template-role"
            required
            value={draft.role}
            onChange={(e) => set({ role: e.target.value })}
            className={WIDE}
          >
            <option value="">Choose a role</option>
            {APP_ROLES.map((role) => (
              <option key={role} value={role}>
                {roleLabel(role)}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id="template-department"
          label={
            toLead || !company
              ? "Department (required)"
              : "Department (optional)"
          }
          error={errors.department}
          hint={
            toLead
              ? "Its lead gets the tasks and can hand them on."
              : "Only people of this department get the tasks."
          }
        >
          <select
            id="template-department"
            required={toLead || !company}
            value={draft.department}
            onChange={(e) => set({ department: e.target.value })}
            className={WIDE}
          >
            <option value="">
              {toLead || !company ? "Choose a department" : "The whole company"}
            </option>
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

      {namesClient(draft.gives) ? (
        <Field
          id="template-brand"
          label="Brand (optional)"
          error={errors.brand}
          hint={
            brands === null
              ? "The brands could not be loaded. The one it has stays."
              : `The client the tasks are for. ${toLead ? "The lead of the department" : "The person"} must have this client too, or nothing is created.`
          }
        >
          <select
            id="template-brand"
            value={draft.brand}
            onChange={(e) => set({ brand: e.target.value })}
            className={WIDE}
          >
            <option value="">No brand (internal)</option>
            {draft.brand && !brand ? (
              <option value={draft.brand}>The brand it has now</option>
            ) : null}
            {(brands ?? []).map((option) => (
              <option key={option.id} value={option.id}>
                {option.label}
                {option.paused ? " (paused)" : ""}
              </option>
            ))}
          </select>
        </Field>
      ) : null}
      <Field
        id="template-instructions"
        label="Instructions (optional)"
        error={errors.instructions}
        hint={
          draft.department || toLead
            ? "Every task gets a copy. Everybody in the department can read them here."
            : "Every task gets a copy. Here they are read by who gets the tasks, who checks them and their managers."
        }
      >
        <textarea
          id="template-instructions"
          rows={4}
          maxLength={2000}
          value={draft.instructions}
          onChange={(e) => set({ instructions: e.target.value })}
          className={WIDE}
        />
      </Field>

      <Field
        id="template-when"
        label="How often (required)"
        error={errors.when}
        hint={
          draft.when === "day"
            ? "Every day they work. Days off and holidays are left out."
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

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field
          id="template-start"
          label="First day (optional)"
          error={errors.start}
          hint="Nothing is created for a day before it. Days that are over are never made up for."
        >
          <input
            id="template-start"
            type="date"
            value={draft.start}
            onChange={(e) => set({ start: e.target.value })}
            className={WIDE}
          />
        </Field>
        <Field
          id="template-time"
          label="Due time (optional)"
          error={errors.time}
          hint={`India time${
            hours
              ? `, from ${timeWords(hours.start)} to ${timeWords(hours.end)}`
              : ", within the office hours"
          }. Empty: the end of the working day.`}
        >
          <input
            id="template-time"
            type="time"
            value={draft.time}
            onChange={(e) => set({ time: e.target.value })}
            className={WIDE}
          />
        </Field>
      </div>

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
                {toLead ? (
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
                ) : null}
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
          Every task gets the{" "}
          {draft.gives === "brand_managers" ? "client" : "brand"}, the
          instructions and the due time from above.
        </p>
      </section>

      <section
        aria-label="What it will create"
        aria-live="polite"
        className="bg-muted/30 rounded-lg p-3 text-sm"
      >
        {!lead ? (
          <p>
            Choose the {toLead ? "department" : draft.gives} to see who gets the
            tasks.
          </p>
        ) : lead.problem === null && rule === null ? (
          <p>Choose how often to see the next dates.</p>
        ) : (
          <>
            <p className="font-medium">{recurrenceText(rule)}</p>
            <NextDates
              rule={rule}
              offset={Number(draft.tasks[0]?.offset) || 0}
              time={draft.time || null}
              startsOn={draft.start || null}
              stop={stopNow}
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
