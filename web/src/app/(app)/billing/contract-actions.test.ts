import { beforeEach, describe, expect, it, vi } from "vitest";
import { CHANGED } from "@/app/(app)/sales/_lib/errors";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { feesApart } from "./_lib/contracts";
import { correctContract, correctContractService } from "./contract-actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

type Result = {
  data: unknown;
  error: { code: string; message?: string } | null;
};
const calls: [string, ...unknown[]][] = [];
let results: Result[];
const next = () => results.shift() ?? { data: null, error: null };
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) => done(next()),
      };
      for (const name of ["update", "eq", "is", "select", "maybeSingle"])
        chain[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return chain;
        };
      return chain;
    },
  }),
}));

const ID = "72000000-0000-4000-8000-000000000001";
const LINE = "72000000-0000-4000-8000-000000000002";
const FIELDS = {
  number: " KG-9 ",
  start_on: "2024-04-01",
  end_on: "",
  term_months: "12",
  monthly_fee: "45,000.50",
  one_time_fee: "",
  gst_rate: "5",
  payment_terms_days: "30",
};
const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
const sent = (name: string) => calls.filter(([n]) => n === name);

beforeEach(() => {
  calls.length = 0;
  results = [{ data: [{ updated_at: "v2" }], error: null }];
  requireMe.mockReset();
  as("sales_head");
});

