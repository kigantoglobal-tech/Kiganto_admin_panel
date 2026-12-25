import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  createInvoice,
  editInvoice,
  markInvoiceNotSent,
  markInvoiceSent,
  recordPayment,
  voidInvoice,
} from "./actions";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: (path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  },
}));

type Result = {
  data: unknown;
  error: { code: string; message?: string } | null;
};
const calls: [string, ...unknown[]][] = [];
let results: Record<string, Result>;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) => done(results[table]),
      };
      for (const name of [
        "insert",
        "update",
        "eq",
        "in",
        "select",
        "single",
        "maybeSingle",
      ])
        chain[name] = (...args: unknown[]) => {
          calls.push([name, ...args]);
          return chain;
        };
      return chain;
    },
  }),
}));

const ID = "d0000000-0000-4000-8000-000000000001";
const CONTRACT = "c0000000-0000-4000-8000-000000000001";
const BRAND = "b0000000-0000-4000-8000-000000000001";

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [k, v] of Object.entries(values)) data.set(k, v);
  return data;
}
const sent = (name: string) => calls.filter(([n]) => n === name);
const DETAILS = {
  number: "KG/26/1",
  period_month: "2026-12",
  issued_on: "2026-12-01",
  due_on: "",
  amount: "1,25,000.50",
  gst: "22500.09",
  pdf_url: "",
};

beforeEach(() => {
  calls.length = 0;
  requireMe.mockReset();
  requireMe.mockResolvedValue(meFor("finance", "finance"));
  results = {
    invoices: { data: [{ id: ID }], error: null },
    contracts: { data: { id: CONTRACT, brand_id: BRAND }, error: null },
    payments: { data: null, error: null },
  };
});

it.each([
  createInvoice,
  editInvoice,
  markInvoiceSent,
  markInvoiceNotSent,
  voidInvoice,
  recordPayment,
])("checks the session before anything (%o)", async (action) => {
  requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
  await expect(action({}, form({}))).rejects.toThrow("NEXT_REDIRECT /login");
  expect(calls).toEqual([]);
});

describe("createInvoice", () => {
  it("stores paise, works out the total and takes the brand from the contract", async () => {
    results.invoices = { data: { id: ID }, error: null };
    await expect(
      createInvoice(
        {},
        form({
          ...DETAILS,
          bill_to: `contract:${CONTRACT}`,
          kind: "tax_invoice",
        }),
      ),
    ).rejects.toThrow(`NEXT_REDIRECT /billing/${ID}`);
    expect(sent("insert")).toEqual([
      [
        "insert",
        {
          kind: "tax_invoice",
          number: "KG/26/1",
          period_month: "2026-12-01",
          issued_on: "2026-12-01",
          due_on: null,
          amount: 12500050,
          gst: 2250009,
          total: 14750059,
          pdf_url: null,
          brand_id: BRAND,
          contract_id: CONTRACT,
        },
      ],
    ]);
  });

  it("keeps an empty GST, and so the total, missing", async () => {
    results.invoices = { data: { id: ID }, error: null };
    await expect(
      createInvoice(
        {},
        form({
          ...DETAILS,
          gst: "",
          bill_to: `brand:${BRAND}`,
          kind: "pro_forma",
        }),
      ),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(sent("insert")[0][1]).toMatchObject({
      gst: null,
      total: null,
      brand_id: BRAND,
      contract_id: null,
    });
  });

  it("refuses bad input without a write, and keeps what was typed", async () => {
    const state = await createInvoice(
      {},
      form({
        ...DETAILS,
        amount: "0",
        due_on: "2026-11-30",
        pdf_url: "javascript:alert(1)",
        bill_to: "",
        kind: "tax_invoice",
      }),
    );
    expect(Object.keys(state.fields ?? {}).sort()).toEqual([
      "amount",
      "bill_to",
      "pdf_url",
    ]);
    expect(state.values?.number).toBe("KG/26/1");
    expect(calls).toEqual([]);
  });

  it("says in plain words why the database refused", async () => {
    results.invoices = {
      data: null,
      error: {
        code: "42501",
        message: "invoices.brand_id: an internal brand is not invoiced",
      },
    };
    const state = await createInvoice(
      {},
      form({ ...DETAILS, bill_to: `brand:${BRAND}`, kind: "tax_invoice" }),
    );
    expect(state.error).toBe("Internal brands are not invoiced.");
  });
});

describe("invoice changes", () => {
  it("refuses a due date before the issue date", async () => {
    const state = await editInvoice(
      {},
      form({ ...DETAILS, id: ID, due_on: "2026-11-30" }),
    );
    expect(state.fields?.due_on).toMatch(/on or after the issue date/);
    expect(calls).toEqual([]);
  });

  it("marks sent only what is not sent, and never sends sent_by", async () => {
    await expect(
      markInvoiceSent({}, form({ id: ID, sent_on: "2026-12-02" })),
    ).resolves.toEqual({ saved: true });
    expect(sent("update")).toEqual([
      ["update", { status: "sent", sent_on: "2026-12-02" }],
    ]);
    expect(sent("in")).toEqual([["in", "status", ["draft", "not_sent"]]]);
  });

  it("refuses a sent date in the future", async () => {
    const state = await markInvoiceSent(
      {},
      form({ id: ID, sent_on: "2999-01-01" }),
    );
    expect(state.fields?.sent_on).toMatch(/not in the future/);
    expect(calls).toEqual([]);
  });

  it("an update that matched no row is not a success", async () => {
    results.invoices = { data: [], error: null };
    const state = await markInvoiceNotSent({}, form({ id: ID }));
    expect(state.saved).toBeUndefined();
    expect(state.error).toMatch(/has changed, or you cannot change it/);
  });

  it("voids only after the box is ticked", async () => {
    const refused = await voidInvoice({}, form({ id: ID }));
    expect(refused.fields?.confirm).toBeTruthy();
    expect(calls).toEqual([]);
    await expect(
      voidInvoice({}, form({ id: ID, confirm: "yes" })),
    ).resolves.toEqual({ saved: true });
    expect(sent("update")).toEqual([["update", { status: "void" }]]);
  });
});

describe("recordPayment", () => {
  const payment = {
    id: ID,
    amount: "500",
    received_on: "2026-12-02",
    method: "upi",
    reference: "UTR 12345",
  };
  it("adds the payment in paise", async () => {
    await expect(recordPayment({}, form(payment))).resolves.toEqual({
      saved: true,
    });
    expect(sent("insert")).toEqual([
      [
        "insert",
        {
          invoice_id: ID,
          amount: 50000,
          received_on: "2026-12-02",
          method: "upi",
          reference: "UTR 12345",
        },
      ],
    ]);
  });

  it.each([
    [{ reference: "0000 0000 0000 0000" }, "reference"],
    [{ received_on: "2999-01-01" }, "received_on"],
    [{ received_on: "" }, "received_on"],
    [{ amount: "-5" }, "amount"],
    [{ method: "barter" }, "method"],
  ])("refuses %o (G-07, dates, amounts)", async (change, field) => {
    const state = await recordPayment({}, form({ ...payment, ...change }));
    expect(Object.keys(state.fields ?? {})).toEqual([field]);
    expect(calls).toEqual([]);
  });
});
