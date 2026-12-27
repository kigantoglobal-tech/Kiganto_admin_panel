"use client";

import { useActionState } from "react";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { moveHandoff, requestHandoff } from "@/app/(app)/handoffs/actions";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { keepTyped } from "@/lib/keep-typed";
import { Field, FormMessage, type Option } from "./BlockerForms";
import { INPUT } from "./fieldStyle";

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

/** The receiving side accepts or declines; once accepted, it is closed with notes (docs/02 F9). */
export function HandoffMoveForm({
  id,
  status,
}: {
  id: string;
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
            The receiving Team Lead accepts it (then makes the task for their
            person) or declines it with a reason.
          </p>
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
