import { Plus, Target } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { billingAccess, canMarkSent } from "@/app/(app)/billing/_lib/access";
import { monthText } from "@/app/(app)/billing/_lib/model";
import { Cols } from "@/components/data/Cols";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { NoAccess } from "@/components/data/NoAccess";
import { Page, PageHead } from "@/components/data/Page";
import { pillClass } from "@/components/data/pill";
import { Section } from "@/components/data/Section";
import { PageBar } from "@/components/layout/PageBar";
import { buttonVariants } from "@/components/ui/button";
import { SavedViews } from "@/components/views/SavedViews";
import { requireMe } from "@/lib/auth/require-me";
import { enumLabel } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { loadAlertBadges } from "../tasks/_shared/alert-badges";
import { CallsBoard } from "./_components/CallsBoard";
import { DealOpened } from "./_components/Opened";
import {
  BillingRules,
  Funnel,
  GrowthPlans,
  InvoicesToSend,
  Onboardings,
  WaitingProposals,
} from "./_components/Overview";
import { dealHref, PipelineBoard, PipelineTable } from "./_components/Pipeline";
import { RoutingQueue } from "./_components/Routing";
import { salesAccess } from "./_lib/access";
import {
  type CallWindow,
  loadDeal,
  loadPipeline,
  loadPlannedCalls,
  PIPELINE_LIMIT,
} from "./_lib/data";
import { loadRouting } from "./_lib/leads";
import {
  loadCallOwners,
  loadFunnel,
  loadLatestPlans,
  loadLatestProposals,
  loadMinimums,
  loadMonthInvoices,
  loadOnboardings,
  loadServiceNames,
} from "./_lib/overview";
import { byStage, planRows } from "./_lib/overview-model";
import { SHOWS, type Show } from "./_lib/stages";

