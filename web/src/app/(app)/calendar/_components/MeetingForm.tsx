"use client";

import { TriangleAlert, X } from "lucide-react";
import { useActionState, useState } from "react";
import {
  Field,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import { type MeetingFormState, saveMeeting } from "../actions";
import {
  conflictText,
  type Invited,
  KIND_LABEL,
  parsePeople,
} from "../_lib/schema";

export interface MeetingFormProps {
  /** The signed-in person: always a required participant. */
  me: Option;
  people: Option[];
  brands: Option[];
  opportunities: Option[];
  /** Starting values by field name; `id` when changing a meeting. */
  initial: Record<string, string>;
  googleConnected: boolean;
}

/**
 * Book or change a meeting (docs/02 F16). Who is busy is checked when the
 * form is sent and shown here before anything is saved; it can then be saved
 * anyway with a reason. A clash the reader may not see says "busy" and the
 * time only. The selects are keyed by their value: React resets a form after its
 * action, and an unkeyed select would fall back to its first option. The
 * "Required" boxes are made anew after each answer for the same reason: the
 * reset would tick them again without changing what is sent.
 */
export function MeetingForm({
  me,
  people,
  brands,
  opportunities,
  initial,
  googleConnected,
}: MeetingFormProps) {
  const [state, action, pending] = useActionState<MeetingFormState, FormData>(
    keepTyped(saveMeeting),
    {},
  );
  const v = state.values ?? initial;
  const f = state.fields ?? {};
  const [invited, setInvited] = useState<Invited[]>(() =>
    parsePeople(initial.people).filter((p) => p.id !== me.id),
  );
  const [answered, setAnswered] = useState({ state, round: 0 });
  if (answered.state !== state)
    setAnswered({ state, round: answered.round + 1 });
  const names = new Map([...people, me].map((p) => [p.id, p.label]));
  const free = people.filter(
    (p) => p.id !== me.id && !invited.some((i) => i.id === p.id),
  );
  const conflicts = state.conflicts ?? [];
  const editing = Boolean(initial.id);

  return (
    <form
      action={action}
      className="flex max-w-2xl flex-col gap-4"
      aria-label={editing ? "Change meeting" : "New meeting"}
    >
      <input type="hidden" name="id" value={initial.id ?? ""} />
      <input type="hidden" name="project_id" value={initial.project_id ?? ""} />
      <input
        type="hidden"
        name="people"
        value={JSON.stringify([{ id: me.id, required: true }, ...invited])}
      />
      <Field id="meeting-title" label="Title" error={f.title}>
        <input
          id="meeting-title"
          name="title"
          defaultValue={v.title ?? ""}
          required
          maxLength={200}
          className={INPUT}
        />
      </Field>
      <Field id="meeting-kind" label="Kind" error={f.kind}>
        <select
          key={v.kind ?? "internal"}
          id="meeting-kind"
          name="kind"
          defaultValue={v.kind ?? "internal"}
          className={INPUT}
        >
          {ENUM_VALUES.meeting_kind.map((kind) => (
            <option key={kind} value={kind}>
              {KIND_LABEL[kind]}
            </option>
          ))}
        </select>
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          id="meeting-starts"
          label="Starts"
          error={f.starts}
          hint="India time."
        >
          <input
            id="meeting-starts"
            name="starts"
            type="datetime-local"
            defaultValue={v.starts ?? ""}
            required
            className={INPUT}
          />
        </Field>
        <Field id="meeting-ends" label="Ends" error={f.ends} hint="India time.">
          <input
            id="meeting-ends"
            name="ends"
            type="datetime-local"
            defaultValue={v.ends ?? ""}
            required
            className={INPUT}
          />
        </Field>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-sm font-medium">People</legend>
        <ul className="flex flex-col gap-1 text-sm">
          <li>{me.label} (organiser)</li>
          {invited.map((p) => {
            const name = names.get(p.id) ?? "Someone";
            return (
              <li key={p.id} className="flex flex-wrap items-center gap-3">
                <span className="min-w-40">{name}</span>
                <label className="flex items-center gap-1.5">
                  <input
                    key={answered.round}
                    type="checkbox"
                    checked={p.required}
                    onChange={(e) =>
                      setInvited((list) =>
                        list.map((x) =>
                          x.id === p.id
                            ? { ...x, required: e.target.checked }
                            : x,
                        ),
                      )
                    }
                    aria-label={`${name} is required`}
                  />
                  Required
                </label>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove ${name}`}
                  onClick={() =>
                    setInvited((list) => list.filter((x) => x.id !== p.id))
                  }
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            );
          })}
        </ul>
        <Field
          id="meeting-add"
          label="Add a person"
          hint={
            googleConnected
              ? "Required people are checked for other meetings at this time, and for the next 14 days against their Google Calendar. More than 90 days ahead, a clash with a meeting you can't see is not shown here."
              : "Required people are checked for other meetings at this time. More than 90 days ahead, a clash with a meeting you can't see is not shown here."
          }
        >
          <select
            id="meeting-add"
            value=""
            onChange={(e) => {
              const id = e.target.value;
              if (id) setInvited((list) => [...list, { id, required: true }]);
            }}
            className={INPUT}
          >
            <option value="">Choose a person</option>
            {free.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
      </fieldset>
      <Field
        id="meeting-guests"
        label="Guests outside the company (optional)"
        error={f.guests}
        hint={
          googleConnected
            ? "One email per line. Google Calendar sends them the invitation."
            : "One email per line. Google Calendar is not connected, so they get no invitation from here."
        }
      >
        <textarea
          id="meeting-guests"
          name="guests"
          defaultValue={v.guests ?? ""}
          rows={2}
          className={INPUT}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="meeting-brand" label="Brand" error={f.brand_id}>
          <select
            key={v.brand_id ?? ""}
            id="meeting-brand"
            name="brand_id"
            defaultValue={v.brand_id ?? ""}
            className={INPUT}
          >
            <option value="">No brand</option>
            {brands.map((b) => (
              <option key={b.id} value={b.id}>
                {b.label}
              </option>
            ))}
          </select>
        </Field>
        {opportunities.length > 0 ? (
          <Field
            id="meeting-opportunity"
            label="Opportunity"
            error={f.opportunity_id}
          >
            <select
              key={v.opportunity_id ?? ""}
              id="meeting-opportunity"
              name="opportunity_id"
              defaultValue={v.opportunity_id ?? ""}
              className={INPUT}
            >
              <option value="">No opportunity</option>
              {opportunities.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <input
            type="hidden"
            name="opportunity_id"
            value={initial.opportunity_id ?? ""}
          />
        )}
      </div>
      <Field
        id="meeting-location"
        label="Location (optional)"
        error={f.location}
      >
        <input
          id="meeting-location"
          name="location"
          defaultValue={v.location ?? ""}
          maxLength={300}
          className={INPUT}
        />
      </Field>
      <Field
        id="meeting-agenda"
        label="Agenda (optional)"
        error={f.agenda}
        hint="Kept in the panel when a guest is invited: guests do not get it."
      >
        <textarea
          id="meeting-agenda"
          name="agenda"
          defaultValue={v.agenda ?? ""}
          rows={4}
          maxLength={4000}
          className={INPUT}
        />
      </Field>
      {conflicts.length > 0 ? (
        <section
          role="alert"
          aria-labelledby="meeting-conflicts"
          className="border-status-attention/40 flex flex-col gap-3 rounded-lg border p-4"
        >
          <h2
            id="meeting-conflicts"
            className="flex items-center gap-2 text-sm font-semibold"
          >
            <TriangleAlert
              aria-hidden="true"
              className="text-status-attention size-4"
            />
            Not saved yet: someone is busy at this time
          </h2>
          <ul className="list-disc pl-5 text-sm">
            {conflicts.map((c, i) => (
              <li key={`${c.person_id}-${c.busy_from}-${i}`}>
                {conflictText(c, names.get(c.person_id) ?? "Someone")}
              </li>
            ))}
          </ul>
          <Field
            id="meeting-reason"
            label="Reason to save it anyway"
            error={f.conflict_reason}
            hint="Or change the time or the people above."
          >
            <input
              id="meeting-reason"
              name="conflict_reason"
              defaultValue={v.conflict_reason ?? ""}
              maxLength={500}
              className={INPUT}
            />
          </Field>
        </section>
      ) : null}
      {state.error || Object.keys(f).length > 0 ? (
        <p role="alert" className="text-status-critical text-sm">
          {state.error ?? "Not saved. Check the marked fields."}
        </p>
      ) : null}
      <Button type="submit" disabled={pending} className="self-start">
        {pending
          ? "Checking"
          : conflicts.length > 0
            ? "Save anyway"
            : editing
              ? "Save changes"
              : "Book meeting"}
      </Button>
    </form>
  );
}
