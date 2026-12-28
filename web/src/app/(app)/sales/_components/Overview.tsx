import Link from "next/link";
import type { ReactNode } from "react";
import { Bar, BarLine } from "@/components/data/Bar";
import { Chip } from "@/components/data/Chip";
import { ErrorState } from "@/components/data/ErrorState";
import { Section } from "@/components/data/Section";
import { Table, Td, Th } from "@/components/data/Table";
import { ThreadBadge } from "@/components/threads/ThreadBadge";
import { buttonVariants } from "@/components/ui/button";
import { enumLabel } from "@/lib/enums";
import { formatDate, formatRupeesCompact, istDateKey } from "@/lib/format";
import type { Names, PipelineRow } from "../_lib/data";
import type { MonthInvoices } from "../_lib/overview";
import {
  type DealProposal,
  deedOf,
  type FunnelStep,
  type LatestProposal,
  type Minimums,
  type OnboardingState,
  type PlanRow,
  stageRank,
  underMinimum,
  waitingProposals,
  weakestStep,
} from "../_lib/overview-model";
import { daysInStage } from "../_lib/stages";
import { logFollowUp } from "../actions";
import { FOLLOW_UP_FIELDS } from "./fields";
import { LeadNotices } from "./LeadForms";
import { MarkSent } from "./MarkSent";
import { dealHref, personText } from "./Pipeline";
import { RecordForm } from "./RecordForm";

/** The blocks of /sales around the list of deals (P:797-799, P:1415-1418). */

const LINK = "font-medium wrap-anywhere underline-offset-4 hover:underline";
/** In a pair both cards end at the same height. */
const PAIR = "[&>[data-card]]:grow";

function Note({ children }: { children: ReactNode }) {
  return <p className="text-muted-foreground text-[13px]">{children}</p>;
}

function DealLink({ deal, at = "" }: { deal: PipelineRow; at?: string }) {
  return (
    <Link href={`${dealHref(deal.code)}${at}`} className={LINK}>
      {deal.company_name}
    </Link>
  );
}

function sentText(sentAt: string | null, now: Date): string {
  const days = daysInStage(sentAt, now);
  if (days === null) return "Day of sending not recorded";
  if (days === 0) return "Sent today";
  return `Sent ${days} ${days === 1 ? "day" : "days"} ago`;
}

function Waiting({
  row: { deal, proposal },
  names,
  canEdit,
  now,
}: {
  row: DealProposal;
  names: Names;
  canEdit: boolean;
  now: Date;
}) {
  const due = proposal.follow_up_due_on;
  const late = due !== null && due < istDateKey(now);
  return (
    <li
      data-waiting-proposal={deal.code}
      className="flex flex-col gap-2 border-t pt-3 first:border-t-0 first:pt-0"
    >
      <div>
        <DealLink deal={deal} at="#proposals" />
        <p className="text-muted-foreground text-[13px]">
          {sentText(proposal.sent_at, now)} ·{" "}
          <span
            className={late ? "text-status-critical font-medium" : undefined}
          >
            {due === null
              ? "no follow-up date yet"
              : `follow-up ${late ? "was due" : "due"} ${formatDate(due, { now })}`}
          </span>{" "}
          ·{" "}
          {personText(
            deal.account_manager_id ?? deal.owner_id,
            names,
            "no owner yet",
          )}
        </p>
      </div>
      {canEdit ? (
        <RecordForm
          title={`Log a follow-up: ${deal.company_name}`}
          openLabel="Log follow-up"
          openName={`Log follow-up: ${deal.company_name}`}
          fields={FOLLOW_UP_FIELDS}
          initial={{ channel: "call" }}
          adds
          action={logFollowUp.bind(
            null,
            { id: deal.id, code: deal.code },
            proposal.id,
          )}
          submitLabel="Save follow-up"
        />
      ) : null}
    </li>
  );
}

/** Sent proposals without an answer (P:797). */
export function WaitingProposals({
  deals,
  latest,
  names,
  canEdit,
  now,
}: {
  deals: readonly PipelineRow[] | null;
  latest: ReadonlyMap<string, LatestProposal> | null;
  names: Names;
  canEdit: boolean;
  now: Date;
}) {
  const rows = deals && latest ? waitingProposals(deals, latest) : null;
  return (
    <Section
      id="proposals-waiting"
      title="Proposals waiting for a reply"
      className={PAIR}
    >
      {rows === null ? (
        <ErrorState description="The proposals could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <Note>No proposals waiting.</Note>
      ) : (
        <ul className="flex flex-col gap-3">
          {rows.map((row) => (
            <Waiting
              key={row.proposal.id}
              row={row}
              names={names}
              canEdit={canEdit}
              now={now}
            />
          ))}
        </ul>
      )}
      <Note>
        The owner is reminded once the follow-up date has passed. If nobody
        follows up, the Head of Sales is told.
      </Note>
    </Section>
  );
}

