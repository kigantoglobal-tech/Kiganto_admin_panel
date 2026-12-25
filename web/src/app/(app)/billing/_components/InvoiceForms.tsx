"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import {
  createInvoice,
  editInvoice,
  markInvoiceNotSent,
  markInvoiceSent,
  recordPayment,
  voidInvoice,
} from "../actions";

/** Money fields hold rupees ("125000.50"); the action turns them into paise. */
export interface InvoiceValues {
  number: string;
  period_month: string;
  issued_on: string;
  due_on: string;
  amount: string;
  gst: string;
  pdf_url: string;
}

const FORM = "flex max-w-xl flex-col gap-4";

function useBillingForm(
  action: (
    state: RegisterFormState,
    formData: FormData,
  ) => Promise<RegisterFormState>,
) {
  const [state, submit, pending] = useActionState<RegisterFormState, FormData>(
    action,
    {},
  );
  return {
    state,
    submit,
    pending,
    v: state.values ?? {},
    f: state.fields ?? {},
  };
}

function InvoiceFields({
  start,
  v,
  f,
}: {
  start: InvoiceValues;
  v: Record<string, string>;
  f: Record<string, string>;
}) {
  const input = (
    name: keyof InvoiceValues,
    label: string,
    options: { type?: string; hint?: string; required?: boolean } = {},
  ) => (
    <Field
      id={`invoice-${name}`}
      label={label}
      error={f[name]}
      hint={options.hint}
    >
      <input
        id={`invoice-${name}`}
        name={name}
        type={options.type ?? "text"}
        inputMode={name === "amount" || name === "gst" ? "decimal" : undefined}
        required={options.required}
        autoComplete="off"
        defaultValue={v[name] ?? start[name]}
        className={INPUT}
      />
    </Field>
  );
  return (
    <>
      {input("number", "Invoice number (optional)")}
      {input("period_month", "Month billed (optional)", {
        type: "month",
        hint: "A monthly invoice needs its month, or it still counts as not sent.",
      })}
      {input("issued_on", "Issue date (optional)", { type: "date" })}
      {input("due_on", "Due date (optional)", {
        type: "date",
        hint: "Left empty, it is worked out from the contract's payment terms when the invoice is marked sent.",
      })}
      {input("amount", "Amount before GST, in rupees", { required: true })}
      {input("gst", "GST, in rupees", {
        hint: "The total is worked out from the amount and the GST. Enter 0 when there is no GST. Left empty, the total shows as data incomplete.",
      })}
      {input("pdf_url", "Link to the PDF (optional)", { type: "url" })}
    </>
  );
}

/** Finance adds an invoice (TODO(Q-08): default B, manual entry). */
export function CreateInvoiceForm({
  contracts,
  brands,
  billTo,
  start,
}: {
  contracts: Option[];
  brands: Option[];
  billTo: string;
  start: InvoiceValues;
}) {
  const { state, submit, pending, v, f } = useBillingForm(createInvoice);
  return (
    <form action={submit} className={FORM} aria-label="Add an invoice">
      <Field id="invoice-bill_to" label="Bill to" error={f.bill_to}>
        <select
          id="invoice-bill_to"
          name="bill_to"
          required
          defaultValue={v.bill_to ?? billTo}
          className={INPUT}
        >
          <option value="">Choose a contract or a brand</option>
          <optgroup label="Active contracts">
            {contracts.map((c) => (
              <option key={c.id} value={`contract:${c.id}`}>
                {c.label}
              </option>
            ))}
          </optgroup>
          <optgroup label="Brands, without a contract">
            {brands.map((b) => (
              <option key={b.id} value={`brand:${b.id}`}>
                {b.label}
              </option>
            ))}
          </optgroup>
        </select>
      </Field>
      <Field id="invoice-kind" label="Kind" error={f.kind}>
        <select
          id="invoice-kind"
          name="kind"
          defaultValue={v.kind ?? "tax_invoice"}
          className={INPUT}
        >
          {ENUM_VALUES.invoice_kind.map((kind) => (
            <option key={kind} value={kind}>
              {enumLabel("invoice_kind", kind)}
            </option>
          ))}
        </select>
      </Field>
      <InvoiceFields start={start} v={v} f={f} />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Add invoice"}
        </Button>
      </div>
    </form>
  );
}

