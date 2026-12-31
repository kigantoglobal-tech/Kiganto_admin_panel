"use client";

import { useRouter } from "next/navigation";
import { useActionState, useState } from "react";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { useSaidAction } from "./useSaidAction";
import { useAnswerRound } from "@/components/forms/useAnswerRound";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { answerOr, asMessage, keepTyped } from "@/lib/keep-typed";
import {
  acknowledgePolicy,
  askHr,
  askLeave,
  assignPolicy,
  giveRequestToHr,
  moveHrRequest,
  moveLeave,
  type PeopleFormState,
  saveCapacity,
  savePerson,
  savePrivate,
} from "../actions";
import type { PrivateDetails } from "../_lib/data";
import { LEAVE_KINDS, LEAVE_LABEL, type Place, WEEKDAYS } from "../_lib/model";
import type { PersonFields } from "../_lib/schema";
import { FilledNotice, useFilled, useFilledAction } from "./Filled";
import { tickJoinerItem } from "./JoinerSetupPanel.actions";

const FORM = "flex max-w-xl flex-col gap-4";

function Message({ state }: { state: PeopleFormState }) {
  if (state.error)
    return (
      <p role="alert" className="text-status-critical text-sm">
        {state.error}
      </p>
    );
  if (state.saved)
    return (
      <p role="status" className="text-status-ok text-sm">
        {state.message ?? "Saved."}
      </p>
    );
  return null;
}

// -------------------------------------------------------------------- leave

export function AskLeaveForm() {
  const [state, action, pending] = useActionState(
    keepTyped(askLeave, "once"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form action={action} className={FORM} aria-label="Ask for leave">
      <Field id="leave-kind" label="Kind of leave" error={f.kind}>
        <FormSelect
          id="leave-kind"
          name="kind"
          required
          defaultValue={v.kind ?? ""}
          className={INPUT}
        >
          <option value="">Choose the kind</option>
          {LEAVE_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {LEAVE_LABEL[kind]}
            </option>
          ))}
        </FormSelect>
      </Field>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
        <Field id="leave-from" label="First day" error={f.from_date}>
          <input
            id="leave-from"
            name="from_date"
            type="date"
            required
            defaultValue={v.from_date ?? ""}
            className={INPUT}
          />
        </Field>
        <Field id="leave-to" label="Last day" error={f.to_date}>
          <input
            id="leave-to"
            name="to_date"
            type="date"
            required
            defaultValue={v.to_date ?? ""}
            className={INPUT}
          />
        </Field>
      </div>
      <Field
        id="leave-reason"
        label="Reason (optional)"
        error={f.reason}
        hint="Your managers, HR, the Business Head and the Founder read it. Your team sees only that you are away."
      >
        <textarea
          id="leave-reason"
          name="reason"
          rows={2}
          maxLength={500}
          defaultValue={v.reason ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Ask for leave"}
        </Button>
      </div>
    </form>
  );
}

/** Buttons that move a request on, each one naming whose it is. */
const MOVED: Readonly<Record<string, string>> = {
  approved: "Approved",
  declined: "Declined",
  cancelled: "Withdrawn",
  in_progress: "Started",
  resolved: "Marked answered",
};

function MoveButtons({
  action: move,
  id,
  seen,
  moves,
  about,
}: {
  action: typeof moveLeave;
  id: string;
  seen: string;
  moves: readonly { to: string; label: string; primary?: boolean }[];
  about: string;
}) {
  const [state, action, pending] = useSaidAction(
    move,
    (data) =>
      `${MOVED[String(data.get("to"))] ?? "Saved"}: ${about.replace(/^request of /, "the request of ")}.`,
  );
  return (
    <form
      action={action}
      className="flex flex-wrap items-center gap-2"
      aria-label={`Move ${about}`}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="seen" value={seen} />
      {moves.map((m) => (
        <Button
          key={m.to}
          type="submit"
          name="to"
          value={m.to}
          size="sm"
          variant={m.primary ? "default" : "outline"}
          disabled={pending}
          aria-label={`${m.label}, ${about}`}
        >
          {m.label}
        </Button>
      ))}
      <Message state={state} />
    </form>
  );
}

