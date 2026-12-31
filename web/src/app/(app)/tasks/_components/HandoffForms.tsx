"use client";

import { useActionState } from "react";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import {
  endAdRequest,
  makeHandoffTask,
  moveHandoff,
  requestHandoff,
} from "@/app/(app)/handoffs/actions";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { keepTyped } from "@/lib/keep-typed";
import { Field, FormMessage, type Option } from "./BlockerForms";
import { INPUT } from "./fieldStyle";
import type { HandoffTaskStart } from "./HandoffData";

/** Request a handoff (docs/02 F9 step 1: brand, agreed date; the brief goes in its remark). */
export function HandoffRequestForm({
  departments,
  brands,
  defaultFrom,
  defaultTo = "",
  defaultBrand = "",
}: {
  departments: Option[];
  brands: Option[];
  defaultFrom: string | null;
  defaultTo?: string;
  defaultBrand?: string;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(requestHandoff, "once"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-4"
      aria-label="Request a handoff"
    >
      <Field
        id="handoff-from"
        label="Asking department"
        error={f.from_department_id}
      >
        <FormSelect
          id="handoff-from"
          name="from_department_id"
          required
          defaultValue={v.from_department_id ?? defaultFrom ?? ""}
          className={INPUT}
        >
          <option value="">Choose a department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field
        id="handoff-to"
        label="Receiving department"
        error={f.to_department_id}
      >
        <FormSelect
          id="handoff-to"
          name="to_department_id"
          required
          defaultValue={v.to_department_id ?? defaultTo}
          className={INPUT}
        >
          <option value="">Choose a department</option>
          {departments.map((d) => (
            <option key={d.id} value={d.id}>
              {d.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="handoff-brand" label="Brand (optional)" error={f.brand_id}>
        <FormSelect
          id="handoff-brand"
          name="brand_id"
          defaultValue={v.brand_id ?? defaultBrand}
          className={INPUT}
        >
          <option value="">Internal work</option>
          {brands.map((b) => (
            <option key={b.id} value={b.id}>
              {b.label}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field id="handoff-due" label="Agreed date" error={f.due_on}>
        <input
          id="handoff-due"
          name="due_on"
          type="date"
          required
          defaultValue={v.due_on ?? ""}
          className={INPUT}
        />
      </Field>
      <p className="text-muted-foreground text-sm">
        After you send it, write the brief and links in the handoff&apos;s
        remarks so the receiving team has everything in one place.
      </p>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Request handoff"}
        </Button>
      </div>
    </form>
  );
}

/** Who does it, by when and what: the task a handoff becomes (docs/02 F9 step 2). */
function TaskFields({
  start,
  state,
  later,
}: {
  start: HandoffTaskStart;
  state: RegisterFormState;
  /** The person may be left out: the task is made later. */
  later: boolean;
}) {
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <>
      <Field
        id="handoff-assignee"
        label="Who does it"
        error={f.assignee_id}
        hint={
          later
            ? "Accepting makes their task. Leave it open and you can make the task later."
            : undefined
        }
      >
        <FormSelect
          id="handoff-assignee"
          name="assignee_id"
          defaultValue={v.assignee_id ?? ""}
          className={INPUT}
        >
          <option value="">{later ? "Decide later" : "Choose a person"}</option>
          {start.team.length > 0 ? (
            <optgroup label="Receiving department">
              {start.team.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ) : null}
          {start.others.length > 0 ? (
            <optgroup label="Everyone else">
              {start.others.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </optgroup>
          ) : null}
        </FormSelect>
      </Field>
      <Field id="handoff-task-due" label="Due (IST)" error={f.due}>
        <input
          id="handoff-task-due"
          name="due"
          type="datetime-local"
          defaultValue={v.due ?? start.due}
          className={INPUT}
        />
      </Field>
      <Field id="handoff-task-title" label="Task title" error={f.title}>
        <input
          id="handoff-task-title"
          name="title"
          maxLength={200}
          defaultValue={v.title ?? start.title}
          className={INPUT}
        />
      </Field>
      <Field
        id="handoff-task-text"
        label="Expected outcome"
        error={f.description}
        hint={
          start.brief
            ? "Copied from the first remark on this handoff. Everyone who sees the task reads it."
            : "The brief is in the remarks of this handoff."
        }
      >
        <textarea
          id="handoff-task-text"
          name="description"
          rows={3}
          maxLength={2000}
          defaultValue={v.description ?? start.brief}
          className={INPUT}
        />
      </Field>
    </>
  );
}

/**
 * Makes the task of a handoff that was accepted without one. It stays on the
 * page once there is a task, to say so when somebody else was faster.
 */
export function HandoffTaskForm({
  id,
  start,
  made,
}: {
  id: string;
  start: HandoffTaskStart;
  made: boolean;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(makeHandoffTask, "harmless"),
    {},
  );
  if (made) return state.error ? <FormMessage state={state} /> : null;
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-3"
      aria-label="Make the task for this handoff"
      noValidate
    >
      <h3 className="text-base font-semibold">Make the task</h3>
      <input type="hidden" name="id" value={id} />
      <TaskFields start={start} state={state} later={false} />
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Make the task"}
        </Button>
      </div>
    </form>
  );
}

/** The way out for a request whose ad was stopped, or whose client left: closed with the reason, by either side. */
export function EndRequestForm({ id, task }: { id: string; task: boolean }) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(endAdRequest, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-3"
      aria-label="No longer needed"
      noValidate
    >
      <h3 className="text-base font-semibold">No longer needed?</h3>
      <input type="hidden" name="id" value={id} />
      <Field
        id="handoff-end-reason"
        label="Why no new ad is needed"
        error={state.fields?.reason}
        hint={`For example: the ad was stopped. The same ad can be asked for again later.${task ? " Its task stays open: close it there." : ""}`}
      >
        <textarea
          id="handoff-end-reason"
          name="reason"
          rows={2}
          maxLength={500}
          defaultValue={state.values?.reason ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Close the request"}
        </Button>
      </div>
    </form>
  );
}

/** The receiving side accepts or declines; once accepted, it is closed with notes (docs/02 F9). */
export function HandoffMoveForm({
  id,
  start = null,
  status,
}: {
  id: string;
  /** What its task starts with; null: the people could not be loaded. */
  start?: HandoffTaskStart | null;
  status: "requested" | "accepted" | "declined" | "done";
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(moveHandoff, "harmless"),
    {},
  );
  const f = state.fields ?? {};
  const v = state.values ?? {};
  if (status === "declined" || status === "done") {
    return (
      <p className="text-muted-foreground text-sm">
        This handoff is {status}. Nothing more to do here.
      </p>
    );
  }
  return (
    <form
      action={action}
      className="flex max-w-xl flex-col gap-3"
      aria-label="Move the handoff"
    >
      <input type="hidden" name="id" value={id} />
      {status === "accepted" ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="notes_complete"
            value="on"
            defaultChecked={v.notes_complete === "on"}
            className="size-4"
          />
          Handed over with notes, links and the next action
        </label>
      ) : (
        <>
          <p className="text-muted-foreground text-sm">
            The receiving Team Lead accepts it, with the task for their person,
            or declines it with a reason. For Sales and Sales Operations the
            Head of Sales does.
          </p>
          {start ? (
            <TaskFields start={start} state={state} later />
          ) : (
            <p role="status" className="text-muted-foreground text-sm">
              The people could not be loaded. You can accept it now and make the
              task later.
            </p>
          )}
          <Field
            id="handoff-decline-reason"
            label="Reason for declining"
            error={f.decline_reason}
            hint="Needed only when you decline."
          >
            <textarea
              id="handoff-decline-reason"
              name="decline_reason"
              rows={2}
              maxLength={1000}
              defaultValue={v.decline_reason ?? ""}
              className={INPUT}
            />
          </Field>
        </>
      )}
      <FormMessage state={state} />
      <div className="flex flex-wrap gap-2">
        {status === "requested" ? (
          <>
            <Button type="submit" name="to" value="accepted" disabled={pending}>
              Accept
            </Button>
            <Button
              type="submit"
              name="to"
              value="declined"
              variant="outline"
              disabled={pending}
            >
              Decline
            </Button>
          </>
        ) : (
          <Button type="submit" name="to" value="done" disabled={pending}>
            Mark done
          </Button>
        )}
      </div>
    </form>
  );
}
