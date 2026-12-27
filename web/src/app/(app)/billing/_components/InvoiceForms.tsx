"use client";

import { type ComponentProps, useActionState, useState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { ENUM_VALUES, enumLabel } from "@/lib/enums";
import { type Again, keepTyped } from "@/lib/keep-typed";
import {
  cancelPayment,
  createInvoice,
  editInvoice,
  editPayment,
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

/**
 * A select that shows `value` after every save. React resets the form once
 * the action ends, and a select ignores a changed defaultValue, so it is
 * mounted again when the value to show changes.
 */
function Select({
  value,
  ...props
}: Omit<ComponentProps<"select">, "defaultValue"> & { value: string }) {
  return (
    <select key={value} {...props} defaultValue={value} className={INPUT} />
  );
}

function useBillingForm(
  action: (
    state: RegisterFormState,
    formData: FormData,
  ) => Promise<RegisterFormState>,
  again: Again = "harmless",
) {
  const [state, submit, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(action, again),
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
  const { state, submit, pending, v, f } = useBillingForm(
    createInvoice,
    "once",
  );
  return (
    <form action={submit} className={FORM} aria-label="Add an invoice">
      <Field id="invoice-bill_to" label="Bill to" error={f.bill_to}>
        <Select
          id="invoice-bill_to"
          name="bill_to"
          required
          value={v.bill_to ?? billTo}
        >
          <option value="">Choose a contract or a brand</option>
          <optgroup label="Contracts">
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
        </Select>
      </Field>
      <Field id="invoice-kind" label="Kind" error={f.kind}>
        <Select id="invoice-kind" name="kind" value={v.kind ?? "tax_invoice"}>
          {ENUM_VALUES.invoice_kind.map((kind) => (
            <option key={kind} value={kind}>
              {enumLabel("invoice_kind", kind)}
            </option>
          ))}
        </Select>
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

/** Money fields hold rupees, as in InvoiceValues. */
export interface PaymentValues {
  amount: string;
  tds: string;
  received_on: string;
  method: string;
  reference: string;
}

function PaymentFields({
  prefix,
  start,
  today,
  v,
  f,
}: {
  /** Keeps ids unique: the page holds one form per payment. */
  prefix: string;
  start: PaymentValues;
  today: string;
  v: Record<string, string>;
  f: Record<string, string>;
}) {
  // The question a tick answered stays with the tick when no answer came.
  const [last, setLast] = useState(f.confirm_duplicate);
  if (f.confirm_duplicate && f.confirm_duplicate !== last)
    setLast(f.confirm_duplicate);
  const question =
    f.confirm_duplicate ?? (v.confirm_duplicate === "yes" ? last : undefined);
  return (
    <>
      <Field
        id={`${prefix}-amount`}
        label="Amount received, in rupees"
        error={f.amount}
      >
        <input
          id={`${prefix}-amount`}
          name="amount"
          inputMode="decimal"
          required
          autoComplete="off"
          defaultValue={v.amount ?? start.amount}
          className={INPUT}
        />
      </Field>
      <Field
        id={`${prefix}-tds`}
        label="TDS withheld, in rupees (optional)"
        error={f.tds}
        hint="Tax the client held back. It settles the invoice, but is not counted as received."
      >
        <input
          id={`${prefix}-tds`}
          name="tds"
          inputMode="decimal"
          autoComplete="off"
          defaultValue={v.tds ?? start.tds}
          className={INPUT}
        />
      </Field>
      <Field
        id={`${prefix}-received`}
        label="Received on"
        error={f.received_on}
      >
        <input
          id={`${prefix}-received`}
          name="received_on"
          type="date"
          max={today}
          required
          defaultValue={v.received_on ?? start.received_on}
          className={INPUT}
        />
      </Field>
      <Field id={`${prefix}-method`} label="Method (optional)" error={f.method}>
        <Select
          id={`${prefix}-method`}
          name="method"
          value={v.method ?? start.method}
        >
          <option value="">Not recorded</option>
          {ENUM_VALUES.payment_method.map((method) => (
            <option key={method} value={method}>
              {enumLabel("payment_method", method)}
            </option>
          ))}
        </Select>
      </Field>
      <Field
        id={`${prefix}-reference`}
        label="Reference (optional)"
        error={f.reference}
        hint="The UTR or receipt number. Never a card, account or PAN number."
      >
        <input
          id={`${prefix}-reference`}
          name="reference"
          maxLength={60}
          autoComplete="off"
          defaultValue={v.reference ?? start.reference}
          className={INPUT}
        />
      </Field>
      {question ? (
        <div className="flex flex-col gap-1">
          <p
            id={`${prefix}-duplicate`}
            role="alert"
            className="text-status-critical text-sm"
          >
            {question}
          </p>
          <input
            type="hidden"
            name="confirmed_figures"
            value={v.confirmed_figures ?? ""}
          />
          <label className="flex items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="confirm_duplicate"
              value="yes"
              defaultChecked={v.confirm_duplicate === "yes"}
              className="mt-0.5"
              aria-describedby={`${prefix}-duplicate`}
            />
            This is right.
          </label>
        </div>
      ) : null}
    </>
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
  const { state, submit, pending, v, f } = useBillingForm(
    recordPayment,
    "once",
  );
  return (
    <form action={submit} className={FORM} aria-label="Record a payment">
      <input type="hidden" name="id" value={id} />
      <PaymentFields
        prefix="payment"
        start={{
          amount: left,
          tds: "",
          received_on: today,
          method: "",
          reference: "",
        }}
        today={today}
        v={v}
        f={f}
      />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Record payment"}
        </Button>
      </div>
    </form>
  );
}

export function EditPaymentForm({
  id,
  today,
  start,
}: {
  id: string;
  today: string;
  start: PaymentValues;
}) {
  const { state, submit, pending, v, f } = useBillingForm(editPayment);
  return (
    <form action={submit} className={FORM} aria-label="Correct the payment">
      <input type="hidden" name="id" value={id} />
      <PaymentFields
        prefix={`payment-${id}`}
        start={start}
        today={today}
        v={v}
        f={f}
      />
      <FormMessage state={state} />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving" : "Save payment"}
        </Button>
      </div>
    </form>
  );
}

export function CancelPaymentForm({ id }: { id: string }) {
  const { state, submit, pending, v, f } = useBillingForm(cancelPayment);
  return (
    <form action={submit} className={FORM} aria-label="Cancel the payment">
      <input type="hidden" name="id" value={id} />
      <Field
        id={`payment-${id}-reason`}
        label="Why it is cancelled"
        error={f.cancel_reason}
        hint="The payment stays listed as cancelled and no longer counts. This cannot be undone."
      >
        <input
          id={`payment-${id}-reason`}
          name="cancel_reason"
          required
          maxLength={300}
          autoComplete="off"
          defaultValue={v.cancel_reason ?? ""}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" variant="outline" disabled={pending}>
          {pending ? "Saving" : "Cancel payment"}
        </Button>
      </div>
    </form>
  );
}

export function VoidInvoiceForm({ id }: { id: string }) {
  const { state, submit, pending, v, f } = useBillingForm(voidInvoice);
  return (
    <form action={submit} className={FORM} aria-label="Void the invoice">
      <input type="hidden" name="id" value={id} />
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            name="confirm"
            value="yes"
            defaultChecked={v.confirm === "yes"}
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