export function LeaveButtons({
  id,
  seen,
  about,
  decide,
  cancel,
}: {
  id: string;
  seen: string;
  about: string;
  decide: boolean;
  cancel: "Withdraw" | "Cancel leave" | null;
}) {
  const moves = [
    ...(decide
      ? [
          { to: "approved", label: "Approve", primary: true },
          { to: "declined", label: "Decline" },
        ]
      : []),
    ...(cancel ? [{ to: "cancelled", label: cancel }] : []),
  ];
  return moves.length === 0 ? null : (
    <MoveButtons
      action={moveLeave}
      id={id}
      seen={seen}
      moves={moves}
      about={about}
    />
  );
}

// -------------------------------------------------------------- HR requests

/**
 * founder: whether a request can go to the Founder alone (user decision,
 * 2026-12-27). "no": the Founder and the Business Head, who are not offered it;
 * "nobody": no Founder can sign in, or it could not be asked.
 */
export function AskHrForm({ founder }: { founder: "yes" | "no" | "nobody" }) {
  const [state, action, pending] = useActionState(keepTyped(askHr, "once"), {});
  const [readers, setReaders] = useState<"hr" | "founder">(
    state.values?.readers === "founder" ? "founder" : "hr",
  );
  // Chosen once, it stays chosen: without a Founder the server refuses it.
  const alone = founder !== "no" && readers === "founder";
  const round = useAnswerRound(state);
  return (
    <form action={action} className={FORM} aria-label="Ask HR">
      {/* What the form says. The radio sends what it shows; the server takes
          the request only when the two are the same. */}
      <input type="hidden" name="readers" value={alone ? "founder" : "hr"} />
      {founder === "no" ? (
        <input type="hidden" name="readers_shown" value="hr" />
      ) : (
        <fieldset className="flex flex-col gap-2 text-sm">
          <legend className="mb-2 font-medium">Who reads it?</legend>
          <label className="flex items-start gap-2">
            <input
              key={round}
              type="radio"
              name="readers_shown"
              value="hr"
              checked={!alone}
              onChange={() => setReaders("hr")}
              className="mt-1"
            />
            <span>HR, the Business Head and the Founder read it.</span>
          </label>
          <label className="flex items-start gap-2">
            <input
              key={round}
              type="radio"
              name="readers_shown"
              value="founder"
              checked={alone}
              disabled={founder === "nobody"}
              onChange={() => setReaders("founder")}
              className="mt-1"
            />
            <span>
              This is about the Business Head. Only the Founder will read it.
            </span>
          </label>
          <p className="text-muted-foreground">
            {founder === "nobody"
              ? "It cannot go to the Founder alone now: no Founder can sign in. It would be read by nobody."
              : "This cannot be changed after you send it. The Founder may give it to HR later, and you are told if that happens."}
          </p>
          {state.fields?.readers ? (
            <p role="alert" className="text-status-critical">
              {state.fields.readers}
            </p>
          ) : null}
        </fieldset>
      )}
      <Field
        id="hr-summary"
        label="What do you need?"
        error={state.fields?.summary}
        hint={`${alone ? "Only the Founder reads this" : "HR, the Business Head and the Founder read this"}. Never write salary, bank, PAN or Aadhaar details.`}
      >
        <textarea
          id="hr-summary"
          name="summary"
          rows={3}
          required
          maxLength={1000}
          defaultValue={state.values?.summary ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : alone ? "Send to the Founder" : "Send to HR"}
        </Button>
      </div>
    </form>
  );
}

