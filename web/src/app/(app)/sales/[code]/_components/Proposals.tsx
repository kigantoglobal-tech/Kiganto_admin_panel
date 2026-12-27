import { StatusChip } from "@/components/data/StatusChip";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatDateTime, formatRupees } from "@/lib/format";
import { ActionButton } from "../../_components/ActionButton";
import { enumOptions, money, time, words } from "../../_components/fields";
import { personText } from "../../_components/Pipeline";
import { type FieldSpec, RecordForm } from "../../_components/RecordForm";
import { HIDDEN, type SalesAccess } from "../../_lib/access";
import type { DealPage, Proposal } from "../../_lib/data";
import type { Values } from "../../_lib/errors";
import {
  type DealRef,
  logFollowUp,
  moveProposal,
  saveProposal,
} from "../../actions";
import { Fact, Facts, FileLink, Muted, Section } from "./parts";

export function serviceNames(
  codes: string[] | null,
  services: DealPage["services"],
): string {
  if (!codes || codes.length === 0) return "None chosen yet";
  return codes
    .map((code) => services.find((item) => item.code === code)?.name ?? code)
    .join(", ");
}

/** Information only: nobody approves an amount and nothing is blocked (Q-15, 2026-12-25). */
export function BelowMinimum({ below }: { below: boolean | null }) {
  return below === true ? (
    <p className="text-status-attention text-sm">
      This amount is below the billing minimum. It is shown for information and
      does not stop the deal.
    </p>
  ) : null;
}

/** Versions the client has not seen yet can still be edited. A later change is a new version. */
const EDITABLE: readonly Proposal["status"][] = [
  "drafting",
  "in_review",
  "approved",
  "revised",
];

