import Link from "next/link";
import { MeetLink } from "@/app/(app)/calendar/_components/WeekAgenda";
import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel, ENUM_VALUES } from "@/lib/enums";
import { formatDateTime } from "@/lib/format";
import { ActionButton } from "../../_components/ActionButton";
import { CALLERS, peopleOptions, time, words } from "../../_components/fields";
import { personText } from "../../_components/Pipeline";
import { type FieldSpec, RecordForm } from "../../_components/RecordForm";
import type { Call, CallField, DealPage } from "../../_lib/data";
import type { Values } from "../../_lib/errors";
import { ANSWER, CALL_MINUTES, DEAL_CALL_KINDS } from "../../_lib/schema";
import {
  claimCall,
  type DealRef,
  draftCall,
  planCall,
  saveCall,
} from "../../actions";
import { Fact, Facts, Muted, Section } from "./parts";

/** An answer as text. Notes from an import may hold a list or a number. */
function answerText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(answerText).join(", ");
  return typeof value === "object" ? JSON.stringify(value) : String(value);
}

const label = (call: Call) => enumLabel("call_kind", call.kind);

function emptyFields(call: Call, form: CallField[]): string[] {
  return form
    .filter(({ key }) => answerText(call.notes?.[key]).trim() === "")
    .map((field) => field.label);
}

function callFields(
  call: Call,
  form: CallField[],
  people: DealPage["people"],
  names: DealPage["names"],
): FieldSpec[] {
  return [
    {
      name: "status",
      label: "What happened",
      type: "select",
      options: ENUM_VALUES.call_status.map((value) => ({
        value,
        label: enumLabel("call_status", value),
      })),
    },
    {
      name: "owner_id",
      label: "Taken by",
      type: "select",
      options: peopleOptions(people, CALLERS, "Unclaimed", {
        id: call.owner_id,
        names,
      }),
    },
    {
      name: "scheduled_at",
      label: "Planned for (IST)",
      type: "datetime-local",
      required: true,
      hint: call.meeting_id
        ? "The meeting in the calendar moves with it."
        : undefined,
    },
    { name: "held_at", label: "Held at (IST)", type: "datetime-local" },
    ...form.map((field): FieldSpec => ({
      name: `${ANSWER}${field.key}`,
      label: field.label,
      type: field.key === "proposal_due" ? "date" : "textarea",
    })),
    { name: "decisions", label: "Agreed on the call", type: "textarea" },
    { name: "next_action", label: "Next action after the call", wide: true },
    {
      name: "next_follow_up_at",
      label: "Next follow-up (IST)",
      type: "datetime-local",
    },
  ];
}

function callValues(call: Call, form: CallField[]): Values {
  const values: Values = {
    status: call.status,
    owner_id: words(call.owner_id),
    scheduled_at: time(call.scheduled_at),
    held_at: time(call.held_at),
    decisions: words(call.decisions),
    next_action: words(call.next_action),
    next_follow_up_at: time(call.next_follow_up_at),
  };
  for (const { key } of form)
    values[`${ANSWER}${key}`] = answerText(call.notes?.[key]);
  return values;
}

