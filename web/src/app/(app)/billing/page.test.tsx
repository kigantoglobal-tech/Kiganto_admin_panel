import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import { BrandBilling } from "./_components/BrandBilling";
import { InvoiceTable } from "./_components/InvoiceTable";
import { RenewalTable } from "./_components/RenewalTable";
import { ToSend } from "./_components/ToSend";
import type { InvoiceRow } from "./_lib/model";
import InvoicePage from "./[id]/page";
import NewInvoicePage from "./new/page";
import BillingPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/components/threads/ThreadBadge", () => ({
  ThreadBadge: ({ recordId }: { recordId: string }) => (
    <span data-testid={`thread-${recordId}`} />
  ),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("./actions", () => ({
  createInvoice: vi.fn(),
  editInvoice: vi.fn(),
  markInvoiceSent: vi.fn(),
  markInvoiceNotSent: vi.fn(),
  voidInvoice: vi.fn(),
  recordPayment: vi.fn(),
  editPayment: vi.fn(),
  cancelPayment: vi.fn(),
}));
const data = vi.hoisted(() => ({
  loadInvoices: vi.fn(),
  loadInvoice: vi.fn(),
  loadContracts: vi.fn(),
  loadPayments: vi.fn(),
  loadMonthlyFees: vi.fn(),
  loadLastReviews: vi.fn(),
  loadBillingAlerts: vi.fn(),
  loadDueInvoices: vi.fn(),
  loadClientBrands: vi.fn(),
  loadSeesBilling: vi.fn(),
}));
vi.mock("./_lib/data", () => ({ BILLING_LIMIT: 500, ...data }));
const loadLooseContracts = vi.hoisted(() => vi.fn());
vi.mock("./_lib/contracts", async (original) => ({
  ...(await original<object>()),
  loadLooseContracts,
}));
const loadContractLife = vi.hoisted(() => vi.fn());
vi.mock("./_lib/life-data", () => ({ loadContractLife }));
vi.mock("./life-actions", () => ({ moveContract: vi.fn() }));
vi.mock("./contract-actions", () => ({
  correctContract: vi.fn(),
  correctContractService: vi.fn(),
}));

const ID = "d0000000-0000-4000-8000-000000000001";
const BRAND = {
  id: "b0000000-0000-4000-8000-000000000001",
  slug: "demo-foods",
  name: "Demo Foods",
};
const invoice = (change: Partial<InvoiceRow> = {}): InvoiceRow => ({
  id: ID,
  kind: "tax_invoice",
  number: "KG/26/1",
  period_month: "2020-01-01",
  issued_on: "2020-01-02",
  due_on: "2020-01-10",
  amount: 10000000,
  gst: 1800000,
  total: 11800000,
  status: "sent",
  sent_on: "2020-01-02",
  paid_on: null,
  pdf_url: null,
  source: "panel",
  brand: BRAND,
  contract: null,
  sent_by: "Finance Test",
  payments: [],
  ...change,
});

const as = (role: AppRole) => requireMe.mockResolvedValue(meFor(role));
/** The page without its async list (jsdom cannot render a nested server component). */
async function header(props: Parameters<typeof BillingPage>[0]) {
  const page = await BillingPage(props);
  const children = page.props.children as ReactNode[];
  return <>{children.slice(0, 2)}</>;
}
const params = (values: Record<string, string>) => ({
  searchParams: Promise.resolve(values),
});

afterEach(cleanup);

beforeEach(() => {
  for (const fn of Object.values(data)) fn.mockReset();
  data.loadInvoices.mockResolvedValue([invoice()]);
  data.loadInvoice.mockResolvedValue(invoice());
  data.loadContracts.mockResolvedValue([]);
  data.loadPayments.mockResolvedValue([]);
  data.loadMonthlyFees.mockResolvedValue(new Map());
  data.loadLastReviews.mockResolvedValue(new Map());
  data.loadBillingAlerts.mockResolvedValue(new Map());
  data.loadDueInvoices.mockResolvedValue([]);
  data.loadClientBrands.mockResolvedValue([]);
  data.loadSeesBilling.mockResolvedValue(true);
  loadContractLife.mockResolvedValue({ contracts: [], events: [] });
  loadLooseContracts.mockReset().mockResolvedValue([]);
});