/** The monthly invoices still to send (P:798). Who may mark one sent: docs/04 §3, as on /billing. */
export function InvoicesToSend({
  load,
  monthName,
  month,
  canSend,
  canAdd,
}: {
  load: MonthInvoices | null;
  monthName: string;
  month: string;
  canSend: boolean;
  canAdd: boolean;
}) {
  return (
    <Section
      id="invoices-to-send"
      title={`Invoices for ${monthName}`}
      className={PAIR}
      action={
        <Link
          href="/billing"
          className={buttonVariants({ variant: "outline", size: "sm" })}
        >
          Open billing
        </Link>
      }
    >
      {load === null ? (
        <ErrorState description="The invoices could not be loaded. Try again in a moment." />
      ) : (
        <LeadNotices place="invoices">
          <Note>
            {load.sent} sent.{" "}
            {load.unsent === 0
              ? "No monthly invoice is waiting."
              : `${load.unsent} not sent yet:`}
          </Note>
          {load.rows.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {load.rows.map((row) => {
                const brand = row.brand ?? "Brand not loaded";
                return (
                  <li
                    key={row.contract_id}
                    data-unsent-invoice={row.contract_id}
                    className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-t pt-3"
                  >
                    <div className="min-w-0">
                      <span className="font-medium wrap-anywhere">{brand}</span>{" "}
                      <span className="text-muted-foreground text-[13px]">
                        {load.feesKnown
                          ? formatRupeesCompact(row.monthly_fee, {
                              missing: "no monthly fee on the contract",
                            })
                          : "fee not loaded"}{" "}
                        · {row.account_manager ?? "Account Manager not shown"}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Chip tone="critical">Not sent</Chip>
                      {row.invoice_id === null ? (
                        canAdd ? (
                          <Link
                            href={`/billing/new?contract=${row.contract_id}&month=${month}`}
                            className={buttonVariants({
                              variant: "outline",
                              size: "sm",
                            })}
                            aria-label={`Add the invoice of ${brand}`}
                          >
                            Add the invoice
                          </Link>
                        ) : (
                          <Note>Not added by Finance yet</Note>
                        )
                      ) : canSend ? (
                        <MarkSent invoiceId={row.invoice_id} brand={brand} />
                      ) : (
                        <Link
                          href={`/billing/${row.invoice_id}`}
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                          aria-label={`Open the invoice of ${brand}`}
                        >
                          Open the invoice
                        </Link>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          ) : null}
          {load.unsent > load.rows.length ? (
            <Note>
              {load.unsent - load.rows.length} more are in{" "}
              <Link
                href="/billing"
                className="text-link underline underline-offset-4"
              >
                Billing
              </Link>
              .
            </Note>
          ) : null}
        </LeadNotices>
      )}
      <Note>
        A monthly invoice that is not sent in time alerts the Account Manager,
        then the Head of Sales.
      </Note>
    </Section>
  );
}

/** Every growth plan with its next steps (P:799). */
export function GrowthPlans({
  rows,
  open,
  names,
  canEdit,
  now,
}: {
  /** Null when the plans could not be loaded. */
  rows: readonly PlanRow[] | null;
  /** How many open deals there are. */
  open: number;
  names: Names;
  canEdit: boolean;
  now: Date;
}) {
  const reached = (rows ?? []).filter(
    ({ deal }) => stageRank(deal.stage) >= stageRank("growth_plan"),
  ).length;
  return (
    <Section id="growth-plans" title="Growth plans" card={!rows?.length}>
      {rows === null ? (
        <ErrorState description="The growth plans could not be loaded. Try again in a moment." />
      ) : rows.length === 0 ? (
        <Note>No open deal has reached the growth plan stage.</Note>
      ) : (
        <>
          <Table label="Growth plans of open deals" stack>
            <thead>
              <tr>
                <Th>Client</Th>
                <Th>Stage now</Th>
                <Th>Prepared by</Th>
                <Th>Presented by</Th>
                <Th>Proposed actions</Th>
                <Th>
                  <span className="sr-only">Plan file and remarks</span>
                </Th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ deal, plan }) => (
                <tr key={deal.id} data-plan-of={deal.code}>
                  <Td l="Client">
                    <DealLink deal={deal} at="#growth-plan" />
                    {plan ? (
                      <span className="text-muted-foreground block text-xs">
                        {formatDate(plan.presented_on, {
                          now,
                          missing: "Not presented yet",
                        })}
                      </span>
                    ) : null}
                  </Td>
                  <Td l="Stage now">{enumLabel("opp_stage", deal.stage)}</Td>
                  <Td l="Prepared by">
                    {plan
                      ? personText(plan.prepared_by, names, "Nobody yet")
                      : "—"}
                  </Td>
                  <Td l="Presented by">
                    {plan
                      ? personText(plan.presented_by, names, "Nobody yet")
                      : "—"}
                  </Td>
                  <Td l="Proposed actions" className="max-w-md">
                    {plan ? (
                      <span className="line-clamp-3 text-[13px]">
                        {plan.proposed_actions ?? "No proposed actions yet"}
                      </span>
                    ) : (
                      <span className="text-status-critical">Not recorded</span>
                    )}
                  </Td>
                  <Td>
                    <span className="group/badge flex flex-wrap items-center gap-2 lg:flex-nowrap">
                      {plan?.file_url && /^https?:\/\//i.test(plan.file_url) ? (
                        <a
                          href={plan.file_url}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Plan file of ${deal.company_name}, opens in a new tab`}
                          className={buttonVariants({
                            variant: "outline",
                            size: "sm",
                          })}
                        >
                          Plan file
                        </a>
                      ) : null}
                      {plan === null && canEdit ? (
                        <Link
                          href={`${dealHref(deal.code)}#growth-plan`}
                          aria-label={`Record the growth plan of ${deal.company_name}`}
                          className={buttonVariants({ size: "sm" })}
                        >
                          Record
                        </Link>
                      ) : null}
                      <ThreadBadge
                        recordType="opportunity"
                        recordId={deal.id}
                        label={deal.company_name}
                        startPageKey="sales"
                        goTo={dealHref(deal.code)}
                      />
                    </span>
                  </Td>
                </tr>
              ))}
            </tbody>
          </Table>
          <Note>
            {reached} of {open} open {open === 1 ? "deal" : "deals"} reached the
            growth plan stage. Management reads each plan and its next steps
            here.
          </Note>
        </>
      )}
    </Section>
  );
}

