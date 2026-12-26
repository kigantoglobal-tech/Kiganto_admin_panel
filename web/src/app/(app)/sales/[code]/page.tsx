import type { Metadata } from "next";
import Link from "next/link";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { StatusChip } from "@/components/data/StatusChip";
import { buttonVariants } from "@/components/ui/button";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import {
  formatDate,
  formatDateTime,
  formatRupees,
  istDateKey,
} from "@/lib/format";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import { loadAlertBadges } from "../../tasks/_shared/alert-badges";
import { dealFields, dealValues } from "../_components/fields";
import { personText } from "../_components/Pipeline";
import { RecordForm } from "../_components/RecordForm";
import { StageMover } from "../_components/StageMover";
import { HIDDEN, salesAccess } from "../_lib/access";
import { type DealPage, loadDeal } from "../_lib/data";
import { loadLeadChecks } from "../_lib/leads";
import { daysInStage, daysText, TO_LEAVE } from "../_lib/stages";
import { moveDeal, saveDeal } from "../actions";
import { Calls } from "./_components/Calls";
import { Contracts, Invoices } from "./_components/Contracts";
import { DealRemarks } from "./_components/DealRemarks";
import { GrowthPlan } from "./_components/GrowthPlan";
import { LeadSection } from "./_components/LeadSection";
import { Fact, Facts, Muted, Section } from "./_components/parts";
import { BelowMinimum, Proposals, serviceNames } from "./_components/Proposals";
import { Sow } from "./_components/Sow";

type Params = Promise<{ code: string }>;
type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function generateMetadata({
  params,
}: {
  params: Params;
}): Promise<Metadata> {
  await requireMe();
  const { code } = await params;
  return {
    title: `${decodeURIComponent(code).slice(0, 40)} · Sales · Kiganto OS`,
  };
}

/**
 * The amount of the deal, from its latest proposal version. The Business Head
 * and the Founder read it here and write remarks; nobody approves it (Q-15,
 * 2026-12-25).
 */
function Amount({ page }: { page: DealPage }) {
  const latest = page.proposals[0];
  return (
    <Section id="amount" title="Deal amount">
      {latest ? (
        <>
          <Facts>
            <Fact label="Total value">
              {formatRupees(latest.value, { missing: "No price yet" })}
            </Fact>
            <Fact label="Monthly value">
              {formatRupees(latest.monthly_value, { missing: "No price yet" })}
            </Fact>
            <Fact label="From">Proposal version {latest.version}</Fact>
            <Fact label="Services">
              {serviceNames(latest.services, page.services)}
            </Fact>
          </Facts>
          <BelowMinimum below={latest.below_billing_rule} />
        </>
      ) : (
        <Muted>
          No proposal yet, so there is no amount. Expected a month:{" "}
          {formatRupees(page.deal.expected_monthly_value, {
            missing: "not known yet",
          })}
          .
        </Muted>
      )}
    </Section>
  );
}

/** The database's own answer (opportunity_stage_checks), which knows the SOW's versions and the contract. */
function onboardingText({ deal, checks }: DealPage): string {
  if (["onboarding", "active", "review"].includes(deal.stage))
    return "This deal is past the SOW stage.";
  const check = checks.find((item) => item.stage === "onboarding");
  if (deal.stage === "sow" && check && check.blocked === null)
    return "The SOW is approved and signed, so this deal can go to onboarding.";
  return deal.stage === "sow" && check?.blocked
    ? `Not ready for onboarding yet: ${check.blocked}`
    : "Onboarding starts once the SOW is approved and the client has signed it.";
}