describe("correcting a contract without a deal", () => {
  it("checks the session before anything", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(correctContract("a", ID, FIELDS, "v1")).rejects.toThrow();
    await expect(
      correctContractService("a", ID, LINE, FIELDS, "v1"),
    ).rejects.toThrow();
    expect(calls).toEqual([]);
  });

  it("the Head of Sales changes number, dates and fees, in paise, and only the version that was seen", async () => {
    expect(await correctContract("a", ID, FIELDS, "v1")).toEqual({
      ok: true,
      message: "Contract saved.",
      base: "v2",
    });
    expect(sent("update")).toEqual([
      [
        "update",
        {
          number: "KG-9",
          start_on: "2024-04-01",
          end_on: null,
          term_months: 12,
          monthly_fee: 4500050,
          one_time_fee: null,
        },
      ],
    ]);
    expect(sent("eq")).toEqual([
      ["eq", "id", ID],
      ["eq", "updated_at", "v1"],
    ]);
    expect(sent("is")).toEqual([["is", "opportunity_id", null]]);
  });

  it("leaves the last day of an ended contract alone, whose form has none", async () => {
    const { end_on, ...fields } = FIELDS;
    expect(end_on).toBe("");
    await correctContract("a", ID, fields, "v1");
    expect(sent("update")[0][1]).not.toHaveProperty("end_on");
  });

  it("corrects the performance terms, and keeps what the file wrote beside them", async () => {
    results.unshift({
      data: {
        pricing_model: "performance",
        performance_terms: { rate: 5, basis: "leads", floor: "x" },
      },
      error: null,
    });
    await correctContract(
      "a",
      ID,
      {
        ...FIELDS,
        pricing_model: "performance",
        perf_rate: "10",
        perf_basis: "ad_spend_pct",
        perf_cap: "1,000",
      },
      "v1",
    );
    expect(sent("update")[0][1]).toMatchObject({
      pricing_model: "performance",
      performance_terms: {
        floor: "x",
        rate: 10,
        basis: "ad_spend_pct",
        cap_paise: 100_000,
      },
    });
  });

  it("Finance changes number, GST and payment terms, and no fee", async () => {
    as("finance");
    await correctContract("a", ID, FIELDS, "v1");
    expect(sent("update")).toEqual([
      ["update", { number: "KG-9", gst_rate: 5, payment_terms_days: 30 }],
    ]);
    calls.length = 0;
    expect(
      await correctContract(
        "a",
        ID,
        { ...FIELDS, gst_rate: "40.5", payment_terms_days: "181" },
        "v1",
      ),
    ).toMatchObject({
      ok: false,
      fields: {
        gst_rate: "Enter a GST rate from 0 to 40.",
        payment_terms_days: "Enter whole days, from 0 to 180.",
      },
    });
    expect(calls).toEqual([]);
  });

  it("somebody else changed it, or the person may not", async () => {
    results = [
      { data: [], error: null },
      { data: { updated_at: "v3" }, error: null },
    ];
    expect(await correctContract("a", ID, FIELDS, "v1")).toEqual({
      ok: false,
      error: CHANGED,
    });
    results = [
      { data: [], error: null },
      { data: null, error: null },
    ];
    expect(await correctContract("a", ID, FIELDS, "v1")).toMatchObject({
      ok: false,
      error: expect.stringMatching(/came from a deal/),
    });
  });

  it.each(["business_head", "founder"] as const)(
    "%s changes both parts, with the limits of both (note 15)",
    async (role) => {
      as(role);
      await correctContract("a", ID, FIELDS, "v1");
      expect(sent("update")).toEqual([
        [
          "update",
          {
            number: "KG-9",
            start_on: "2024-04-01",
            end_on: null,
            term_months: 12,
            monthly_fee: 4500050,
            one_time_fee: null,
            gst_rate: 5,
            payment_terms_days: 30,
          },
        ],
      ]);
      calls.length = 0;
      expect(
        await correctContract(
          "a",
          ID,
          { ...FIELDS, end_on: "2024-03-01", gst_rate: "41" },
          "v1",
        ),
      ).toMatchObject({
        ok: false,
        fields: { gst_rate: "Enter a GST rate from 0 to 40." },
      });
      expect(calls).toEqual([]);
      expect(
        (await correctContractService("a", ID, LINE, FIELDS, "v1")).ok,
      ).not.toBe(undefined);
      expect(sent("from").length).toBeGreaterThan(0);
    },
  );

  it.each(["account_manager", "employee"] as const)(
    "%s changes nothing",
    async (role) => {
      as(role);
      expect((await correctContract("a", ID, FIELDS, "v1")).ok).toBe(false);
      expect((await correctContractService("a", ID, LINE, {}, "v1")).ok).toBe(
        false,
      );
      expect(calls).toEqual([]);
    },
  );

  it("shows the database's own sentence, never a detail", async () => {
    const own =
      "Another contract has this number already. Capitals, spaces and the kind of dash make no difference.";
    results = [{ data: null, error: { code: "P0001", message: own } }];
    expect(await correctContract("a", ID, FIELDS, "v1")).toEqual({
      ok: false,
      error: own,
    });
    results = [
      { data: null, error: { code: "42501", message: "row-level security" } },
    ];
    expect(await correctContract("a", ID, FIELDS, "v1")).toMatchObject({
      error: expect.stringMatching(/^Nothing was saved/),
    });
  });

  it("a service: its fees and dates, on a contract without a deal only", async () => {
    results = [
      { data: { id: ID }, error: null },
      { data: [{ updated_at: "v2" }], error: null },
    ];
    const values = {
      monthly_fee: "45000",
      one_time_fee: "",
      start_on: "2024-05-01",
      end_on: "",
    };
    expect(
      await correctContractService("a", ID, LINE, values, "v1"),
    ).toMatchObject({ ok: true, base: "v2" });
    expect(sent("update")).toEqual([
      [
        "update",
        {
          monthly_fee: 4500000,
          one_time_fee: null,
          start_on: "2024-05-01",
          end_on: null,
        },
      ],
    ]);
    results = [{ data: null, error: null }];
    calls.length = 0;
    expect((await correctContractService("a", ID, LINE, values, "v1")).ok).toBe(
      false,
    );
    expect(sent("update")).toEqual([]);
    expect(
      await correctContractService(
        "a",
        ID,
        LINE,
        { ...values, end_on: "2024-04-30" },
        "v1",
      ),
    ).toMatchObject({
      fields: { end_on: "The end date is before the start date." },
    });
  });
});

describe("services against the contract's fee", () => {
  const line = (monthly_fee: number | null, end_on: string | null = null) => ({
    id: "x",
    contract_id: ID,
    service_name: "SEO",
    monthly_fee,
    one_time_fee: null,
    start_on: null,
    end_on,
    updated_at: "v1",
  });
  it("compares running services that have a fee", () => {
    const own = { monthly_fee: 100, one_time_fee: null };
    const apart = (lines: ReturnType<typeof line>[]) =>
      feesApart({ ...own, lines }, "2027-01-01");
    expect(apart([line(60), line(40)])).toEqual([]);
    expect(apart([line(60), line(50, "2026-12-31"), line(40)])).toEqual([]);
    expect(apart([line(null)])).toEqual([]);
    expect(apart([line(60), line(null)])).toEqual([
      { fee: "monthly", lines: 60, contract: 100 },
    ]);
  });
});
