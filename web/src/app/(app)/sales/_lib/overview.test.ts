import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { PipelineRow } from "./data";
import {
  INVOICES_SHOWN,
  loadFunnel,
  loadLatestProposals,
  loadMinimums,
  loadMonthInvoices,
  loadOnboardings,
} from "./overview";

vi.mock("@/lib/auth/require-me", () => ({
  requireMe: async () => meFor("sales_head"),
}));
const billing = {
  loadDueInvoices: vi.fn(),
  loadContracts: vi.fn(),
  loadMonthlyFees: vi.fn(),
};
vi.mock("@/app/(app)/billing/_lib/data", () => ({
  loadDueInvoices: (...args: unknown[]) => billing.loadDueInvoices(...args),
  loadContracts: (...args: unknown[]) => billing.loadContracts(...args),
  loadMonthlyFees: (...args: unknown[]) => billing.loadMonthlyFees(...args),
}));

type Answer = { data: unknown; error?: unknown; count?: number };
let answers: Record<string, Answer | ((args: unknown[]) => Answer)> = {};
let reads: { name: string; steps: [string, unknown[]][] }[] = [];
/** Answers by table or function, and keeps the filters of each read. */
function chain(name: string, args: unknown[] = []) {
  const read = { name, steps: [["call", args]] as [string, unknown[]][] };
  reads.push(read);
  const proxy: unknown = new Proxy(
    {},
    {
      get: (_, step: string) =>
        step === "then"
          ? (resolve: (value: unknown) => void) => {
              const answer = answers[name];
              resolve({
                error: null,
                ...(typeof answer === "function"
                  ? answer(args)
                  : (answer ?? { data: [] })),
              });
            }
          : (...given: unknown[]) => {
              read.steps.push([step, given]);
              return proxy;
            },
    },
  );
  return proxy;
}
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => chain(table),
    rpc: (name: string, args: unknown) => chain(name, [args]),
  }),
}));

beforeEach(() => {
  answers = {};
  reads = [];
  billing.loadDueInvoices.mockReset().mockResolvedValue([]);
  billing.loadContracts.mockReset().mockResolvedValue([]);
  billing.loadMonthlyFees.mockReset().mockResolvedValue(new Map());
});

describe("reads in parts", () => {
  it("asks for each deal once, at most 100 in one address, and one failed part fails the whole", async () => {
    const ids = Array.from({ length: 150 }, (_, index) => `d${index}`);
    await loadLatestProposals([...ids, ...ids]);
    const parts = reads.map(
      (read) => read.steps.find(([step]) => step === "in")?.[1][1] as string[],
    );
    expect(parts.map((part) => part.length)).toEqual([100, 50]);
    answers.proposals_public = { data: null, error: { code: "x" } };
    expect(await loadLatestProposals(["d1"])).toBeNull();
    // No deals is an answer, not a failure.
    expect(await loadLatestProposals([])).toEqual(new Map());
  });
});

describe("what could not be read is null, never 0", () => {
  it("the steps and the smallest amounts", async () => {
    answers.sales_funnel = { data: null, error: { code: "42501" } };
    expect(await loadFunnel()).toBeNull();
    answers.settings = { data: null };
    expect(await loadMinimums()).toBeNull();
    answers.settings = { data: { value: { min_per_deed_paise: 5 } } };
    expect(await loadMinimums()).toEqual({ monthly: null, deed: 5 });
  });
  it("the invoices, when either half fails", async () => {
    answers.invoices = { data: null, count: 4 };
    expect(await loadMonthInvoices("2027-01")).toMatchObject({
      sent: 4,
      unsent: 0,
    });
    billing.loadDueInvoices.mockResolvedValue(null);
    expect(await loadMonthInvoices("2027-01")).toBeNull();
  });
});

describe("the invoices of a month", () => {
  it("counts all, shows the first, and those that can be sent now come first", async () => {
    answers.invoices = { data: null, count: 0 };
    billing.loadDueInvoices.mockResolvedValue(
      Array.from({ length: INVOICES_SHOWN + 2 }, (_, index) => ({
        contract_id: `k${index}`,
        brand_id: `b${index}`,
        due_by: null,
        invoice_id: index === INVOICES_SHOWN + 1 ? "i1" : null,
      })),
    );
    const load = await loadMonthInvoices("2027-01");
    expect(load?.unsent).toBe(INVOICES_SHOWN + 2);
    expect(load?.rows).toHaveLength(INVOICES_SHOWN);
    expect(load?.rows[0].invoice_id).toBe("i1");
  });
});

describe("the onboarding of each deal", () => {
  const deal = (id: string, brand_id: string | null) =>
    ({ id, brand_id }) as PipelineRow;
  it("tells a brand that is not theirs from a missing checklist and a failed read", async () => {
    const calls: unknown[] = [];
    answers.brands = { data: [{ id: "b1" }, { id: "b3" }] };
    answers.onboarding_progress = ([args]) => {
      calls.push(args);
      return { data: [{ opportunity_id: "running", done: 2, total: 3 }] };
    };
    const deals = [
      deal("running", "b1"),
      deal("not-theirs", "b2"),
      deal("empty", "b3"),
      deal("no-brand", null),
    ];
    expect(Object.fromEntries(await loadOnboardings(deals))).toEqual({
      running: { state: "started", done: 2, total: 3 },
      "not-theirs": { state: "hidden" },
      empty: { state: "none" },
      "no-brand": { state: "none" },
    });
    // One call for all of them.
    expect(calls).toEqual([{ p_opportunity_ids: ["running", "empty"] }]);
    answers.onboarding_progress = { data: null, error: { code: "x" } };
    expect(Object.fromEntries(await loadOnboardings(deals))).toMatchObject({
      running: { state: "error" },
      "not-theirs": { state: "hidden" },
      "no-brand": { state: "none" },
    });
  });
});