export function Proposals({
  page,
  dealRef,
  access,
  now,
}: {
  page: DealPage;
  dealRef: DealRef;
  access: SalesAccess;
  now: Date;
}) {
  const { proposals, followUps, services, names, deal } = page;
  const latest = proposals[0];
  const price = (value: number | null) =>
    access.seesPrices
      ? formatRupees(value, { missing: "No price yet" })
      : HIDDEN;

  const fields = (prices: boolean): FieldSpec[] => [
    ...(prices
      ? ([
          {
            name: "value",
            label: "Total value (rupees)",
            type: "money",
            hint: access.seesPrices
              ? "Leave it empty if there is no price yet."
              : "Once saved, prices are hidden for your role.",
          },
          {
            name: "monthly_value",
            label: "Monthly value (rupees)",
            type: "money",
          },
        ] satisfies FieldSpec[])
      : []),
    { name: "term_months", label: "Term (months)", type: "number" },
    {
      name: "file_url",
      label: "Proposal file (Drive)",
      type: "url",
      wide: true,
    },
    {
      name: "services",
      label: "Services in this proposal",
      type: "checks",
      options: services.map((item) => ({ value: item.code, label: item.name })),
    },
    { name: "valid_until", label: "Valid until", type: "date" },
    { name: "decision_due_on", label: "Decision expected", type: "date" },
    ...(access.writesBrief
      ? ([
          {
            name: "brief_sent_at",
            label: "Brief sent to the Team Leads (IST)",
            type: "datetime-local",
            hint: "Due within 2 working days of the C2 call.",
          },
        ] satisfies FieldSpec[])
      : []),
  ];
  const values = (row: Proposal): Values => ({
    // Without the right to see it the price is null here, and no field asks for it.
    value: money(row.value),
    monthly_value: money(row.monthly_value),
    term_months: words(row.term_months),
    file_url: words(row.file_url),
    services: (row.services ?? []).join(","),
    valid_until: words(row.valid_until),
    decision_due_on: words(row.decision_due_on),
    brief_sent_at: time(row.brief_sent_at),
  });

  return (
    <Section id="proposals" title="Proposals">
      {proposals.length === 0 ? (
        <Muted>
          No proposal yet. It is written from the growth plan and sent to the
          client.
        </Muted>
      ) : (
        <ul className="flex flex-col gap-4">
          {proposals.map((row) => {
            const log = followUps.filter((item) => item.proposal_id === row.id);
            const isLatest = row.id === latest.id;
            const version = `Version ${row.version}`;
            const move = (to: Parameters<typeof moveProposal>[2]) =>
              moveProposal.bind(null, dealRef, row.id, to, row.updated_at);
            return (
              <li
                key={row.id}
                data-proposal={row.version}
                className="flex flex-col gap-3 rounded-lg border p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="text-sm font-semibold">{version}</h3>
                  <StatusChip enumName="proposal_status" value={row.status} />
                </div>
                <Facts>
                  <Fact label="Total value">{price(row.value)}</Fact>
                  <Fact label="Monthly value">{price(row.monthly_value)}</Fact>
                  <Fact label="Term">
                    {row.term_months === null
                      ? "Not set yet"
                      : `${row.term_months} months`}
                  </Fact>
                  <Fact label="File">
                    <FileLink
                      url={row.file_url}
                      missing="No file yet"
                      label="Open proposal file"
                    />
                  </Fact>
                  <Fact label="Services">
                    {serviceNames(row.services, services)}
                  </Fact>
                  <Fact label="Brief sent (IST)">
                    {formatDateTime(row.brief_sent_at, {
                      now,
                      missing: "Not recorded yet",
                    })}
                  </Fact>
                  <Fact label="Sent (IST)">
                    {formatDateTime(row.sent_at, {
                      now,
                      missing: "Not sent yet",
                    })}
                  </Fact>
                  <Fact label="Valid until">
                    {formatDate(row.valid_until, {
                      now,
                      missing: "Not set yet",
                    })}
                  </Fact>
                  <Fact label="Next follow-up">
                    {formatDate(row.follow_up_due_on, {
                      now,
                      missing: "Not set yet",
                    })}
                  </Fact>
                </Facts>
                {access.seesPrices ? (
                  <BelowMinimum below={row.below_billing_rule} />
                ) : null}

                {log.length > 0 ? (
                  <ul
                    aria-label={`Follow-ups on version ${row.version}`}
                    className="flex flex-col gap-1 text-sm"
                  >
                    {log.map((item) => (
                      <li key={item.id}>
                        <span className="text-muted-foreground">
                          {formatDateTime(item.at, { now })},{" "}
                          {enumLabel("contact_channel", item.channel)},{" "}
                          {personText(item.created_by, names, "the system")}:
                        </span>{" "}
                        {item.outcome}
                      </li>
                    ))}
                  </ul>
                ) : null}

                {access.edit && isLatest ? (
                  <div className="flex flex-wrap items-start gap-2">
                    {EDITABLE.includes(row.status) ? (
                      <ActionButton
                        label="Mark as sent"
                        name={`Mark as sent: version ${row.version}`}
                        variant="default"
                        action={move("sent")}
                      />
                    ) : null}
                    {row.status === "sent" ? (
                      <>
                        <ActionButton
                          label="Client accepted"
                          variant="default"
                          action={move("accepted")}
                        />
                        <ActionButton
                          label="Client rejected"
                          action={move("rejected")}
                        />
                      </>
                    ) : null}
                  </div>
                ) : null}
                {access.edit && isLatest && EDITABLE.includes(row.status) ? (
                  <RecordForm
                    title={`Edit proposal version ${row.version}`}
                    openLabel="Edit this version"
                    fields={fields(access.seesPrices)}
                    initial={values(row)}
                    base={row.updated_at}
                    action={saveProposal.bind(null, dealRef, row.id)}
                    submitLabel="Save proposal"
                  />
                ) : null}
                {access.edit && isLatest && row.sent_at !== null ? (
                  <RecordForm
                    title="Log a follow-up"
                    openLabel="Log a follow-up"
                    fields={[
                      {
                        name: "at",
                        label: "When (IST)",
                        type: "datetime-local",
                        required: true,
                      },
                      {
                        name: "channel",
                        label: "How",
                        type: "select",
                        options: enumOptions("contact_channel"),
                      },
                      {
                        name: "outcome",
                        label: "What the client said",
                        type: "textarea",
                        required: true,
                      },
                      {
                        name: "next_follow_up_on",
                        label: "Follow up again on",
                        type: "date",
                        hint: "Empty means 3 days later.",
                      },
                    ]}
                    initial={{ channel: "call" }}
                    adds
                    action={logFollowUp.bind(null, dealRef, row.id)}
                    submitLabel="Save follow-up"
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {access.edit ? (
        <RecordForm
          title="New proposal version"
          openLabel={latest ? "Add a new proposal version" : "Write a proposal"}
          fields={fields(access.writesPrices)}
          initial={
            latest
              ? // The brief is recorded once, on the version it was sent for.
                { ...values(latest), brief_sent_at: "" }
              : { services: (deal.services_interested ?? []).join(",") }
          }
          adds
          action={saveProposal.bind(null, dealRef, null)}
          submitLabel="Add proposal"
        />
      ) : null}
    </Section>
  );
}