describe("/billing", () => {
  it.each([
    "employee",
    "team_lead",
    "hr",
    "portal_admin",
    "sales_ops",
  ] as const)(
    "shows %s the no-access panel and reads nothing",
    async (role) => {
      as(role);
      render(await BillingPage(params({ tab: "unpaid" })));
      expect(screen.getByText(/Billing is for Finance/)).toBeTruthy();
      expect(data.loadInvoices).not.toHaveBeenCalled();
    },
  );

  it("offers adding and importing to Finance only", async () => {
    as("finance");
    const { unmount } = render(await header(params({ tab: "x" })));
    expect(
      screen.getByRole("link", { name: "Add invoice" }).getAttribute("href"),
    ).toBe("/billing/new");
    expect(
      screen
        .getByRole("link", { name: "Import from CSV" })
        .getAttribute("href"),
    ).toBe("/admin/imports");
    unmount();
    as("account_manager");
    render(await header(params({})));
    expect(screen.queryByRole("link", { name: "Add invoice" })).toBeNull();
  });
});

describe("to send", () => {
  const CONTRACT = "c0000000-0000-4000-8000-000000000009";
  const late = {
    contract_id: CONTRACT,
    brand_id: BRAND.id,
    month: "2026-11-01",
    due_by: "2026-11-05",
    invoice_id: null,
  };
  const show = async (canWrite: boolean) =>
    render(await ToSend({ month: "2026-11", today: "2026-11-06", canWrite }));

  beforeEach(() => {
    data.loadInvoices.mockResolvedValue([]);
    data.loadContracts.mockResolvedValue([
      { id: CONTRACT, number: "C-9", pricing_model: "retainer", brand: BRAND },
    ]);
    data.loadDueInvoices.mockResolvedValue([late]);
  });

  it("lists the late contract and lets Finance add its invoice", async () => {
    await show(true);
    expect(screen.getByText(/· late/)).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Add the invoice of Demo Foods" })
        .getAttribute("href"),
    ).toBe(`/billing/new?contract=${CONTRACT}&month=2026-11`);
  });

  it("opens the unsent invoice, and tells others Finance has not added one", async () => {
    await show(false);
    expect(screen.getByText("Not added by Finance yet")).toBeTruthy();
    cleanup();
    data.loadDueInvoices.mockResolvedValue([{ ...late, invoice_id: ID }]);
    await show(false);
    expect(
      screen
        .getByRole("link", { name: "Open the invoice of Demo Foods" })
        .getAttribute("href"),
    ).toBe(`/billing/${ID}`);
  });

  it("names a contract that has ended since, and one with no due day (D4, L4)", async () => {
    data.loadContracts.mockImplementation(async (_brand, ids) =>
      ids
        ? [
            {
              id: CONTRACT,
              number: "C-9",
              pricing_model: "retainer",
              brand: BRAND,
            },
          ]
        : [],
    );
    data.loadDueInvoices.mockResolvedValue([{ ...late, due_by: null }]);
    await show(true);
    expect(data.loadContracts).toHaveBeenCalledWith(undefined, [CONTRACT]);
    expect(screen.getByText("Demo Foods")).toBeTruthy();
    expect(screen.getByText("Started after the due day")).toBeTruthy();
    expect(screen.queryByText(/· late/)).toBeNull();
  });

  it("says that a contract loaded from a file is not asked for that month", async () => {
    data.loadContracts.mockResolvedValue([
      {
        id: CONTRACT,
        number: "C-9",
        pricing_model: "retainer",
        imported_on: "2026-11-01",
        brand: BRAND,
      },
    ]);
    data.loadDueInvoices.mockResolvedValue([{ ...late, due_by: null }]);
    await show(true);
    expect(screen.getByText("Loaded this month, not asked for")).toBeTruthy();
    expect(screen.queryByText("Started after the due day")).toBeNull();
  });

  it("a failed read is an error, not an empty list", async () => {
    data.loadDueInvoices.mockResolvedValue(null);
    await show(true);
    expect(screen.queryByText("No monthly invoice is waiting")).toBeNull();
    expect(screen.getByText(/could not be loaded/)).toBeTruthy();
  });
});