/** /sales/[code] (docs/09 §4). A deal that does not exist and one the person may not see look the same. */
export default async function DealPageView({
  params,
  searchParams,
}: {
  params: Params;
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = salesAccess(me.role);
  const code = decodeURIComponent((await params).code);
  const load = access.see
    ? await loadDeal(code)
    : ({ state: "missing" } as const);
  if (load.state !== "found") {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="text-2xl font-semibold">Deal {code}</h1>
        {load.state === "error" ? (
          <ErrorState description="This deal could not be loaded. Your work is safe. Try again in a moment." />
        ) : (
          <NoAccess
            title="Deal not found"
            actions={
              <Link
                href={access.see ? "/sales" : "/"}
                className={buttonVariants({ variant: "outline" })}
              >
                {access.see ? "Go to sales" : "Go to home"}
              </Link>
            }
          >
            There is no deal {code} that you can see. It may belong to someone
            else, or the link may be wrong. Ask the person who sent it.
          </NoAccess>
        )}
      </div>
    );
  }

  const { deal, names, services, people } = load;
  const now = new Date();
  const [alerts, leadChecks] = await Promise.all([
    loadAlertBadges("opportunity", [deal.id]),
    loadLeadChecks(deal.id, deal.duplicate_of),
  ]);
  const dealRef = { id: deal.id, code: deal.code };
  const contact = (value: string | null) =>
    access.seesContacts ? (value ?? "Not recorded yet") : HIDDEN;
  const date = (value: string | null, missing = "Not set yet") =>
    formatDate(value, { now, missing });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        <Link
          href="/sales"
          className="text-link text-sm underline-offset-4 hover:underline"
        >
          Back to sales
        </Link>
        <div className="group/badge flex flex-wrap items-center gap-2">
          <h1 className="min-w-0 text-2xl font-semibold wrap-anywhere">
            {deal.company_name}
          </h1>
          <span className="text-muted-foreground tabular-nums">
            {deal.code}
          </span>
          <StatusChip enumName="opp_stage" value={deal.stage} />
          <span className="text-muted-foreground text-sm">
            {daysText(daysInStage(deal.stage_entered_at, now))}
          </span>
          <AlertBadge label={deal.company_name} count={alerts.get(deal.id)} />
        </div>
        <div>
          <DealRemarks
            id={deal.id}
            code={deal.code}
            company={deal.company_name}
            openNow={(await searchParams).tab === "remarks"}
          />
        </div>
      </div>

      {deal.stage === "lost" ? (
        <p
          role="status"
          className="text-muted-foreground rounded-lg border px-3 py-2 text-sm"
        >
          Lost at{" "}
          {deal.lost_at_stage
            ? enumLabel("opp_stage", deal.lost_at_stage)
            : "a stage not recorded"}
          : {deal.lost_reason ?? "no reason recorded"}
        </p>
      ) : null}
      {deal.stage === "nurture" ? (
        <p
          role="status"
          className="text-muted-foreground rounded-lg border px-3 py-2 text-sm"
        >
          Follow up on {date(deal.nurture_until, "a date not set yet")}
        </p>
      ) : null}

      {access.seesPrices ? <Amount page={load} /> : null}

      <Section id="stage" title="Stage">
        <p className="text-sm">
          <span className="text-muted-foreground">Now: </span>
          {TO_LEAVE[deal.stage]}
        </p>
        {access.edit ? (
          <StageMover
            stage={deal.stage}
            checks={load.checks}
            action={moveDeal.bind(null, dealRef)}
          />
        ) : (
          <Muted>Your role reads this deal and does not move it.</Muted>
        )}
      </Section>

      <LeadSection
        deal={deal}
        dealRef={dealRef}
        checks={leadChecks}
        access={access}
        now={now}
      />

      <Section id="details" title="Details">
        <Facts>
          <Fact label="Contact">{deal.contact_name ?? "Not recorded yet"}</Fact>
          <Fact label="Email">{contact(deal.contact_email)}</Fact>
          <Fact label="Phone">{contact(deal.contact_phone)}</Fact>
          <Fact label="Source">
            {enumLabel("lead_source", deal.source)}
            {deal.source_detail ? ` · ${deal.source_detail}` : ""}
          </Fact>
          <Fact label="City">{deal.city ?? "Not recorded yet"}</Fact>
          <Fact label="Qualification">
            {deal.qualification
              ? enumLabel("qualification", deal.qualification)
              : "Not reviewed"}
          </Fact>
          <Fact label="Lead owner">
            {personText(deal.owner_id, names, "No owner yet")}
          </Fact>
          <Fact label="Account Manager">
            {personText(deal.account_manager_id, names, "Not named yet")}
          </Fact>
          <Fact label="Services of interest">
            {serviceNames(deal.services_interested, services)}
          </Fact>
          <Fact label="Expected a month">
            {formatRupees(deal.expected_monthly_value, {
              missing: "Not known yet",
            })}
          </Fact>
          <Fact label="First contact (IST)">
            {formatDateTime(deal.first_contacted_at, {
              now,
              missing: "Not contacted yet",
            })}
          </Fact>
          <Fact label="Next follow-up">
            <span
              className={
                deal.follow_up_on && deal.follow_up_on < istDateKey(now)
                  ? "text-status-critical"
                  : undefined
              }
            >
              {date(deal.follow_up_on)}
            </span>
          </Fact>
          <Fact label="Next step">
            {deal.next_action ?? "No next step yet"}
            {deal.next_action_due_on
              ? ` · due ${date(deal.next_action_due_on)}`
              : ""}
          </Fact>
          <Fact label="Brand">{load.brandName ?? "No brand yet"}</Fact>
        </Facts>
        {access.edit ? (
          <RecordForm
            title="Edit the details"
            openLabel="Edit the details"
            fields={dealFields(
              access,
              services.map((item) => ({ value: item.code, label: item.name })),
              people,
              deal,
              names,
            )}
            initial={dealValues(deal)}
            base={deal.updated_at}
            action={saveDeal.bind(null, dealRef)}
            submitLabel="Save details"
          />
        ) : null}
      </Section>

      <Calls
        page={load}
        dealRef={dealRef}
        meId={me.person.id}
        canEdit={access.edit}
        now={now}
      />
      <GrowthPlan
        page={load}
        dealRef={dealRef}
        canEdit={access.edit}
        now={now}
      />
      <Proposals page={load} dealRef={dealRef} access={access} now={now} />
      <Invoices page={load} access={access} now={now} />
      <Contracts page={load} dealRef={dealRef} access={access} now={now} />
      <Sow page={load} dealRef={dealRef} access={access} now={now} />

      <Section id="onboarding" title="Onboarding">
        {/* P2-T05: the brand and the onboarding checklist go here, _components/Onboarding*. */}
        <Muted>{onboardingText(load)}</Muted>
      </Section>

      <Section id="history" title="Stage history">
        <ol
          aria-label="Stage history, oldest first"
          className="flex flex-col gap-1 text-sm"
        >
          {load.moves.map((move) => (
            <li key={move.id}>
              <span className="text-muted-foreground tabular-nums">
                {formatDateTime(move.changed_at, { now })}
              </span>
              :{" "}
              {move.from_stage
                ? `${enumLabel("opp_stage", move.from_stage)} to `
                : "Added as "}
              {enumLabel("opp_stage", move.to_stage)} by{" "}
              {personText(move.changed_by, names, "the system")}
              {move.note ? (
                <span className="text-muted-foreground"> · {move.note}</span>
              ) : null}
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
