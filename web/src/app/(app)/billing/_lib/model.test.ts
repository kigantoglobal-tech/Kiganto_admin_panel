import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import { billingAccess, canMarkSent, showsBrandBilling } from "./access";
import {
  amountDue,
  balance,
  gstOf,
  invoiceName,
  isOverdue,
  monthText,
  pickMonth,
  received,
  shiftMonth,
  tdsWithheld,
  totalOf,
  totalText,
} from "./model";

const pay = (amount: number, tds: number | null = null) => ({
  id: "p",
  amount,
  received_on: "2026-12-01",
  method: null,
  reference: null,
  tds,
  cancelled_at: null as string | null,
  cancel_reason: null,
});

describe("amounts (G-08, G-10)", () => {
  it("takes the total, else amount + GST, else says it is not known", () => {
    expect(amountDue({ amount: 100, gst: 18, total: 120 })).toBe(120);
    expect(amountDue({ amount: 100, gst: 18, total: null })).toBe(118);
    expect(amountDue({ amount: 100, gst: 0, total: null })).toBe(100);
    expect(amountDue({ amount: 100, gst: null, total: null })).toBeNull();
  });

  it("the balance is what is due less every payment", () => {
    const row = { amount: 100, gst: 18, total: 118, status: "sent" as const };
    expect(balance({ ...row, payments: [] })).toBe(118);
    expect(balance({ ...row, payments: [pay(50), pay(8)] })).toBe(60);
    expect(balance({ ...row, payments: [pay(120)] })).toBe(-2);
    expect(
      balance({ ...row, gst: null, total: null, payments: [pay(5)] }),
    ).toBeNull();
  });

  it("TDS settles the invoice but is never money received", () => {
    const row = {
      amount: 100,
      gst: 18,
      total: 118,
      status: "paid" as const,
      payments: [pay(108, 10)],
    };
    expect(balance(row)).toBe(0);
    expect(received(row)).toBe(108);
    expect(tdsWithheld(row)).toBe(10);
  });

  it("a cancelled payment counts nowhere", () => {
    const cancelled = { ...pay(50, 5), cancelled_at: "2026-12-02T10:00:00Z" };
    const row = {
      amount: 100,
      gst: 18,
      total: 118,
      status: "partially_paid" as const,
      payments: [cancelled, pay(8)],
    };
    expect(received(row)).toBe(8);
    expect(tdsWithheld(row)).toBe(0);
    expect(balance(row)).toBe(110);
  });

  it("an invoice marked paid with no payment recorded owes nothing", () => {
    const row = { amount: 100, gst: 18, total: 118, payments: [] };
    expect(balance({ ...row, status: "paid" })).toBe(0);
    expect(balance({ ...row, status: "sent" })).toBe(118);
  });

  it("totals are sums, and count what is missing", () => {
    expect(totalOf([100, null, 50, null])).toEqual({ sum: 150, missing: 2 });
    expect(totalText({ sum: 12500000, missing: 0 })).toBe("₹1,25,000.00");
    expect(totalText({ sum: 12500000, missing: 1 })).toBe(
      "₹1,25,000.00, and 1 invoice with no total recorded",
    );
    expect(totalText({ sum: 0, missing: 2 })).toBe(
      "data incomplete: 2 invoices with no total recorded",
    );
    expect(totalText(totalOf([]))).toBe("₹0.00");
  });

  it("works out GST in whole paise, half up", () => {
    expect(gstOf(10000000, 18)).toBe(1800000);
    expect(gstOf(25, 18)).toBe(5); // 4.5
    expect(gstOf(1000, 12.5)).toBe(125);
    expect(gstOf(999, 0)).toBe(0);
  });
});

describe("overdue (derived, never stored)", () => {
  const row = {
    kind: "tax_invoice" as const,
    status: "sent" as const,
    due_on: "2026-12-10",
  };
  it("is a sent or part paid invoice past its due date", () => {
    expect(isOverdue(row, "2026-12-10")).toBe(false);
    expect(isOverdue(row, "2026-12-11")).toBe(true);
    expect(isOverdue({ ...row, status: "partially_paid" }, "2026-12-11")).toBe(
      true,
    );
    expect(isOverdue({ ...row, status: "paid" }, "2026-12-11")).toBe(false);
    expect(isOverdue({ ...row, status: "not_sent" }, "2026-12-11")).toBe(false);
    expect(isOverdue({ ...row, kind: "credit_note" }, "2026-12-11")).toBe(
      false,
    );
    expect(isOverdue({ ...row, due_on: null }, "2026-12-11")).toBe(false);
  });
});

describe("months and names", () => {
  it("reads and moves months across a year end", () => {
    expect(pickMonth("2026-03", "2026-12-25")).toBe("2026-03");
    expect(pickMonth("2026-13", "2026-12-25")).toBe("2026-12");
    expect(pickMonth(undefined, "2026-12-25")).toBe("2026-12");
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2026-01", -1)).toBe("2025-12");
    expect(monthText("2026-12-01")).toBe("December 2026");
    expect(monthText(null)).toBe("No month");
  });

  it("names an invoice without a number by what it is", () => {
    expect(
      invoiceName({ number: "KG-1", kind: "pro_forma", period_month: null }),
    ).toBe("KG-1");
    expect(
      invoiceName({
        number: null,
        kind: "tax_invoice",
        period_month: "2026-12-01",
      }),
    ).toBe("Tax invoice, December 2026 (no number)");
  });
});

describe("access (docs/04 §3)", () => {
  it("gives every role exactly its billing access", () => {
    const by = Object.fromEntries(APP_ROLES.map((r) => [r, billingAccess(r)]));
    const readers = Object.entries(by).filter(([, a]) => a !== "none");
    expect(Object.fromEntries(readers)).toEqual({
      founder: "write",
      business_head: "write",
      sales_head: "read",
      account_manager: "send",
      finance: "write",
    });
  });

  it("only Finance and the Account Manager mark sent", () => {
    expect(
      (["write", "send", "read", "none"] as const).map(canMarkSent),
    ).toEqual([true, true, false, false]);
  });

  it("never shows the tab on an internal brand", () => {
    expect(showsBrandBilling("finance", "client")).toBe(true);
    expect(showsBrandBilling("finance", "internal")).toBe(false);
    expect(showsBrandBilling("founder", "internal")).toBe(false);
    expect(showsBrandBilling("team_lead", "client")).toBe(false);
  });
});