/** The Founder, on a request that only the Founder reads. */
export function GiveToHrForm({
  id,
  seen,
  about,
}: {
  id: string;
  seen: string;
  about: string;
}) {
  const [state, action, pending] = useSaidAction(
    giveRequestToHr,
    () => `HR has it now: ${about.replace(/^request of /, "the request of ")}.`,
  );
  return (
    <details>
      <summary
        className="text-link cursor-pointer underline-offset-4 hover:underline"
        aria-label={`Give it to HR, ${about}`}
      >
        Give it to HR
      </summary>
      <form
        action={action}
        className="mt-2 flex max-w-prose flex-col gap-3"
        aria-label={`Give it to HR, ${about}`}
      >
        <p className="text-status-critical">
          HR and the Business Head can read all of it from then on. This cannot
          be taken back, and the person is told.
        </p>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="seen" value={seen} />
        <label className="flex items-start gap-2">
          <input
            type="checkbox"
            name="sure"
            value="yes"
            defaultChecked={state.values?.sure === "yes"}
            required
            className="mt-1"
          />
          <span>I want HR and the Business Head to read it.</span>
        </label>
        <Message state={state} />
        <div>
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? "Giving it to HR" : "Give it to HR now"}
          </Button>
        </div>
      </form>
    </details>
  );
}

export function HrRequestButtons({
  id,
  seen,
  about,
  status,
  mine,
}: {
  id: string;
  seen: string;
  about: string;
  status: string;
  mine: boolean;
}) {
  const moves = mine
    ? [{ to: "cancelled", label: "Withdraw" }]
    : [
        ...(status === "open" ? [{ to: "in_progress", label: "Start" }] : []),
        { to: "resolved", label: "Mark answered", primary: true },
      ];
  return (
    <MoveButtons
      action={moveHrRequest}
      id={id}
      seen={seen}
      moves={moves}
      about={about}
    />
  );
}

// ----------------------------------------------------------------- policies