export const metadata: Metadata = { title: "Sales pipeline · Kiganto OS" };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function one(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

const LEDE =
  "Lead, sales call, C1, C2, growth plan, proposal, pro forma invoice, payment, SOW, then onboarding. Whoever takes a C1 or C2 claims it here, so it is always clear who has the lead. C1 is the discovery call, C2 the clarification call.";

/**
 * /sales (docs/09 §4, P:1405-1418): the calls to take, what waits for a reply
 * or an invoice, the growth plans, where deals drop, and every opportunity as
 * a table whose rows open in place, or as a board. Every filter is in the
 * URL. RLS decides the rows (G-04).
 */
export default async function SalesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireMe();
  const access = salesAccess(me.role);
  if (!access.see) {
    return (
      <Page>
        <PageHead title="Sales pipeline" lede={LEDE} />
        <NoAccess />
      </Page>
    );
  }
  const params = await searchParams;
  const current =
    SHOWS.find((item) => item.id === one(params.show)) ?? SHOWS[0];
  // A list of lost deals is read by its reasons, so it is always a table.
  const tableOnly = current.id === "lost" || current.id === "nurture";
  const board = one(params.layout) === "board";
  const calls: CallWindow =
    one(params.calls) === "today" || one(params.calls) === "tomorrow"
      ? (one(params.calls) as CallWindow)
      : "week";
  // Get started "Open your lead queue" (spec ROLE_STEPS). ?view=routing needs
  // nothing: the routing queue is the first thing on the page of Sales Ops.
  const mine = one(params.view) === "mine";
  const openCode = board && !tableOnly ? undefined : one(params.open);
  const href = (change: {
    show?: Show;
    board?: boolean;
    calls?: CallWindow;
    mine?: boolean;
    open?: string | null;
  }) => {
    const next = new URLSearchParams({
      show: change.show ?? current.id,
      calls: change.calls ?? calls,
    });
    if (change.board ?? board) next.set("layout", "board");
    if (change.mine ?? mine) next.set("view", "mine");
    if (change.open) next.set("open", change.open);
    return `/sales?${next.toString()}`;
  };

  const now = new Date();
  const month = istDateKey(now).slice(0, 7);
  const billing = billingAccess(me.role);
  const everyOpen = current.id === "open" && !mine;
  const [
    pipeline,
    otherOpen,
    planned,
    routing,
    opened,
    funnel,
    invoices,
    minimums,
    services,
  ] = await Promise.all([
    loadPipeline(current.id, mine),
    everyOpen ? null : loadPipeline("open"),
    loadPlannedCalls(calls, now),
    access.seesRouting ? loadRouting() : null,
    openCode ? loadDeal(openCode) : null,
    loadFunnel(),
    billing === "none" ? null : loadMonthInvoices(month),
    access.seesPrices ? loadMinimums() : null,
    loadServiceNames(),
  ]);
  // The blocks above the list are about every open deal, whatever the list shows.
  const open = everyOpen ? pipeline : otherOpen;
  const openIds = (open?.rows ?? []).map((row) => row.id);
  const shownIds = (pipeline?.rows ?? []).map((row) => row.id);
  const onboarding = (open?.rows ?? []).filter(
    (row) => row.stage === "onboarding",
  );
  const [proposals, plans, callOwners, onboardingStates, alerts] =
    await Promise.all([
      loadLatestProposals([...openIds, ...shownIds]),
      loadLatestPlans(openIds),
      loadCallOwners(shownIds),
      loadOnboardings(onboarding),
      loadAlertBadges("opportunity", shownIds),
    ]);

  // P2-T09. First on the page for Sales Ops, whose work it is.
  const queue = access.seesRouting ? (
    <RoutingQueue routing={routing} canRoute={access.assignOwner} now={now} />
  ) : null;
  const names = open?.names ?? {};
  const asBoard = board && !tableOnly;
  const inList =
    opened?.state === "found" &&
    (pipeline?.rows ?? []).some((row) => row.code === opened.deal.code);
  const openedDeal =
    opened?.state === "found"
      ? {
          code: opened.deal.code,
          content: <DealOpened page={opened} access={access} now={now} />,
        }
      : null;

  return (
    <Page>
      <PageHead
        above={<PageBar pageKey="sales" />}
        title="Sales pipeline"
        lede={LEDE}
        actions={
          <>
            <SavedViews page="sales" />
            {access.edit ? (
              <Link href="/sales/new" className={buttonVariants()}>
                <Plus aria-hidden="true" />
                New lead
              </Link>
            ) : null}
          </>
        }
      >
        {mine ? (
          <p className="text-sm">
            The list shows only your deals.{" "}
            <a href="#deals" className="text-link underline underline-offset-4">
              Go to your deals
            </a>
          </p>
        ) : null}
      </PageHead>

      {me.role === "sales_ops" ? queue : null}
      <CallsBoard
        load={planned}
        which={calls}
        hrefFor={(which) => href({ calls: which })}
        canClaim={access.edit}
        now={now}
      />
      {me.role === "sales_ops" ? null : queue}

      {open?.cut ? (
        <p role="status" className="text-status-attention text-sm">
          There are more than {PIPELINE_LIMIT} open deals. The blocks below
          count the {PIPELINE_LIMIT} that have been in their stage the longest.
        </p>
      ) : null}
      <Cols
        equal
        main={
          <WaitingProposals
            deals={open?.rows ?? null}
            latest={proposals}
            names={names}
            canEdit={access.edit}
            now={now}
          />
        }
        side={
          billing === "none" ? null : (
            <InvoicesToSend
              load={invoices}
              month={month}
              monthName={monthText(month)}
              canSend={canMarkSent(billing)}
              canAdd={billing === "write"}
            />
          )
        }
      />
      <GrowthPlans
        rows={open && plans ? planRows(open.rows, plans.plans) : null}
        open={openIds.length}
        names={plans?.names ?? {}}
        canEdit={access.edit}
        now={now}
      />
      <Cols
        equal
        main={<Funnel steps={funnel} />}
        side={
          access.seesPrices ? (
            <BillingRules
              deals={open?.rows ?? null}
              latest={proposals}
              minimums={minimums}
            />
          ) : null
        }
      />

      <Section
        id="deals"
        title="Every opportunity"
        card={false}
        className="scroll-mt-20"
      >
        <nav
          aria-label="Deal views"
          className="flex flex-wrap items-center gap-2"
        >
          {SHOWS.map((item) => (
            <Link
              key={item.id}
              href={href({ show: item.id })}
              scroll={false}
              aria-current={item.id === current.id ? "page" : undefined}
              className={pillClass(item.id === current.id)}
            >
              {item.label}
            </Link>
          ))}
          <Link
            href={href({ mine: !mine })}
            scroll={false}
            className={pillClass()}
          >
            {mine ? "Show everyone's deals" : "Show only my deals"}
          </Link>
          {tableOnly ? null : (
            <Link
              href={href({ board: !board })}
              scroll={false}
              className={pillClass()}
            >
              {board ? "Show as table" : "Show as board"}
            </Link>
          )}
        </nav>
        {opened?.state === "found" && !inList ? (
          <p role="status" className="text-sm" data-opened-elsewhere="">
            {opened.deal.company_name} is not in this list. Its stage is{" "}
            {enumLabel("opp_stage", opened.deal.stage)}.{" "}
            <Link
              href={dealHref(opened.deal.code)}
              className="text-link underline underline-offset-4"
            >
              Open the deal
            </Link>
          </p>
        ) : opened && opened.state !== "found" ? (
          <p role="status" className="text-status-attention text-sm">
            {opened.state === "error"
              ? `Deal ${openCode} could not be opened here. Try again in a moment.`
              : `There is no deal ${openCode} that you can see.`}
          </p>
        ) : null}
        {pipeline === null ? (
          <ErrorState description="The deals could not be loaded. Nothing that was saved is lost. Try again in a moment." />
        ) : pipeline.rows.length === 0 ? (
          <EmptyState
            title={mine ? "No deals of yours here" : current.empty}
            icon={Target}
            headingLevel={3}
          >
            {mine
              ? "Deals show here when you own them or are their Account Manager."
              : current.hint}
          </EmptyState>
        ) : (
          <>
            {pipeline.cut ? (
              <p role="status" className="text-status-attention text-sm">
                Showing the {PIPELINE_LIMIT} deals that have been in their stage
                the longest. There are more.
              </p>
            ) : null}
            {asBoard ? (
              <PipelineBoard
                rows={pipeline.rows}
                names={pipeline.names}
                alerts={alerts}
                now={now}
                stages={current.stages}
                caption={current.label}
              />
            ) : (
              <PipelineTable
                rows={byStage(pipeline.rows)}
                names={pipeline.names}
                alerts={alerts}
                now={now}
                show={current.id}
                caption={current.label}
                facts={{ proposals, calls: callOwners, services }}
                seesPrices={access.seesPrices}
                openHref={(code) => href({ open: code })}
                opened={openedDeal}
              />
            )}
          </>
        )}
      </Section>

      <Onboardings deals={onboarding} states={onboardingStates} names={names} />
    </Page>
  );
}