describe("InvoiceTable", () => {
  it("shows Indian grouping, the overdue mark and the balance", () => {
    render(
      <InvoiceTable
        rows={[
          invoice({
            payments: [
              {
                id: "p",
                amount: 1800000,
                received_on: "2020-01-05",
                method: null,
                reference: null,
                tds: 100000,
                cancelled_at: null,
                cancel_reason: null,
              },
            ],
          }),
        ]}
        alerts={new Map()}
        today="2020-01-11"
        caption="Invoices"
      />,
    );
    const table = within(screen.getByRole("table", { name: "Invoices" }));
    expect(table.getByText("₹1,18,000.00")).toBeTruthy();
    expect(table.getByText("₹18,000.00")).toBeTruthy();
    expect(table.getByText(/TDS withheld ₹1,000\.00/)).toBeTruthy();
    expect(table.getByText("₹99,000.00")).toBeTruthy();
    expect(table.getByText(/overdue/)).toBeTruthy();
    expect(screen.getByTestId(`thread-${ID}`)).toBeTruthy();
  });

  it("says data incomplete for a missing total, never zero (G-10)", () => {
    render(
      <InvoiceTable
        rows={[invoice({ gst: null, total: null })]}
        alerts={new Map()}
        today="2020-01-05"
        caption="Invoices"
      />,
    );
    expect(screen.getAllByText("data incomplete")).toHaveLength(2);
  });
});

describe("/billing/[id]", () => {
  const open = async (role: AppRole) => {
    as(role);
    return render(await InvoicePage({ params: Promise.resolve({ id: ID }) }));
  };
  const forms = () =>
    screen
      .queryAllByRole("form")
      .map((f) => f.getAttribute("aria-label"))
      .sort();

  it("gives each role only its forms", async () => {
    let view = await open("finance");
    expect(forms()).toEqual([
      "Edit the invoice",
      "Record a payment",
      "Undo mark sent",
      "Void the invoice",
    ]);
    view.unmount();
    view = await open("account_manager");
    expect(forms()).toEqual([]); // due in 2020: only Finance undoes it (R-2)
    expect(
      screen.getByText(
        /only Finance, the Business Head or the Founder can undo/,
      ),
    ).toBeTruthy();
    view.unmount();
    view = await open("sales_head");
    expect(forms()).toEqual([]);
    view.unmount();
    for (const role of ["business_head", "founder"] as const) {
      view = await open(role); // as Finance (P2-T11)
      expect(forms()).toEqual([
        "Edit the invoice",
        "Record a payment",
        "Undo mark sent",
        "Void the invoice",
      ]);
      view.unmount();
    }
  });

  it.each([
    ["2026-12-10T18:29:00Z", 1], // 11:59 pm on the due date in India
    ["2026-12-10T18:30:00Z", 0], // midnight: it has passed
  ])("at %s the Account Manager has %i undo form", async (now, count) => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(now) });
    try {
      data.loadInvoice.mockResolvedValue(invoice({ due_on: "2026-12-10" }));
      await open("account_manager");
      expect(forms()).toHaveLength(count);
    } finally {
      vi.useRealTimers();
    }
  });

  it("lets Finance correct or cancel a payment, also on a paid invoice (D3)", async () => {
    const payment = {
      id: "e0000000-0000-4000-8000-000000000001",
      amount: 18000000,
      received_on: "2020-01-05",
      method: "upi" as const,
      reference: "UTR 1",
      tds: null,
      cancelled_at: null,
      cancel_reason: null,
    };
    data.loadInvoice.mockResolvedValue(
      invoice({
        status: "paid",
        payments: [
          payment,
          {
            ...payment,
            id: "e0000000-0000-4000-8000-000000000002",
            cancelled_at: "2020-01-06T10:00:00Z",
            cancel_reason: "Typed twice",
            cancelled_by: "Finance Test",
          },
        ],
      }),
    );
    const view = await open("finance");
    const names = view.container.querySelectorAll(
      'form[aria-label="Correct the payment"], form[aria-label="Cancel the payment"]',
    );
    expect(names).toHaveLength(2); // the cancelled one is closed
    expect(screen.getByText(/by Finance Test: Typed twice/)).toBeTruthy();
    view.unmount();
    const am = await open("account_manager");
    expect(am.container.querySelectorAll("form")).toHaveLength(0);
  });

  it("offers mark sent on an unsent invoice", async () => {
    data.loadInvoice.mockResolvedValue(
      invoice({ status: "not_sent", sent_on: null }),
    );
    await open("account_manager");
    expect(forms()).toEqual(["Mark the invoice sent"]);
  });

  it("does not say whether a hidden invoice exists", async () => {
    data.loadInvoice.mockResolvedValue(null);
    await open("account_manager");
    expect(screen.getByText(/does not exist, or it belongs/)).toBeTruthy();
  });
});

