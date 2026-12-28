"use client";

import { type ReactNode, useActionState, useState } from "react";
import {
  FilledNotice,
  useFilled,
  useFilledAction,
} from "@/app/(app)/people/_components/Filled";
import { Field } from "@/app/(app)/tasks/_components/BlockerForms";
import { INPUT } from "@/app/(app)/tasks/_components/fieldStyle";
import { useSaidAction } from "@/app/(app)/people/_components/useSaidAction";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { keepTyped } from "@/lib/keep-typed";
import {
  addCandidate,
  askInterview,
  cancelInterview,
  decideRequisition,
  dropInterview,
  type HiringFormState,
  moveCandidate,
  moveRequisition,
  raiseRequisition,
  saveCandidate,
  saveRequisition,
  sendFeedback,
} from "../actions";
import {
  moveNeeds,
  type Place,
  RECOMMENDATION_LABEL,
  RECOMMENDATIONS,
  REQUISITION_MOVES,
  type RequisitionStatus,
  type Stage,
} from "../_lib/model";
import type { CandidateFields } from "../_lib/schema";

const FORM = "flex max-w-xl flex-col gap-4";
/** Two fields side by side where each gets 200 px: these forms also stand in the narrow column of a page. */
const PAIR =
  "grid grid-cols-[repeat(auto-fit,minmax(min(100%,200px),1fr))] gap-4";
const PRIVATE = "Never write salary, bank, PAN or Aadhaar details here.";