const percentText = (value: number) =>
  `${Number(value).toLocaleString("en-IN", { maximumFractionDigits: 1 })}%`;

/** How many deals came how far, and which step loses the most (P:1415). */
export function Funnel({ steps }: { steps: readonly FunnelStep[] | null }) {
  const weakest = steps ? weakestStep(steps) : null;
  const { deals = 0, left_out: leftOut = 0 } = steps?.[0] ?? {};
  const next =
    weakest && steps?.find((row) => row.step > weakest.step && !row.optional);
  return (
    <Section id="funnel" title="Where clients drop" className={PAIR}>
      {steps === null ? (
        <ErrorState description="The steps could not be counted. Try again in a moment." />
      ) : deals === 0 ? (
        <Note>No deal to count yet.</Note>
      ) : (
        <>
          <ul aria-label="Deals that reached each step">
            {steps.map((row) => (
              <li key={row.stage} data-funnel={row.stage}>
                <BarLine
                  label={
                    <>
                      {enumLabel("opp_stage", row.stage)}
                      {row.optional ? (
                        <span className="text-muted-foreground">
                          {" "}
                          (or past)
                        </span>
                      ) : null}
                    </>
                  }
                  percent={(100 * row.reached) / deals}
                  text={String(row.reached)}
                  tone={row === weakest ? "critical" : "accent"}
                />
              </li>
            ))}
          </ul>
          {weakest ? (
            <p className="text-[13px]" data-weakest={weakest.stage}>
              Weakest step:{" "}
              <b className="text-status-critical font-medium">
                {enumLabel("opp_stage", weakest.stage)}
                {next ? ` to ${enumLabel("opp_stage", next.stage)}` : ""}
              </b>
              . {percentText(weakest.lost_pct ?? 0)} of the deals decided there
              were lost.
            </p>
          ) : null}
        </>
      )}
      {steps !== null && (deals > 0 || leftOut > 0) ? (
        <Note>
          {deals} {deals === 1 ? "deal" : "deals"} counted, active clients too.
          {leftOut > 0
            ? ` ${leftOut} left out: ${leftOut === 1 ? "it" : "they"} did not start as a lead in the panel, so the steps before are not known.`
            : ""}
        </Note>
      ) : null}
    </Section>
  );
}

