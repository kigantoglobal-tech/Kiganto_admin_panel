import { beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import {
  cancelPayment,
  createInvoice,
  editInvoice,
  editPayment,
  markInvoiceNotSent,
  markInvoiceSent,
  recordPayment,
  voidInvoice,
} from "./actions";
import { billingErrorMessage, hasAccountNumber } from "./_lib/schema";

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
/** Answers given first, one per query on the table. */
let queue: Record<string, Result[]>;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    from: (table: string) => {
      calls.push(["from", table]);
      const chain: Record<string, unknown> = {
        then: (done: (r: Result) => unknown) =>
          done(queue[table]?.shift() ?? results[table]),
      };
      for (const name of [
        "insert",
        "update",
        "eq",
        "in",
        "is",
        "neq",
        "limit",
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
  queue = { payments: [{ data: [], error: null }] };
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
  editPayment,
  cancelPayment,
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
    tds: "",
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
          tds: null,
          received_on: "2026-12-02",
          method: "upi",
          reference: "UTR 12345",
        },
      ],
    ]);
  });

  it.each([
    [{ reference: "0000 0000 0000 0000" }, "reference"],
    [{ reference: "card 4000000000000002" }, "reference"],
    [{ reference: "4000.0000.0000.0002" }, "reference"],
    [{ reference: "PAN AAAAA0000A" }, "reference"],
    [{ tds: "-1" }, "tds"],
    [{ received_on: "2999-01-01" }, "received_on"],
    [{ received_on: "" }, "received_on"],
    [{ amount: "-5" }, "amount"],
    [{ method: "barter" }, "method"],
  ])("refuses %o (G-07, dates, amounts)", async (change, field) => {
    const state = await recordPayment({}, form({ ...payment, ...change }));
    expect(Object.keys(state.fields ?? {})).toEqual([field]);
    expect(calls).toEqual([]);
  });

  it("sends the id the form made, and knows the same press again (P5, S-1)", async () => {
    const id = "0b9f2a34-5f0e-4a51-9a7c-0d6f1f2b3c4d";
    await recordPayment({}, form({ ...payment, once_id: id }));
    expect(sent("insert")[0][1]).toMatchObject({ id, invoice_id: ID });
    expect(
      billingErrorMessage({
        code: "23505",
        message:
          'duplicate key value violates unique constraint "payments_pkey"',
      }),
    ).toMatch(/^This was already saved the first time you pressed/);
  });

  it("keeps TDS apart from the amount received", async () => {
    await recordPayment({}, form({ ...payment, tds: "50.50" }));
    expect(sent("insert")[0][1]).toMatchObject({ amount: 50000, tds: 5050 });
  });

  it("warns about the same payment, and records it once confirmed (M-3)", async () => {
    queue.payments = [
      { data: [{ id: "p", reference: "utr–123 45" }], error: null },
    ];
    const state = await recordPayment({}, form(payment));
    expect(state.fields?.confirm_duplicate).toMatch(/already on this invoice/);
    expect(state.values?.amount).toBe("500");
    expect(sent("insert")).toEqual([]);
    expect(sent("is")).toEqual([["is", "cancelled_at", null]]);

    // The tick speaks for the figures it was asked about: another amount is asked about again.
    const ticked = { ...state.values, confirm_duplicate: "yes" };
    queue.payments = [
      { data: [{ id: "p", reference: "utr–123 45" }], error: null },
    ];
    const other = await recordPayment({}, form({ ...ticked, amount: "501" }));
    expect(other.fields?.confirm_duplicate).toMatch(/already on this invoice/);
    expect(other.values?.confirm_duplicate).toBe("");
    expect(sent("insert")).toEqual([]);

    queue.payments = [];
    await expect(recordPayment({}, form(ticked))).resolves.toEqual({
      saved: true,
    });
    expect(sent("insert")).toHaveLength(1);
    expect(sent("insert")[0][1]).not.toHaveProperty("confirm_duplicate");
  });

  it("a payment without a reference is asked about, one with another reference is not", async () => {
    queue.payments = [{ data: [{ id: "p", reference: null }], error: null }];
    expect(
      (await recordPayment({}, form(payment))).fields?.confirm_duplicate,
    ).toMatch(/already on this invoice/);
    queue.payments = [{ data: [{ id: "p", reference: "UTR 9" }], error: null }];
    expect(await recordPayment({}, form(payment))).toEqual({ saved: true });
  });

  it("asks about a high TDS and a year before 2010, and names both", async () => {
    const state = await recordPayment(
      {},
      form({ ...payment, tds: "200", received_on: "0202-12-02" }),
    );
    expect(state.fields?.confirm_duplicate).toBe(
      "The TDS is more than 20 percent of this payment. The date is before 2010. Tick the box if this is right.",
    );
    expect(sent("insert")).toEqual([]);
  });

  it("does not save when the repeat check failed", async () => {
    queue.payments = [{ data: null, error: { code: "XX000" } }];
    expect((await recordPayment({}, form(payment))).error).toBeTruthy();
    expect(sent("insert")).toEqual([]);
  });

  it("corrects a payment that is not cancelled, comparing it with the others only", async () => {
    queue.payments = [
      { data: { invoice_id: BRAND }, error: null },
      { data: [], error: null },
      { data: [{ invoice_id: BRAND }], error: null },
    ];
    await expect(editPayment({}, form(payment))).resolves.toEqual({
      saved: true,
    });
    expect(sent("neq")).toEqual([["neq", "id", ID]]);
    expect(sent("update")).toEqual([
      [
        "update",
        {
          amount: 50000,
          tds: null,
          received_on: "2026-12-02",
          method: "upi",
          reference: "UTR 12345",
        },
      ],
    ]);
  });

  it("cancels with a reason only", async () => {
    const refused = await cancelPayment(
      {},
      form({ id: ID, cancel_reason: " " }),
    );
    expect(refused.fields?.cancel_reason).toMatch(/Say why/);
    expect(calls).toEqual([]);
    queue.payments = [{ data: [{ invoice_id: BRAND }], error: null }];
    await expect(
      cancelPayment({}, form({ id: ID, cancel_reason: "Typed twice" })),
    ).resolves.toEqual({ saved: true });
    expect(sent("update")).toEqual([
      ["update", { cancel_reason: "Typed twice" }],
    ]);
  });
});

describe("hasAccountNumber (as private.has_account_number)", () => {
  it.each([
    "4000/0000/0000/0002",
    "paid by 4000 0000 0000 0002 today",
    "3000 000000 00009",
    "A/c 12345678901",
    "PAN: aaaaa 0000 a",
    "panAAAAA0000A",
    "27AAAAA0000A1Z5",
  ])("refuses %s", (text) => expect(hasAccountNumber(text)).toBe(true));
  it.each([
    "UTIB0000012345678",
    "UTIBR52026122500012345",
    "UPI 412345678901",
    "Cheque 0123 HDFC",
    "KG/26-27/001",
    "Receipt 25-12-2026",
  ])("allows %s", (text) => expect(hasAccountNumber(text)).toBe(false));
});