export function AcknowledgeButton({
  id,
  policy,
}: {
  id: string;
  policy: string;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(acknowledgePolicy, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      className="flex flex-wrap items-center gap-2"
      aria-label={`Acknowledge ${policy}`}
    >
      <input type="hidden" name="id" value={id} />
      <Button
        type="submit"
        size="sm"
        disabled={pending}
        aria-label={`I have read it: ${policy}`}
      >
        I have read it
      </Button>
      <Message state={state} />
    </form>
  );
}

export function AssignPolicyForm({
  known,
  departments,
  people,
}: {
  known: string[];
  departments: Place[];
  people: Place[];
}) {
  const [state, action, pending] = useActionState(
    keepTyped(assignPolicy, "harmless"),
    {},
  );
  const v = state.values ?? {};
  const f = state.fields ?? {};
  return (
    <form action={action} className={FORM} aria-label="Assign a policy">
      <Field
        id="policy-name"
        label="Policy or training"
        error={f.policy}
        hint="For a new version use a new name, such as Leave policy 2027: people who already have a name are skipped."
      >
        <input
          id="policy-name"
          name="policy"
          list="policy-known"
          required
          maxLength={200}
          autoComplete="off"
          defaultValue={v.policy ?? ""}
          className={INPUT}
        />
      </Field>
      <datalist id="policy-known">
        {known.map((name) => (
          <option key={name} value={name} />
        ))}
      </datalist>
      <Field id="policy-who" label="Who it is for" error={f.who}>
        <FormSelect
          id="policy-who"
          name="who"
          defaultValue={v.who ?? "everyone"}
          className={INPUT}
        >
          <option value="everyone">Everyone</option>
          <optgroup label="A department">
            {departments.map((d) => (
              <option key={d.id} value={`department:${d.id}`}>
                {d.name}
              </option>
            ))}
          </optgroup>
          <optgroup label="One person">
            {people.map((p) => (
              <option key={p.id} value={`person:${p.id}`}>
                {p.name}
              </option>
            ))}
          </optgroup>
        </FormSelect>
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Assigning" : "Assign"}
        </Button>
      </div>
    </form>
  );
}

// ------------------------------------------------------------------- person

/** What HR's form is filled from; null where nothing is recorded. */
export type PersonStart = {
  [K in keyof PersonFields]: PersonFields[K] | null;
};

const text = (value: unknown) =>
  value === null || value === undefined ? "" : String(value);

export function PersonForm({
  id,
  current,
  managers,
  writesUpdates = true,
}: {
  id: string;
  current: PersonStart;
  /** False for a role that writes no daily updates: then none is asked of them. */
  writesUpdates?: boolean;
  /** Null when HR does not set this person's manager (docs/04 §7). */
  managers: Place[] | null;
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(savePerson, filled);
  const { start } = filled;
  const v = state.values;
  const f = state.fields ?? {};
  const input = (
    name: keyof PersonFields,
    label: string,
    options: { type?: string; required?: boolean } = {},
  ) => (
    <Field id={`person-${name}`} label={label} error={f[name]}>
      <input
        id={`person-${name}`}
        name={name}
        type={options.type ?? "text"}
        required={options.required}
        autoComplete="off"
        defaultValue={v?.[name] ?? text(start[name])}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form action={action} className={FORM} aria-label="Edit the record">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={JSON.stringify(start)} />
      <div key={filled.round} className="flex flex-col gap-4">
        <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4">
          {input("full_name", "Full name", { required: true })}
          {input("display_name", "Display name")}
          {input("designation", "Designation")}
          {input("employee_code", "Employee code")}
          {input("work_phone", "Work phone", { type: "tel" })}
          {input("location", "Location")}
          <Field
            id="person-employment_type"
            label="Employment type"
            error={f.employment_type}
          >
            <FormSelect
              id="person-employment_type"
              name="employment_type"
              defaultValue={v?.employment_type ?? text(start.employment_type)}
              className={INPUT}
            >
              {start.employment_type === null ? (
                <option value="">Not recorded</option>
              ) : null}
              {ENUM_VALUES.employment_type.map((value) => (
                <option key={value} value={value}>
                  {enumLabel("employment_type", value)}
                </option>
              ))}
            </FormSelect>
          </Field>
          <Field
            id="person-employment_status"
            label="Status"
            error={f.employment_status}
          >
            <FormSelect
              id="person-employment_status"
              name="employment_status"
              defaultValue={
                v?.employment_status ?? text(start.employment_status)
              }
              className={INPUT}
            >
              {ENUM_VALUES.employment_status
                .filter((value) => value !== "exited")
                .map((value) => (
                  <option key={value} value={value}>
                    {enumLabel("employment_status", value)}
                  </option>
                ))}
            </FormSelect>
          </Field>
          {input("joined_on", "Joining date", { type: "date" })}
          {input("probation_ends_on", "Probation ends", { type: "date" })}
          {managers ? (
            <Field id="person-manager_id" label="Manager" error={f.manager_id}>
              <FormSelect
                id="person-manager_id"
                name="manager_id"
                defaultValue={v?.manager_id ?? text(start.manager_id)}
                className={INPUT}
              >
                <option value="">No manager</option>
                {managers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </FormSelect>
            </Field>
          ) : null}
          {input("capacity_points_per_week", "Capacity, points a week", {
            type: "number",
          })}
        </div>
        <fieldset className="flex flex-col gap-1">
          <legend className="text-sm font-medium">Working days</legend>
          <div className="flex flex-wrap gap-4">
            {WEEKDAYS.map((name, i) => (
              <label key={name} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  name={`day_${i + 1}`}
                  defaultChecked={
                    v
                      ? v[`day_${i + 1}`] === "on"
                      : (start.working_days?.includes(i + 1) ?? false)
                  }
                />
                {name}
              </label>
            ))}
          </div>
          {f.working_days ? (
            <p className="text-status-critical text-sm">{f.working_days}</p>
          ) : null}
        </fieldset>
        {writesUpdates ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="daily_update_required"
              defaultChecked={
                v
                  ? v.daily_update_required === "on"
                  : start.daily_update_required === true
              }
            />
            Must send a daily update
          </label>
        ) : (
          <p className="text-sm">This role writes no daily updates.</p>
        )}
      </div>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save the record"}
        </Button>
      </div>
    </form>
  );
}

/** A Team Lead plans the capacity of the people in their line. */
export function CapacityForm({
  id,
  current,
}: {
  id: string;
  current: { capacity_points_per_week: number | null };
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(saveCapacity, filled);
  return (
    <form action={action} className={FORM} aria-label="Set the capacity">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={JSON.stringify(filled.start)} />
      <Field
        id="capacity-points"
        label="Capacity, points a week"
        error={state.fields?.capacity_points_per_week}
      >
        <input
          key={filled.round}
          id="capacity-points"
          name="capacity_points_per_week"
          type="number"
          min={0}
          max={200}
          required
          defaultValue={
            state.values?.capacity_points_per_week ??
            text(filled.start.capacity_points_per_week)
          }
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save the capacity"}
        </Button>
      </div>
    </form>
  );
}

/** HR only (docs/04 §5): the page renders it for nobody else, and the database answers nobody else. */
export function PrivateForm({
  id,
  current,
  ownNote = null,
}: {
  id: string;
  current: PrivateDetails;
  /** On HR's own record: who ticks the documents, in place of the tick box. */
  ownNote?: string | null;
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(savePrivate, filled);
  const { start } = filled;
  const v = state.values;
  const input = (
    name: Exclude<keyof PrivateDetails, "documents_complete" | "version">,
    label: string,
    type = "text",
  ) => (
    <Field
      id={`private-${name}`}
      label={label}
      error={state.fields?.[name]}
      hint={start[name] === "" ? "Not recorded yet." : undefined}
    >
      <input
        id={`private-${name}`}
        name={name}
        type={type}
        autoComplete="off"
        defaultValue={v?.[name] ?? start[name]}
        className={INPUT}
      />
    </Field>
  );
  return (
    <form action={action} className={FORM} aria-label="Private details">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={start.version} />
      <div key={filled.round} className="flex flex-col gap-4">
        {input("personal_email", "Personal email", "email")}
        {input("personal_phone", "Personal phone", "tel")}
        {input("date_of_birth", "Date of birth", "date")}
        {input("emergency_contact", "Emergency contact, name and number")}
        {ownNote === null ? (
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              name="documents_complete"
              defaultChecked={
                v ? v.documents_complete === "on" : start.documents_complete
              }
            />
            All joining documents are received
          </label>
        ) : (
          <>
            {start.documents_complete ? (
              <input type="hidden" name="documents_complete" value="on" />
            ) : null}
            <p className="text-sm">
              Joining documents:{" "}
              {start.documents_complete ? "received" : "not all received yet"}.{" "}
              {ownNote}
            </p>
          </>
        )}
      </div>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save the private details"}
        </Button>
      </div>
    </form>
  );
}

/** One tick on the joiner checklist; the box shows what is stored. */
export function TickItem({
  id,
  item,
  done,
}: {
  id: string;
  item: string;
  done: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <input
        type="checkbox"
        checked={done}
        disabled={busy}
        aria-label={`${item}: ${done ? "done" : "not done"}`}
        onChange={async (e) => {
          setBusy(true);
          setError(null);
          const result = await answerOr(
            tickJoinerItem({ id, done: e.target.checked }),
            asMessage,
            "harmless",
          );
          setBusy(false);
          if (result.ok) router.refresh();
          else setError(result.message);
        }}
      />
      {error ? (
        <span role="alert" className="text-status-critical text-xs">
          {error}
        </span>
      ) : null}
    </>
  );
}