/** Open deals under the smallest amounts (P:1416): said, never blocked (Q-15). */
export function BillingRules({
  deals,
  latest,
  minimums,
}: {
  deals: readonly PipelineRow[] | null;
  latest: ReadonlyMap<string, LatestProposal> | null;
  minimums: Minimums | null;
}) {
  const check = deals && latest ? underMinimum(deals, latest) : null;
  return (
    <Section id="billing-rules" title="Billing rules check" className={PAIR}>
      {check === null ? (
        <ErrorState description="The proposals could not be loaded. Try again in a moment." />
      ) : (
        <>
          {check.low.length > 0 ? (
            <ul className="flex flex-col gap-3">
              {check.low.map(({ deal, proposal }) => (
                <li
                  key={deal.id}
                  data-under-minimum={deal.code}
                  className="flex flex-wrap items-center gap-x-2 gap-y-1"
                >
                  <DealLink deal={deal} at="#proposals" />
                  <Chip
                    tone="attention"
                    className="max-w-full shrink whitespace-normal"
                  >
                    Deed{" "}
                    {formatRupeesCompact(deedOf(proposal), {
                      missing: "not known",
                    })}{" "}
                    ·{" "}
                    {formatRupeesCompact(proposal.monthly_value, {
                      missing: "no amount",
                    })}{" "}
                    a month
                  </Chip>
                </li>
              ))}
            </ul>
          ) : (
            <Note>
              {(deals?.length ?? 0) > check.unpriced
                ? "Every open deal with a price meets the rules."
                : "No open deal has a price yet."}
            </Note>
          )}
          {check.low.length > 0 || (deals?.length ?? 0) > check.unpriced ? (
            check.unpriced > 0 ? (
              <Note>
                {check.unpriced} open{" "}
                {check.unpriced === 1
                  ? "deal has no price yet, so it is"
                  : "deals have no price yet, so they are"}{" "}
                not checked.
              </Note>
            ) : null
          ) : null}
        </>
      )}
      <Note>
        {minimums
          ? `The smallest amounts: ${formatRupeesCompact(minimums.deed, { missing: "not set" })} for a deed and ${formatRupeesCompact(minimums.monthly, { missing: "not set" })} a month for each service. `
          : "The smallest amounts could not be loaded. "}
        A deal below them is shown here for information. It is not blocked.
      </Note>
    </Section>
  );
}

function Progress({ state }: { state: OnboardingState }) {
  switch (state.state) {
    case "started":
      return (
        <>
          <Bar
            percent={(100 * state.done) / state.total}
            tone={state.done === state.total ? "ok" : "accent"}
          />
          <span className="text-[13px] tabular-nums">
            {state.done} of {state.total} done
          </span>
        </>
      );
    case "hidden":
      return <Note>Seen by the people who work on the brand</Note>;
    case "none":
      return (
        <p className="text-status-attention text-[13px]">No checklist yet</p>
      );
    case "error":
      return <Note>Could not be loaded</Note>;
  }
}

/** The checklists that are running (P:1418). They are ticked on the deal. */
export function Onboardings({
  deals,
  states,
  names,
}: {
  deals: readonly PipelineRow[];
  states: ReadonlyMap<string, OnboardingState>;
  names: Names;
}) {
  if (deals.length === 0) return null;
  return (
    <Section
      id="onboarding-now"
      title="Onboarding"
      lede="A client becomes an active brand only when every item is done, or not applicable with a reason."
    >
      <ul className="flex flex-col gap-3">
        {deals.map((deal) => (
          <li
            key={deal.id}
            data-onboarding={deal.code}
            className="grid grid-cols-1 items-center gap-x-4 gap-y-1.5 border-t pt-3 first:border-t-0 first:pt-0 md:grid-cols-[minmax(0,2fr)_minmax(0,2fr)_minmax(0,1fr)_auto]"
          >
            <div className="min-w-0">
              <span className="font-medium wrap-anywhere">
                {deal.company_name}
              </span>
              <Note>
                {personText(
                  deal.account_manager_id,
                  names,
                  "No Account Manager yet",
                )}
              </Note>
            </div>
            <Progress state={states.get(deal.id) ?? { state: "error" }} />
            <Link
              href={`${dealHref(deal.code)}#onboarding`}
              aria-label={`Open the checklist of ${deal.company_name}`}
              className={buttonVariants({
                variant: "outline",
                size: "sm",
                className: "justify-self-start md:col-start-4",
              })}
            >
              Open the checklist
            </Link>
          </li>
        ))}
      </ul>
    </Section>
  );
}