describe("/billing/new", () => {
  it("is Finance's", async () => {
    as("account_manager");
    render(await NewInvoicePage(params({})));
    expect(screen.queryByRole("form")).toBeNull();
  });

  it("starts from the contract's fee and GST rate", async () => {
    as("finance");
    const id = "c0000000-0000-4000-8000-000000000001";
    data.loadContracts.mockResolvedValue([
      {
        id,
        number: "C-1",
        pricing_model: "retainer",
        status: "active",
        start_on: "2026-01-01",
        renewal_on: null,
        payment_terms_days: 7,
        gst_rate: 18,
        brand: BRAND,
      },
    ]);
    data.loadMonthlyFees.mockResolvedValue(new Map([[id, 10000000]]));
    render(await NewInvoicePage(params({ contract: id, month: "2026-11" })));
    const value = (label: RegExp) =>
      (screen.getByLabelText(label) as HTMLInputElement).value;
    expect(value(/Bill to/)).toBe(`contract:${id}`);
    expect(value(/Month billed/)).toBe("2026-11");
    expect(value(/Amount before GST/)).toMatch(/^100000(\.00)?$/);
    expect(value(/^GST/)).toMatch(/^18000(\.00)?$/);
  });
});

describe("/billing/new for a contract that has ended", () => {
  const running = "c0000000-0000-4000-8000-000000000001";
  const left = "c0000000-0000-4000-8000-000000000002";
  const row = (id: string, number: string, status: string) => ({
    id,
    number,
    pricing_model: "retainer",
    status,
    start_on: "2026-01-01",
    renewal_on: null,
    payment_terms_days: 30,
    gst_rate: 18,
    brand: BRAND,
  });
  beforeEach(() => {
    as("finance");
    data.loadContracts.mockImplementation(async (_brand, ids?: string[]) =>
      ids
        ? ids.map((id) => row(id, "C-2", "ended"))
        : [row(running, "C-1", "active")],
    );
    data.loadMonthlyFees.mockResolvedValue(new Map([[left, 10000000]]));
  });
  const options = () =>
    [...document.querySelectorAll('optgroup[label="Contracts"] option')].map(
      (option) => option.textContent,
    );

  it("the link of To send chooses it, with its fee and GST", async () => {
    render(await NewInvoicePage(params({ contract: left, month: "2026-11" })));
    expect((screen.getByLabelText(/Bill to/) as HTMLSelectElement).value).toBe(
      `contract:${left}`,
    );
    expect(
      (screen.getByLabelText(/Amount before GST/) as HTMLInputElement).value,
    ).toMatch(/^100000(\.00)?$/);
    expect(options()).toEqual([
      "Demo Foods · C-1 · Retainer",
      "Demo Foods · C-2 · Retainer · Ended",
    ]);
  });

  it("is offered without a link too, while its last invoice is still to be sent", async () => {
    render(await NewInvoicePage(params({})));
    expect(options()).toHaveLength(1);
    cleanup();
    data.loadDueInvoices.mockResolvedValue([
      {
        contract_id: left,
        brand_id: BRAND.id,
        month: "2026-11-01",
        due_by: "2026-11-05",
        invoice_id: null,
      },
    ]);
    render(await NewInvoicePage(params({})));
    expect(options()).toHaveLength(2);
    // This month and the one before it: an alert can still be open for that.
    expect(
      new Set(data.loadDueInvoices.mock.calls.map(([month]) => month)).size,
    ).toBe(2);
  });

  it("asks for nothing that is not an id, and says when the list could not be read", async () => {
    render(await NewInvoicePage(params({ contract: "x" })));
    expect(data.loadContracts).toHaveBeenCalledTimes(1);
    cleanup();
    data.loadDueInvoices.mockResolvedValue(null);
    render(await NewInvoicePage(params({})));
    expect(screen.queryByRole("form")).toBeNull();
    expect(screen.getByText(/The form could not be loaded/)).toBeTruthy();
  });
});