export function EditInvoiceForm({
  id,
  start,
}: {
  id: string;
  start: InvoiceValues;
}) {
  const { state, submit, pending, v, f } = useBillingForm(editInvoice);
  return (
    <form action={submit} className={FORM} aria-label="Edit the invoice">
      <input type="hidden" name="id" value={id} />
      <InvoiceFields start={start} v={v} f={f} />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save changes"}
        </Button>
      </div>
    </form>
  );
}

export function MarkSentForm({ id, today }: { id: string; today: string }) {
  const { state, submit, pending, v, f } = useBillingForm(markInvoiceSent);
  return (
    <form action={submit} className={FORM} aria-label="Mark the invoice sent">
      <input type="hidden" name="id" value={id} />
      <Field id="sent-on" label="Sent to the client on" error={f.sent_on}>
        <input
          id="sent-on"
          name="sent_on"
          type="date"
          max={today}
          required
          defaultValue={v.sent_on ?? today}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Mark sent"}
        </Button>
      </div>
    </form>
  );
}

export function MarkNotSentForm({ id }: { id: string }) {
  const { state, submit, pending } = useBillingForm(markInvoiceNotSent);
  return (
    <form
      action={submit}
      className="flex flex-col gap-2"
      aria-label="Undo mark sent"
    >
      <input type="hidden" name="id" value={id} />
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "It was not sent"}
        </Button>
      </div>
    </form>
  );
}

/** The panel records that money arrived; it never takes a payment, and holds no card or bank number (G-07). */
export function PaymentForm({
  id,
  today,
  left,
}: {
  id: string;
  today: string;
  /** The balance in rupees, offered as the amount; empty when it is not known. */
  left: string;
}) {
  const { state, submit, pending, v, f } = useBillingForm(recordPayment);
  return (
    <form action={submit} className={FORM} aria-label="Record a payment">
      <input type="hidden" name="id" value={id} />
      <Field
        id="payment-amount"
        label="Amount received, in rupees"
        error={f.amount}
      >
        <input
          id="payment-amount"
          name="amount"
          inputMode="decimal"
          required
          autoComplete="off"
          defaultValue={v.amount ?? left}
          className={INPUT}
        />
      </Field>
      <Field id="payment-received" label="Received on" error={f.received_on}>
        <input
          id="payment-received"
          name="received_on"
          type="date"
          max={today}
          required
          defaultValue={v.received_on ?? today}
          className={INPUT}
        />
      </Field>
      <Field id="payment-method" label="Method (optional)" error={f.method}>
        <select
          id="payment-method"
          name="method"
          defaultValue={v.method ?? ""}
          className={INPUT}
        >
          <option value="">Not recorded</option>
          {ENUM_VALUES.payment_method.map((method) => (
            <option key={method} value={method}>
              {enumLabel("payment_method", method)}
            </option>
          ))}
        </select>
      </Field>
      <Field
        id="payment-reference"
        label="Reference (optional)"
        error={f.reference}
        hint="The UTR or receipt number. Never a card or account number."
      >
        <input
          id="payment-reference"
          name="reference"
          maxLength={60}
          autoComplete="off"
          defaultValue={v.reference ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Record payment"}
        </Button>
      </div>
    </form>
  );
}

export function VoidInvoiceForm({ id }: { id: string }) {
  const { state, submit, pending, f } = useBillingForm(voidInvoice);
  return (
    <form action={submit} className={FORM} aria-label="Void the invoice">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="confirm"
            value="yes"
            className="mt-0.5"
            aria-describedby={f.confirm ? "void-error" : undefined}
            aria-invalid={f.confirm ? true : undefined}
          />
          This invoice was a mistake. It stays in the list as void and takes no
          payment.
        </label>
        {f.confirm ? (
          <p id="void-error" className="text-status-critical text-sm">
            {f.confirm}
          </p>
        ) : null}
      </div>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Void invoice"}
        </Button>
      </div>
    </form>
  );
}