export function Message({ state }: { state: HiringFormState }) {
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

const text = (value: unknown) =>
  value === null || value === undefined ? "" : String(value);

// ------------------------------------------------------------- requisitions

export interface RequisitionStart {
  department_id: string;
  role_title: string;
  skills: string | null;
  urgency: string;
  reason: string | null;
}

function RequisitionFields({
  prefix,
  start,
  state,
  departments,
  approved = false,
}: {
  prefix: string;
  start: RequisitionStart;
  state: HiringFormState;
  departments: Place[];
  /** Once approved, only the skills and the urgency change. */
  approved?: boolean;
}) {
  const v = state.values;
  const f = state.fields ?? {};
  return (
    <>
      {approved ? null : (
        <div className={PAIR}>
          <Field
            id={`${prefix}-department`}
            label="Department"
            error={f.department_id}
          >
            <FormSelect
              id={`${prefix}-department`}
              name="department_id"
              required
              defaultValue={v?.department_id ?? start.department_id}
              className={INPUT}
            >
              <option value="">Choose the department</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </FormSelect>
          </Field>
          <Field id={`${prefix}-role`} label="Role" error={f.role_title}>
            <input
              id={`${prefix}-role`}
              name="role_title"
              required
              maxLength={120}
              autoComplete="off"
              defaultValue={v?.role_title ?? start.role_title}
              className={INPUT}
            />
          </Field>
        </div>
      )}
      <Field
        id={`${prefix}-skills`}
        label="Skills needed"
        error={f.skills}
        hint={approved ? undefined : "What they must be able to do."}
      >
        <textarea
          id={`${prefix}-skills`}
          name="skills"
          rows={2}
          maxLength={500}
          defaultValue={v?.skills ?? text(start.skills)}
          className={INPUT}
        />
      </Field>
      <Field id={`${prefix}-urgency`} label="Urgency" error={f.urgency}>
        <FormSelect
          id={`${prefix}-urgency`}
          name="urgency"
          defaultValue={v?.urgency ?? start.urgency}
          className={INPUT}
        >
          {ENUM_VALUES.priority.map((value) => (
            <option key={value} value={value}>
              {enumLabel("priority", value)}
            </option>
          ))}
        </FormSelect>
      </Field>
      {approved ? null : (
        <Field
          id={`${prefix}-reason`}
          label="Why this hire is needed"
          error={f.reason}
          hint="Talent and HR read this too: name no one, and no salary."
        >
          <textarea
            id={`${prefix}-reason`}
            name="reason"
            rows={3}
            maxLength={1000}
            defaultValue={v?.reason ?? text(start.reason)}
            className={INPUT}
          />
        </Field>
      )}
    </>
  );
}

export function RaiseRequisitionForm({
  start,
  departments,
}: {
  start: RequisitionStart;
  departments: Place[];
}) {
  const [state, action, pending] = useActionState(
    keepTyped(raiseRequisition, "once"),
    {},
  );
  return (
    <form action={action} className={FORM} aria-label="Raise a requisition">
      <RequisitionFields
        prefix="raise"
        start={start}
        state={state}
        departments={departments}
      />
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Send for approval"}
        </Button>
      </div>
    </form>
  );
}

export function EditRequisitionForm({
  id,
  current,
  departments,
  approved,
}: {
  id: string;
  current: RequisitionStart;
  departments: Place[];
  approved: boolean;
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(saveRequisition, filled);
  return (
    <form action={action} className={FORM} aria-label="Edit the requisition">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={JSON.stringify(filled.start)} />
      <input type="hidden" name="approved" value={approved ? "yes" : "no"} />
      <div key={filled.round} className="flex flex-col gap-4">
        <RequisitionFields
          prefix="edit"
          start={filled.start}
          state={state}
          departments={departments}
          approved={approved}
        />
      </div>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save the requisition"}
        </Button>
      </div>
    </form>
  );
}

/** The Founder or the Business Head decides the version they read: a changed one is refused. */
export function DecideForm({
  id,
  version,
  about,
}: {
  id: string;
  version: string;
  about: string;
}) {
  const filled = useFilled({ version });
  const [state, action, pending] = useFilledAction(decideRequisition, filled);
  return (
    <form action={action} className={FORM} aria-label={`Decide ${about}`}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={filled.start.version} />
      <Field
        id="decide-note"
        label="Note (needed to decline)"
        error={state.fields?.note}
        hint="Whoever raised it, Talent and HR read it."
      >
        <textarea
          key={filled.round}
          id="decide-note"
          name="note"
          rows={2}
          maxLength={500}
          defaultValue={state.values?.note ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div className="flex flex-wrap gap-2">
        <Button
          type="submit"
          name="to"
          value="approve"
          disabled={pending}
          aria-label={`Approve, ${about}`}
        >
          Approve
        </Button>
        <Button
          type="submit"
          name="to"
          value="decline"
          variant="outline"
          disabled={pending}
          aria-label={`Decline, ${about}`}
        >
          Decline
        </Button>
      </div>
    </form>
  );
}

const STATUS_BUTTON: Readonly<Record<RequisitionStatus, string>> = {
  draft: "",
  approved: "",
  open: "Open",
  on_hold: "Put on hold",
  filled: "Mark filled",
  cancelled: "Cancel",
};

/** Talent and the Business Head move an approved one; whoever raised a draft takes it back. */
export function RequisitionStatusForm({
  id,
  status,
  about,
}: {
  id: string;
  status: RequisitionStatus;
  about: string;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(moveRequisition, "harmless"),
    {},
  );
  const moves: readonly RequisitionStatus[] =
    status === "draft" ? ["cancelled"] : REQUISITION_MOVES[status];
  if (moves.length === 0) return null;
  const label = (to: RequisitionStatus) =>
    status === "draft"
      ? "Withdraw"
      : status === "filled"
        ? "Open again"
        : STATUS_BUTTON[to];
  return (
    <form action={action} className={FORM} aria-label={`Move ${about}`}>
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={status} />
      {status === "draft" || status === "filled" ? null : (
        <Field
          id="status-note"
          label="Reason (needed to put on hold or cancel)"
          error={state.fields?.note}
        >
          <input
            id="status-note"
            name="note"
            maxLength={500}
            autoComplete="off"
            defaultValue={state.values?.note ?? ""}
            className={INPUT}
          />
        </Field>
      )}
      <Message state={state} />
      <div className="flex flex-wrap gap-2">
        {moves.map((to, i) => (
          <Button
            key={to}
            type="submit"
            name="to"
            value={to}
            size="sm"
            variant={i === 0 && status !== "draft" ? "default" : "outline"}
            disabled={pending}
            aria-label={`${label(to)}, ${about}`}
          >
            {label(to)}
          </Button>
        ))}
      </div>
    </form>
  );
}

// --------------------------------------------------------------- candidates

function CandidateFieldset({
  prefix,
  start,
  state,
  recruiters,
  hidesEmail,
}: {
  prefix: string;
  start: CandidateFields;
  state: HiringFormState;
  recruiters: Place[];
  /** The hiring Team Lead writes the email of someone they refer, and does not read it back. */
  hidesEmail: boolean;
}) {
  const v = state.values;
  const f = state.fields ?? {};
  return (
    <>
      <div className={PAIR}>
        <Field id={`${prefix}-name`} label="Name" error={f.name}>
          <input
            id={`${prefix}-name`}
            name="name"
            required
            maxLength={120}
            autoComplete="off"
            defaultValue={v?.name ?? start.name}
            className={INPUT}
          />
        </Field>
        <Field
          id={`${prefix}-email`}
          label="Email"
          error={f.email}
          hint={
            hidesEmail
              ? "Talent and HR read it. You will not see it again here."
              : undefined
          }
        >
          <input
            id={`${prefix}-email`}
            name="email"
            type="email"
            maxLength={254}
            autoComplete="off"
            defaultValue={v?.email ?? text(start.email)}
            className={INPUT}
          />
        </Field>
        <Field
          id={`${prefix}-source`}
          label="Where they come from"
          error={f.source}
          hint="For example LinkedIn, or a referral."
        >
          <input
            id={`${prefix}-source`}
            name="source"
            maxLength={200}
            autoComplete="off"
            defaultValue={v?.source ?? text(start.source)}
            className={INPUT}
          />
        </Field>
        <Field id={`${prefix}-owner`} label="Recruiter" error={f.owner_id}>
          <FormSelect
            id={`${prefix}-owner`}
            name="owner_id"
            defaultValue={v?.owner_id ?? text(start.owner_id)}
            className={INPUT}
          >
            <option value="">Not chosen</option>
            {recruiters.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </FormSelect>
        </Field>
      </div>
      <Field
        id={`${prefix}-consent`}
        label="Agreed on"
        error={f.consent_on}
        hint="The day they agreed that we keep their details for this. Needed before the hiring manager sees them as submitted. Details of people we do not hire are cleared 12 months after closing."
      >
        <input
          id={`${prefix}-consent`}
          name="consent_on"
          type="date"
          defaultValue={v?.consent_on ?? text(start.consent_on)}
          className={INPUT}
        />
      </Field>
    </>
  );
}

export function AddCandidateForm({
  requisitionId,
  recruiters,
  me,
  hidesEmail,
}: {
  requisitionId: string;
  recruiters: Place[];
  /** The recruiter to start with, when the person is one. */
  me: string | null;
  hidesEmail: boolean;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(addCandidate, "once"),
    {},
  );
  return (
    <form action={action} className={FORM} aria-label="Add a candidate">
      <input type="hidden" name="id" value={requisitionId} />
      <CandidateFieldset
        prefix="add"
        start={{
          name: "",
          email: null,
          source: null,
          owner_id: me,
          consent_on: null,
        }}
        state={state}
        recruiters={recruiters}
        hidesEmail={hidesEmail}
      />
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Adding" : "Add candidate"}
        </Button>
      </div>
    </form>
  );
}

export function EditCandidateForm({
  id,
  current,
  recruiters,
}: {
  id: string;
  current: CandidateFields;
  recruiters: Place[];
}) {
  const filled = useFilled(current);
  const [state, action, pending] = useFilledAction(saveCandidate, filled);
  return (
    <form action={action} className={FORM} aria-label="Edit the details">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="was" value={JSON.stringify(filled.start)} />
      <div key={filled.round} className="flex flex-col gap-4">
        <CandidateFieldset
          prefix="edit"
          start={filled.start}
          state={state}
          recruiters={recruiters}
          hidesEmail={false}
        />
      </div>
      <Message state={state} />
      <FilledNotice filled={filled} state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Save the details"}
        </Button>
      </div>
    </form>
  );
}

/**
 * One step for a candidate. The page makes it anew when the stage changes
 * (key), so it always sends the stage the person reads above it.
 */
export function MoveCandidateForm({
  id,
  stage,
  moves,
}: {
  id: string;
  stage: Stage;
  moves: readonly Stage[];
}) {
  const [state, action, pending] = useActionState(
    keepTyped(moveCandidate, "harmless"),
    {},
  );
  const [to, setTo] = useState<Stage | "">("");
  const needs = to === "" ? null : moveNeeds(stage, to);
  const f = state.fields ?? {};
  const v = state.values;
  return (
    <form action={action} className={FORM} aria-label="Move the candidate">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={stage} />
      <Field id="move-to" label="Move to" error={f.to}>
        <FormSelect
          id="move-to"
          name="to"
          required
          defaultValue={v?.to ?? ""}
          onChange={(e) => setTo(e.target.value as Stage | "")}
          className={INPUT}
        >
          <option value="">Choose the next step</option>
          {moves.map((m) => (
            <option key={m} value={m}>
              {enumLabel("candidate_stage", m)}
            </option>
          ))}
        </FormSelect>
      </Field>
      {needs?.day ? (
        <Field id="move-day" label={needs.day.label} error={f.day}>
          <input
            id="move-day"
            name="day"
            type="date"
            required={needs.day.required}
            defaultValue={v?.day ?? ""}
            className={INPUT}
          />
        </Field>
      ) : null}
      {needs ? (
        <Field
          id="move-note"
          label={needs.why ? "Why" : "Note (optional)"}
          error={f.note}
          hint={`Everyone who sees this candidate reads it. ${PRIVATE}`}
        >
          <textarea
            id="move-note"
            name="note"
            rows={2}
            required={needs.why}
            maxLength={500}
            defaultValue={v?.note ?? ""}
            className={INPUT}
          />
        </Field>
      ) : null}
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending || to === ""}>
          {pending ? "Moving" : "Move"}
        </Button>
      </div>
    </form>
  );
}

/**
 * A step that asks for nothing, from a list. It sends the stage the row shows,
 * so a candidate somebody moved meanwhile is not moved again. What was done is
 * said without the name: the line is kept in the browser for a moment.
 */
export function MoveNextButton({
  id,
  name,
  stage,
  to,
}: {
  id: string;
  name: string;
  stage: Stage;
  to: Stage;
}) {
  const label = enumLabel("candidate_stage", to);
  const [state, action, pending] = useSaidAction(
    moveCandidate,
    () => `The candidate is moved to ${label}.`,
  );
  return (
    <form action={action} className="flex flex-col items-start gap-1">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={stage} />
      <Button
        type="submit"
        name="to"
        value={to}
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Move to ${label}, ${name}`}
      >
        Move to {label}
      </Button>
      <Message state={state} />
    </form>
  );
}

// --------------------------------------------------------------- interviews

export function AskInterviewForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(
    keepTyped(askInterview, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      className={FORM}
      aria-label="Ask for another interview"
    >
      <input type="hidden" name="id" value={id} />
      <Field id="ask-day" label="Hold it by" error={state.fields?.day}>
        <input
          id="ask-day"
          name="day"
          type="date"
          required
          defaultValue={state.values?.day ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Asking" : "Ask for another interview"}
        </Button>
      </div>
    </form>
  );
}

export function DropInterviewButton({ id }: { id: string }) {
  const [state, action, pending] = useActionState(
    keepTyped(dropInterview, "harmless"),
    {},
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <Button type="submit" size="sm" variant="outline" disabled={pending}>
        No longer needed
      </Button>
      <Message state={state} />
    </form>
  );
}

export function CancelInterviewButton({
  id,
  version,
  about,
}: {
  id: string;
  version: string;
  about: string;
}) {
  const [state, action, pending] = useActionState(
    keepTyped(cancelInterview, "harmless"),
    {},
  );
  return (
    <form action={action} className="flex flex-wrap items-center gap-2">
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="version" value={version} />
      <Button
        type="submit"
        size="sm"
        variant="outline"
        disabled={pending}
        aria-label={`Call it off, ${about}`}
      >
        Call it off
      </Button>
      <Message state={state} />
    </form>
  );
}

export function FeedbackForm({ id }: { id: string }) {
  const [state, action, pending] = useActionState(
    keepTyped(sendFeedback, "harmless"),
    {},
  );
  const f = state.fields ?? {};
  const v = state.values;
  return (
    <form action={action} className={FORM} aria-label="Your feedback">
      <input type="hidden" name="id" value={id} />
      <Field
        id={`feedback-rec-${id}`}
        label="Recommendation"
        error={f.recommendation}
      >
        <FormSelect
          id={`feedback-rec-${id}`}
          name="recommendation"
          required
          defaultValue={v?.recommendation ?? ""}
          className={INPUT}
        >
          <option value="">Choose</option>
          {RECOMMENDATIONS.map((r) => (
            <option key={r} value={r}>
              {RECOMMENDATION_LABEL[r]}
            </option>
          ))}
        </FormSelect>
      </Field>
      <Field
        id={`feedback-notes-${id}`}
        label="What you saw"
        error={f.notes}
        hint={`Everyone who sees this candidate reads it. It does not change once sent, and the other interviewers' feedback opens then. ${PRIVATE}`}
      >
        <textarea
          id={`feedback-notes-${id}`}
          name="notes"
          rows={4}
          required
          maxLength={2000}
          defaultValue={v?.notes ?? ""}
          className={INPUT}
        />
      </Field>
      <Message state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Sending" : "Send feedback"}
        </Button>
      </div>
    </form>
  );
}

/** A form that is not always needed, folded away without losing what was typed. */
export function Fold({
  label,
  open = false,
  children,
}: {
  label: string;
  open?: boolean;
  children: ReactNode;
}) {
  return (
    <details open={open}>
      <summary className="text-link w-fit cursor-pointer text-sm font-medium underline-offset-4 hover:underline">
        {label}
      </summary>
      <div className="pt-3">{children}</div>
    </details>
  );
}
