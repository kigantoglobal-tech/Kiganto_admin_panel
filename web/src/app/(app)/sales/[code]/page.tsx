import type { Metadata } from "next";
import Link from "next/link";
import { RecordAlerts } from "@/components/alerts/RecordAlerts";
import { Cols } from "@/components/data/Cols";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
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
import { DealScopes } from "../../brands/[slug]/_components/Scopes";
import { AlertBadge } from "../../tasks/_shared/AlertBadge";
import { loadAlertBadges } from "../../tasks/_shared/alert-badges";
import { dealFields, dealValues } from "../_components/fields";
import { personText } from "../_components/Pipeline";
import { RecordForm } from "../_components/RecordForm";
import { StageMover } from "../_components/StageMover";
import { HIDDEN, salesAccess } from "../_lib/access";
import { type DealPage, loadDeal } from "../_lib/data";
import { isLead } from "../_lib/lead-model";
import { loadLeadChecks } from "../_lib/leads";
import { daysInStage, daysText, TO_LEAVE } from "../_lib/stages";
import { moveDeal, saveDeal } from "../actions";
import { Calls } from "./_components/Calls";
import { Contracts, Invoices } from "./_components/Contracts";
import { DealRemarks } from "./_components/DealRemarks";
import { GrowthPlan } from "./_components/GrowthPlan";
import { LeadSection } from "./_components/LeadSection";
import { loadOnboarding } from "./_components/Onboarding.data";
import { Onboarding } from "./_components/Onboarding";
import { Fact, Facts, Muted, Section } from "./_components/parts";
import { BelowMinimum, Proposals, serviceNames } from "./_components/Proposals";
import { Sow } from "./_components/Sow";
import { Steps } from "./_components/Steps";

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
    title: `${decodeURIComponent(code).slice(0, 40)} · Sales pipeline · Kiganto OS`,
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
      <Page>
        <PageHead
          title={`Deal ${code}`}
          lede="One lead or client, from the first contact to onboarding."
        />
        {load.state === "error" ? (
          <ErrorState description="This deal could not be loaded. Nothing that was saved is lost. Try again in a moment." />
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
      </Page>
    );
  }

  const { deal, names, services, people } = load;
  const now = new Date();
  const [alerts, leadChecks, onboarding] = await Promise.all([
    loadAlertBadges("opportunity", [deal.id]),
    loadLeadChecks(deal.id, deal.duplicate_of),
    loadOnboarding(deal),
  ]);
  const dealRef = { id: deal.id, code: deal.code };
  const contact = (value: string | null) =>
    access.seesContacts ? (value ?? "Not recorded yet") : HIDDEN;
  const date = (value: string | null, missing = "Not set yet") =>
    formatDate(value, { now, missing });

  // While it is a lead, its first steps are the work to do now.
  const leadFirst = isLead(deal.stage);
  const lead = (
    <LeadSection
      deal={deal}
      dealRef={dealRef}
      checks={leadChecks}
      access={access}
      now={now}
    />
  );
  return (
    <Page>
      <PageHead
        title={deal.company_name}
        lede="Everything about this deal: its stage, calls, growth plan, proposals, SOW, contract and onboarding."
        actions={
          <DealRemarks
            id={deal.id}
            code={deal.code}
            company={deal.company_name}
            openNow={(await searchParams).tab === "remarks"}
          />
        }
      >
        <div className="group/badge flex flex-wrap items-center gap-2">
          <span className="text-muted-foreground tabular-nums">
            {deal.code}
          </span>
          <StatusChip enumName="opp_stage" value={deal.stage} />
          <span className="text-muted-foreground text-sm">
            {daysText(daysInStage(deal.stage_entered_at, now))}
          </span>
          <AlertBadge label={deal.company_name} count={alerts.get(deal.id)} />
        </div>
        <Steps page={load} />
        {deal.stage === "lost" ? (
          <p role="status" className="text-sm">
            Lost at{" "}
            {deal.lost_at_stage
              ? enumLabel("opp_stage", deal.lost_at_stage)
              : "a stage not recorded"}
            : {deal.lost_reason ?? "no reason recorded"}
          </p>
        ) : null}
        {deal.stage === "nurture" ? (
          <p role="status" className="text-sm">
            Follow up on {date(deal.nurture_until, "a date not set yet")}
          </p>
        ) : null}
      </PageHead>

      {alerts.has(deal.id) ? (
        <RecordAlerts
          recordType="opportunity"
          recordId={deal.id}
          what="deal"
          path={`/sales/${encodeURIComponent(deal.code)}`}
          pageKey="sales"
        />
      ) : null}

      <Cols
        className="[&>div]:gap-9"
        main={
          <>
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
            {leadFirst ? lead : null}
            {/* Beside each other when each gets at least the room of a phone (P:791). */}
            <div className="@container">
              <div className="grid grid-cols-1 gap-x-5 gap-y-9 @2xl:grid-cols-2">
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
              </div>
            </div>
            <Proposals
              page={load}
              dealRef={dealRef}
              access={access}
              now={now}
            />
            <Invoices page={load} access={access} now={now} />
            <Sow page={load} dealRef={dealRef} access={access} now={now} />
            <Contracts
              page={load}
              dealRef={dealRef}
              access={access}
              now={now}
            />
            {deal.brand_id && !["lost", "nurture"].includes(deal.stage) ? (
              <DealScopes brandId={deal.brand_id} />
            ) : null}
            <Onboarding load={onboarding} page={load} now={now} />
          </>
        }
        side={
          <>
            {access.seesPrices ? <Amount page={load} /> : null}
            <Section id="details" title="Details">
              <Facts>
                <Fact label="Contact">
                  {deal.contact_name ?? "Not recorded yet"}
                </Fact>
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
                    services.map((item) => ({
                      value: item.code,
                      label: item.name,
                    })),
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
            {leadFirst ? null : lead}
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
                      <span className="text-muted-foreground">
                        {" "}
                        · {move.note}
                      </span>
                    ) : null}
                  </li>
                ))}
              </ol>
            </Section>
          </>
        }
      />
    </Page>
  );
}
