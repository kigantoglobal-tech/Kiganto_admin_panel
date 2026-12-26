import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  CreateInvoiceForm,
  EditPaymentForm,
  PaymentForm,
} from "./InvoiceForms";

// Stand-ins for the real actions: the answer is `answer`, with what was typed.
const answer = vi.fn<(values: Record<string, string>) => RegisterFormState>();
const stub = vi.hoisted(() => ({
  run: null as unknown as (state: unknown, data: FormData) => Promise<unknown>,
}));
vi.mock("../actions", () => {
  const action = (state: unknown, data: FormData) => stub.run(state, data);
  return {
    createInvoice: action,
    editInvoice: action,
    markInvoiceSent: action,
    markInvoiceNotSent: action,
    voidInvoice: action,
    recordPayment: action,
    editPayment: action,
    cancelPayment: action,
  };
});

afterEach(cleanup);
beforeEach(() => {
  answer.mockReset();
  answer.mockImplementation((values) => ({ error: "Refused.", values }));
  stub.run = async (_state, data) =>
    answer(Object.fromEntries(data.entries()) as Record<string, string>);
});

const control = (label: RegExp) =>
  screen.getByLabelText(label) as HTMLInputElement | HTMLSelectElement;
const set = (label: RegExp, value: string) =>
  fireEvent.change(control(label), { target: { value } });
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

const START = {
  number: "",
  period_month: "",
  issued_on: "",
  due_on: "",
  amount: "100",
  gst: "18",
  pdf_url: "",
};

describe("what a form shows after a save (QA D1)", () => {
  it("keeps the chosen client and kind after a refusal, twice", async () => {
    render(
      <CreateInvoiceForm
        contracts={[
          { id: "c1", label: "Client one" },
          { id: "c2", label: "Client two" },
        ]}
        brands={[]}
        billTo="contract:c1"
        start={START}
      />,
    );
    set(/Bill to/, "contract:c2");
    set(/Kind/, "credit_note");
    set(/Invoice number/, "N1");
    press("Add invoice");
    await screen.findByText("Refused.");
    await waitFor(() => expect(control(/Bill to/).value).toBe("contract:c2"));
    expect(control(/Kind/).value).toBe("credit_note");
    expect(control(/Invoice number/).value).toBe("N1");

    set(/Invoice number/, "N2");
    press("Add invoice");
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
    expect(answer.mock.calls[1][0]).toMatchObject({
      bill_to: "contract:c2",
      kind: "credit_note",
      number: "N2",
    });
    await waitFor(() => expect(control(/Invoice number/).value).toBe("N2"));
    expect(control(/Bill to/).value).toBe("contract:c2");
  });

  it("keeps the payment method after a refusal", async () => {
    render(<PaymentForm id="i" today="2026-12-25" left="" />);
    set(/Amount received/, "77");
    set(/Method/, "upi");
    press("Record payment");
    await screen.findByText("Refused.");
    await waitFor(() => expect(control(/Method/).value).toBe("upi"));
    expect(control(/Amount received/).value).toBe("77");
  });

  it("shows the saved method and amount after a successful correction", async () => {
    const start = {
      amount: "100",
      tds: "",
      received_on: "2026-12-01",
      method: "cash",
      reference: "",
    };
    const view = render(
      <EditPaymentForm id="p" today="2026-12-25" start={start} />,
    );
    answer.mockReturnValue({ saved: true });
    set(/Method/, "upi");
    set(/Amount received/, "120");
    press("Save payment");
    await screen.findByText("Saved.");
    // The refreshed page passes what was saved.
    view.rerender(
      <EditPaymentForm
        id="p"
        today="2026-12-25"
        start={{ ...start, method: "upi", amount: "120" }}
      />,
    );
    await waitFor(() => expect(control(/Method/).value).toBe("upi"));
    expect(control(/Amount received/).value).toBe("120");
  });

  it("asks before the same payment is recorded again", async () => {
    answer.mockImplementation((values) => ({
      fields: { confirm_duplicate: "Already there." },
      values,
    }));
    render(<PaymentForm id="i" today="2026-12-25" left="50" />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    press("Record payment");
    fireEvent.click(
      await screen.findByRole("checkbox", { name: "This is another payment." }),
    );
    press("Record payment");
    await waitFor(() => expect(answer).toHaveBeenCalledTimes(2));
    expect(answer.mock.calls[1][0].confirm_duplicate).toBe("yes");
  });
});