describe("RenewalTable", () => {
  it("a planned end is an end, not a renewal", () => {
    const row = (change: object) => ({
      id: ID,
      number: "C-1",
      pricing_model: "retainer" as const,
      status: "active" as const,
      start_on: "2026-01-01",
      renewal_on: "2026-11-30",
      payment_terms_days: 7,
      gst_rate: 18,
      end_decided_at: null,
      brand: BRAND,
      ...change,
    });
    const show = (change: object) => {
      cleanup();
      render(
        <RenewalTable
          rows={[row(change)]}
          fees={null}
          reviews={null}
          alerts={new Map()}
          today="2026-12-05"
          caption="Contracts"
        />,
      );
      return screen.getAllByRole("cell")[4].textContent;
    };
    expect(show({})).toMatch(/^\s*Mon 30 Nov 2026 · date passed$/);
    expect(show({ end_decided_at: "2026-11-01T05:00:00Z" })).toMatch(
      /^Ends\s+Mon 30 Nov 2026$/,
    );
    expect(show({ status: "ended" })).toMatch(/^Ended\s+Mon 30 Nov 2026$/);
  });
});

describe("BrandBilling", () => {
  it("shows unpaid and overdue sums and the brand's invoices", async () => {
    as("sales_head");
    data.loadInvoices.mockResolvedValue([
      invoice(),
      invoice({ id: ID.replace(/1$/, "2"), status: "paid" }),
    ]);
    render(
      await BrandBilling({
        brand: { ...BRAND, kind: "client", status: "active" },
      }),
    );
    expect(data.loadInvoices).toHaveBeenCalledWith("all", BRAND.id);
    expect(screen.getByText("Unpaid:").parentElement?.textContent).toContain(
      "₹1,18,000.00",
    );
    expect(screen.queryByRole("link", { name: "Add invoice" })).toBeNull();
  });

  const LOOSE = {
    id: "c0000000-0000-4000-8000-000000000009",
    number: "KG-9",
    status: "active",
    start_on: "2024-04-01",
    end_on: null,
    term_months: 12,
    monthly_fee: 4500000,
    one_time_fee: null,
    pricing_model: "hybrid",
    performance_terms: { rate: 10, basis: "ad_spend_pct" } as object | null,
    gst_rate: 18,
    payment_terms_days: 30,
    end_decided_at: null as string | null,
    ended_at: null as string | null,
    updated_at: "v1",
    lines: [
      {
        id: "l0000000-0000-4000-8000-000000000001",
        contract_id: "c0000000-0000-4000-8000-000000000009",
        service_name: "SEO",
        monthly_fee: 4000000,
        one_time_fee: null,
        start_on: null,
        end_on: null,
        updated_at: "v1",
      },
    ],
  };

  it.each([
    [
      "business_head",
      ["Correct contract KG-9", "Correct SEO in contract KG-9"],
    ],
    ["sales_head", ["Correct contract KG-9", "Correct SEO in contract KG-9"]],
    ["finance", ["Correct contract KG-9"]],
    ["founder", ["Correct contract KG-9", "Correct SEO in contract KG-9"]],
    ["account_manager", []],
  ] as const)(
    "%s corrects a contract without a deal: %j",
    async (role, can) => {
      as(role);
      data.loadInvoices.mockResolvedValue([]);
      loadLooseContracts.mockResolvedValue([LOOSE]);
      render(
        await BrandBilling({
          brand: { ...BRAND, kind: "client", status: "active" },
        }),
      );
      expect(
        screen
          .queryAllByRole("button", { name: /^Correct / })
          .map((button) => button.textContent),
      ).toEqual(can);
      if (can.length === 0) {
        expect(loadLooseContracts).not.toHaveBeenCalled();
        return;
      }
      expect(loadLooseContracts).toHaveBeenCalledWith(BRAND.id);
      expect(
        screen.getByText(/Its services add up to a monthly fee of/).textContent,
      ).toBe(
        "Its services add up to a monthly fee of ₹40,000, the contract says ₹45,000.",
      );
      expect(screen.getByText(/Hybrid: 10% of ad spend/)).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: "Correct contract KG-9" }),
      );
      const labels = within(
        screen.getByRole("form", { name: "Correct contract KG-9" }),
      )
        .getAllByRole("textbox")
        .map((field) => (field as HTMLInputElement).labels?.[0].textContent);
      expect(labels).toEqual(
        role === "finance"
          ? [
              "Contract number",
              "GST (percent) (required)",
              "Days to pay after the invoice (required)",
            ]
          : [
              "Contract number",
              "Performance fee (percent)",
              "Cap on the performance fee (rupees)",
              "Committed months",
              "Monthly fee (rupees)",
              "One-time fee (rupees)",
              ...(role === "sales_head"
                ? []
                : [
                    "GST (percent) (required)",
                    "Days to pay after the invoice (required)",
                  ]),
            ],
      );
    },
  );

  it.each([
    ["business_head", true],
    ["sales_head", true],
    ["finance", false],
    ["founder", true],
    ["account_manager", false],
  ] as const)("%s ends and pauses a contract: %s", async (role, may) => {
    as(role);
    data.loadInvoices.mockResolvedValue([]);
    loadLooseContracts.mockResolvedValue([]);
    loadContractLife.mockResolvedValue({
      contracts: [
        {
          id: LOOSE.id,
          number: "KG-9",
          status: "active",
          end_on: null,
          paused_on: null,
          status_reason: null,
          end_decided_at: null,
          ended_at: null,
          updated_at: "v1",
        },
      ],
      events: [],
    });
    render(
      await BrandBilling({
        brand: { ...BRAND, kind: "client", status: "active" },
      }),
    );
    expect(screen.getByText("No end planned.")).toBeTruthy();
    expect(
      screen
        .queryAllByRole("button", { name: /contract KG-9$/ })
        .map((button) => button.textContent),
    ).toEqual(may ? ["End contract KG-9", "Pause contract KG-9"] : []);
  });

  it("the form says what another end date does to a planned end, and an ended contract keeps its last day", async () => {
    as("sales_head");
    data.loadInvoices.mockResolvedValue([]);
    const open = async (change: object) => {
      cleanup();
      loadLooseContracts.mockResolvedValue([{ ...LOOSE, ...change }]);
      render(
        await BrandBilling({
          brand: { ...BRAND, kind: "client", status: "active" },
        }),
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Correct contract KG-9" }),
      );
      return screen.getByRole("form", { name: "Correct contract KG-9" });
    };
    expect(await open({})).toHaveTextContent("Empty means it keeps running.");
    expect(
      await open({ end_on: "2027-03-31", end_decided_at: "2027-01-01T00:00Z" }),
    ).toHaveTextContent(
      /is to end on Wed 31 Mar 2027\. Another date, or none, takes that end back/,
    );
    const ended = await open({
      status: "ended",
      end_on: "2027-03-31",
      ended_at: "2027-04-01T00:00Z",
    });
    expect(within(ended).queryByLabelText("End date")).toBeNull();
  });

  it("says when the contracts without a deal could not be read", async () => {
    as("finance");
    data.loadInvoices.mockResolvedValue([]);
    loadLooseContracts.mockResolvedValue(null);
    render(
      await BrandBilling({
        brand: { ...BRAND, kind: "client", status: "active" },
      }),
    );
    expect(
      screen.getByText(/contracts without a deal could not be loaded/),
    ).toBeTruthy();
  });

  it("says nothing about invoices to someone who may not read them (R-1)", async () => {
    as("account_manager");
    data.loadInvoices.mockResolvedValue([]);
    data.loadSeesBilling.mockResolvedValue(false);
    const brand = {
      ...BRAND,
      kind: "client" as const,
      status: "active" as const,
    };
    expect(await BrandBilling({ brand })).toBeNull();
    expect(data.loadInvoices).not.toHaveBeenCalled();
    data.loadSeesBilling.mockResolvedValue(null);
    render(await BrandBilling({ brand }));
    expect(screen.getByText(/could not be loaded\. Try/)).toBeTruthy();
    expect(screen.queryByText("No invoices yet")).toBeNull();
  });

  it.each([
    ["finance", "internal"],
    ["team_lead", "client"],
  ] as const)("renders nothing for %s on a %s brand", async (role, kind) => {
    as(role);
    expect(
      await BrandBilling({ brand: { ...BRAND, kind, status: "active" } }),
    ).toBeNull();
    expect(data.loadInvoices).not.toHaveBeenCalled();
  });
});
