import { describe, expect, it } from "vitest";
import type { PipelineRow } from "./data";
import {
  byStage,
  dealSteps,
  deedOf,
  type FunnelStep,
  latestByDeal,
  type LatestPlan,
  type LatestProposal,
  planRows,
  underMinimum,
  waitingProposals,
  weakestStep,
} from "./overview-model";
import type { Stage } from "./stages";

const deal = (id: string, stage: Stage = "proposal") =>
  ({ id, stage }) as PipelineRow;
const proposal = (
  id: string,
  change: Partial<LatestProposal> = {},
): LatestProposal => ({
  id: `p-${id}`,
  opportunity_id: id,
  version: 1,
  status: "sent",
  value: null,
  monthly_value: null,
  term_months: null,
  below_billing_rule: null,
  sent_at: null,
  follow_up_due_on: null,
  ...change,
});
const latest = (...rows: LatestProposal[]) => latestByDeal(rows);

describe("proposals", () => {
  it("only the highest version of a deal counts", () => {
    const rows = [
      proposal("a", { version: 2, status: "drafting" }),
      proposal("a", { version: 3, status: "rejected" }),
      proposal("a", { version: 1 }),
    ];
    expect(latestByDeal(rows).get("a")?.version).toBe(3);
    // Version 1 is still marked as sent, but nobody waits for its answer.
    expect(waitingProposals([deal("a")], latestByDeal(rows))).toEqual([]);
  });
  it("wait with the earliest follow-up first and one without a date last", () => {
    const rows = waitingProposals(
      ["a", "b", "c", "d"].map((id) => deal(id)),
      latest(
        proposal("a"),
        proposal("b", { follow_up_due_on: "2027-01-09" }),
        proposal("c", { follow_up_due_on: "2027-01-02" }),
        proposal("d", { status: "accepted" }),
        proposal("not-open", { follow_up_due_on: "2027-01-01" }),
      ),
    );
    expect(rows.map((row) => row.deal.id)).toEqual(["c", "b", "a"]);
  });
  it("the deed is the total, else monthly times the term, and never a made-up 0", () => {
    const amounts = { value: null, monthly_value: null, term_months: null };
    expect(deedOf(amounts)).toBeNull();
    expect(deedOf({ ...amounts, term_months: 6 })).toBeNull();
    expect(deedOf({ ...amounts, monthly_value: 500 })).toBe(500);
    expect(deedOf({ ...amounts, monthly_value: 500, term_months: 6 })).toBe(
      3000,
    );
    expect(deedOf({ value: 900, monthly_value: 500, term_months: 6 })).toBe(
      900,
    );
  });
  it("under the minimum is the database's answer; without a price a deal is not checked, not fine", () => {
    const check = underMinimum(
      ["low", "fine", "no-price", "no-proposal"].map((id) => deal(id)),
      latest(
        proposal("low", { below_billing_rule: true }),
        proposal("fine", { below_billing_rule: false }),
        proposal("no-price"),
      ),
    );
    expect(check.low.map((row) => row.deal.id)).toEqual(["low"]);
    expect(check.unpriced).toBe(2);
  });
});

describe("growth plans", () => {
  it("lists deals that reached the stage and earlier ones with a plan, in the order of the pipeline", () => {
    const plan = { id: "g", opportunity_id: "early", version: 1 } as LatestPlan;
    const rows = planRows(
      [deal("sow", "sow"), deal("lead", "lead"), deal("early", "c2")],
      latestByDeal([plan]),
    );
    expect(rows).toEqual([
      { deal: deal("early", "c2"), plan },
      { deal: deal("sow", "sow"), plan: null },
    ]);
  });
});

describe("the weakest step", () => {
  const steps = (deals: number, ...lost: (number | null)[]) =>
    lost.map((lost_pct, index) => ({
      step: index + 1,
      lost_pct,
      deals,
    })) as FunnelStep[];
  it("is the largest share lost of the deals decided there", () => {
    expect(weakestStep(steps(12, 5, null, 25, 25, 10))?.step).toBe(3);
  });
  it("is not named for a handful of deals, nor when nothing was lost", () => {
    expect(weakestStep(steps(9, 5, 50))).toBeNull();
    expect(weakestStep(steps(12, 0, null))).toBeNull();
    expect(weakestStep([])).toBeNull();
  });
});

describe("the steps of a deal", () => {
  const states = (
    value: { stage: Stage; lost_at_stage: Stage | null },
    moves: { from_stage: Stage | null; to_stage: Stage }[] = [],
  ) =>
    Object.fromEntries(
      dealSteps(value, moves).map(({ stage, state }) => [stage, state]),
    );
  it("negotiation is passed only when the deal was there", () => {
    const at = { stage: "payment" as const, lost_at_stage: null };
    expect(states(at)).toMatchObject({
      proposal: "done",
      negotiation: "skipped",
      payment: "now",
      sow: "to_come",
    });
    expect(
      states(at, [{ from_stage: "proposal", to_stage: "negotiation" }]),
    ).toMatchObject({ negotiation: "done" });
  });
  it("a lost or parked deal stands where it stopped; not known marks nothing", () => {
    expect(states({ stage: "lost", lost_at_stage: "c2" })).toMatchObject({
      c1: "done",
      c2: "now",
      growth_plan: "to_come",
    });
    const parked = { stage: "nurture" as const, lost_at_stage: null };
    expect(
      states(parked, [{ from_stage: "c1", to_stage: "nurture" }]),
    ).toMatchObject({ lead: "done", c1: "now" });
    expect(new Set(Object.values(states(parked)))).toEqual(
      new Set(["to_come"]),
    );
  });
});

it("the list goes by stage and keeps its order within one", () => {
  expect(
    byStage([
      deal("n", "nurture"),
      deal("b", "c1"),
      deal("a", "lead"),
      deal("c", "c1"),
    ]).map((row) => row.id),
  ).toEqual(["a", "b", "c", "n"]);
});
