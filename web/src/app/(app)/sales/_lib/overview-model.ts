import type { EnumValue } from "@/lib/enums";
import type { PipelineRow } from "./data";
import { PIPELINE, type Stage } from "./stages";

/** The counting of /sales, without a database: what is waiting, what is low, where deals drop. */

export interface LatestProposal {
  id: string;
  opportunity_id: string;
  version: number;
  status: EnumValue<"proposal_status">;
  /** Null without a price, and for who may not see one. */
  value: number | null;
  monthly_value: number | null;
  term_months: number | null;
  below_billing_rule: boolean | null;
  sent_at: string | null;
  follow_up_due_on: string | null;
}

export interface LatestPlan {
  id: string;
  opportunity_id: string;
  version: number | null;
  prepared_by: string | null;
  presented_by: string | null;
  presented_on: string | null;
  proposed_actions: string | null;
  file_url: string | null;
}

/** One row of public.sales_funnel. */
export interface FunnelStep {
  step: number;
  stage: Stage;
  optional: boolean;
  /** Deals that came at least this far. */
  reached: number;
  lost_here: number;
  /** Of the deals decided at this step, the share that was lost. Null when none is decided. */
  lost_pct: number | null;
  deals: number;
  left_out: number;
}

export interface Minimums {
  monthly: number | null;
  deed: number | null;
}

export type OnboardingState =
  | { state: "started"; done: number; total: number }
  /** No checklist recorded. */
  | { state: "none" }
  /** The deal has a brand this person does not open (docs/04 §3). */
  | { state: "hidden" }
  | { state: "error" };

/** The highest version of each deal. */
export function latestByDeal<
  T extends { opportunity_id: string; version: number | null },
>(rows: readonly T[]): Map<string, T> {
  const latest = new Map<string, T>();
  for (const row of rows) {
    const known = latest.get(row.opportunity_id);
    if (!known || (row.version ?? 0) > (known.version ?? 0))
      latest.set(row.opportunity_id, row);
  }
  return latest;
}

/** Where a stage stands in the pipeline; lost and nurture come after it. */
export function stageRank(stage: Stage): number {
  const at = PIPELINE.indexOf(stage);
  return at === -1 ? PIPELINE.length : at;
}

/** In the order of the pipeline (P:1407); within a stage the order they came in stays. */
export function byStage<T extends { stage: Stage }>(rows: readonly T[]): T[] {
  return [...rows].sort((a, b) => stageRank(a.stage) - stageRank(b.stage));
}

/** The whole deed: its total, else monthly times months, as private.proposal_below_rule counts it. */
export function deedOf(
  proposal: Pick<LatestProposal, "value" | "monthly_value" | "term_months">,
): number | null {
  if (proposal.value !== null) return proposal.value;
  if (proposal.monthly_value === null) return null;
  return proposal.monthly_value * Math.max(proposal.term_months ?? 1, 1);
}

export interface DealProposal {
  deal: PipelineRow;
  proposal: LatestProposal;
}

const withProposal = (
  deals: readonly PipelineRow[],
  latest: ReadonlyMap<string, LatestProposal>,
): DealProposal[] =>
  deals.flatMap((deal) => {
    const proposal = latest.get(deal.id);
    return proposal ? [{ deal, proposal }] : [];
  });

/** Sent, and no answer yet; the follow-up that is due first on top, one without a date last. */
export function waitingProposals(
  deals: readonly PipelineRow[],
  latest: ReadonlyMap<string, LatestProposal>,
): DealProposal[] {
  const due = (row: DealProposal) => row.proposal.follow_up_due_on ?? "9999";
  return withProposal(deals, latest)
    .filter((row) => row.proposal.status === "sent")
    .sort((a, b) => due(a).localeCompare(due(b)));
}

/** Open deals whose latest proposal the database marks as under a minimum, and how many have no price to check. */
export function underMinimum(
  deals: readonly PipelineRow[],
  latest: ReadonlyMap<string, LatestProposal>,
): { low: DealProposal[]; unpriced: number } {
  return {
    low: withProposal(deals, latest).filter(
      (row) => row.proposal.below_billing_rule === true,
    ),
    unpriced: deals.filter(
      (deal) => (latest.get(deal.id)?.below_billing_rule ?? null) === null,
    ).length,
  };
}

/** Under this many deals one lost deal decides the "weakest step", so none is named. */
export const ENOUGH_DEALS = 10;

/** The step that loses the largest share of the deals decided there; the first one when two are equal. */
export function weakestStep(steps: readonly FunnelStep[]): FunnelStep | null {
  if ((steps[0]?.deals ?? 0) < ENOUGH_DEALS) return null;
  let weakest: FunnelStep | null = null;
  for (const step of steps)
    if (Number(step.lost_pct ?? 0) > Number(weakest?.lost_pct ?? 0))
      weakest = step;
  return weakest;
}

export interface PlanRow {
  deal: PipelineRow;
  plan: LatestPlan | null;
}

/** Deals that reached the growth plan stage, and earlier ones that have a plan already. */
export function planRows(
  deals: readonly PipelineRow[],
  latest: ReadonlyMap<string, LatestPlan>,
): PlanRow[] {
  return byStage(deals)
    .map((deal) => ({ deal, plan: latest.get(deal.id) ?? null }))
    .filter(
      ({ deal, plan }) =>
        plan !== null || stageRank(deal.stage) >= stageRank("growth_plan"),
    );
}

export type StepState = "done" | "now" | "skipped" | "to_come";

/**
 * The steps of a deal for the line on its page. Negotiation is optional
 * (docs/02 F3): it counts as passed only when the history has it.
 * A lost or parked deal stands where it stopped; without that stage recorded
 * nothing is marked.
 */
export function dealSteps(
  deal: { stage: Stage; lost_at_stage: Stage | null },
  moves: readonly { from_stage: Stage | null; to_stage: Stage }[],
): { stage: Stage; state: StepState }[] {
  const out = deal.stage === "lost" || deal.stage === "nurture";
  const stopped = out
    ? (deal.lost_at_stage ??
      [...moves].reverse().find((move) => move.to_stage === deal.stage)
        ?.from_stage ??
      null)
    : deal.stage;
  const at = stopped === null ? -1 : PIPELINE.indexOf(stopped);
  return PIPELINE.map((stage, index) => ({
    stage,
    state:
      index > at
        ? "to_come"
        : index === at
          ? "now"
          : stage === "negotiation" &&
              !moves.some((move) => move.to_stage === stage)
            ? "skipped"
            : "done",
  }));
}