/** The deal's calls and their forms: the C1 and C2 forms come from the database's own field list. */
export function Calls({
  page,
  dealRef,
  meId,
  canEdit,
  now,
}: {
  page: DealPage;
  dealRef: DealRef;
  meId: string;
  canEdit: boolean;
  now: Date;
}) {
  const { calls, callFields: forms, people, names } = page;
  return (
    <Section id="calls" title="Calls">
      {calls.length === 0 ? (
        <Muted>No calls yet. Plan the first call with the client.</Muted>
      ) : (
        <ul className="flex flex-col gap-4">
          {calls.map((call) => {
            const form = forms[call.kind] ?? [];
            const empty = emptyFields(call, form);
            return (
              <li
                key={call.id}
                data-call={call.id}
                className="flex flex-col gap-3 rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{label(call)}</h3>
                  <StatusChip enumName="call_status" value={call.status} />
                  <span className="text-muted-foreground text-sm">
                    {formatDateTime(call.held_at ?? call.scheduled_at, { now })}{" "}
                    IST · {personText(call.owner_id, names, "Unclaimed")}
                  </span>
                  {canEdit && call.owner_id === null ? (
                    <ActionButton
                      label="Take this call"
                      name={`Take this call: ${label(call)}`}
                      action={claimCall.bind(null, dealRef, call.id)}
                    />
                  ) : null}
                </div>
                {call.meeting_id ? (
                  <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                    {call.meeting ? (
                      <>
                        <Link
                          href={`/calendar/${call.meeting.id}`}
                          className="text-link underline underline-offset-4"
                          aria-label={`Open in the calendar: ${call.meeting.title}`}
                        >
                          Open in the calendar
                        </Link>
                        <MeetLink
                          meeting={call.meeting}
                          status={page.calendar ?? null}
                        />
                      </>
                    ) : (
                      <span className="text-muted-foreground">
                        In the calendar of the people on this call
                      </span>
                    )}
                  </p>
                ) : null}
                {needsMeeting(call, now) ? (
                  <p
                    data-no-meeting=""
                    className="text-status-attention text-sm"
                  >
                    Not in the calendar.
                    {canEdit
                      ? " Open the form and save the call to book its meeting."
                      : ""}
                  </p>
                ) : null}
                <p
                  className={
                    empty.length === 0
                      ? "text-status-ok text-sm"
                      : call.status === "completed"
                        ? "text-status-critical text-sm"
                        : "text-muted-foreground text-sm"
                  }
                >
                  {empty.length === 0
                    ? "The form is complete."
                    : `Still empty: ${empty.join(", ")}.`}
                </p>
                {canEdit ? (
                  <RecordForm
                    title={`${label(call)} form`}
                    openLabel={`Open the ${label(call)} form`}
                    fields={callFields(call, form, people, names)}
                    initial={callValues(call, form)}
                    base={call.updated_at}
                    action={saveCall.bind(null, dealRef, call.id)}
                    draft={draftCall.bind(null, dealRef, call.id)}
                    submitLabel="Save call"
                  />
                ) : (
                  <Facts>
                    {form.map((field) => (
                      <Fact key={field.key} label={field.label}>
                        {answerText(call.notes?.[field.key]) || "Not filled in"}
                      </Fact>
                    ))}
                    <Fact label="Agreed on the call">
                      {call.decisions ?? "Not filled in"}
                    </Fact>
                  </Facts>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {canEdit ? (
        <RecordForm
          title="Plan a call"
          openLabel="Plan a call"
          fields={[
            {
              name: "kind",
              label: "Type of call",
              type: "select",
              required: true,
              options: DEAL_CALL_KINDS.map((value) => ({
                value,
                label: enumLabel("call_kind", value),
              })),
            },
            {
              name: "scheduled_at",
              label: "Planned for (IST)",
              type: "datetime-local",
              required: true,
              hint: "A call still to come is put in the calendar too, for you and whoever takes it. The client gets no invitation.",
            },
            {
              name: "minutes",
              label: "How long",
              type: "select",
              options: CALL_MINUTES.map((value) => ({
                value,
                label: `${value} minutes`,
              })),
            },
            {
              name: "owner_id",
              label: "Taken by",
              type: "select",
              options: peopleOptions(
                people.map((person) =>
                  person.id === meId
                    ? { ...person, name: `${person.name} (me)` }
                    : person,
                ),
                CALLERS,
                "Unclaimed",
              ),
            },
          ]}
          initial={{ kind: nextKind(calls), minutes: "60" }}
          adds
          action={planCall.bind(null, dealRef)}
          submitLabel="Plan call"
        />
      ) : null}
    </Section>
  );
}

/** Still to come, and without a meeting that goes on (docs/02 F16). */
function needsMeeting(call: Call, now: Date): boolean {
  return (
    ["scheduled", "rescheduled"].includes(call.status) &&
    Date.parse(call.scheduled_at) > now.getTime() &&
    (!call.meeting_id || call.meeting?.status === "cancelled")
  );
}

/** The next call in the flow that is not on the deal yet. */
function nextKind(calls: Call[]): string {
  return (
    (["sales_call", "c1", "c2", "growth_plan"] as const).find(
      (kind) => !calls.some((call) => call.kind === kind),
    ) ?? "negotiation"
  );
}
