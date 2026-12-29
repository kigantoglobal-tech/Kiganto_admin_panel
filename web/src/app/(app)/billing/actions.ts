"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import {
  billingErrorMessage,
  cancelPaymentSchema,
  createInvoiceSchema,
  editInvoiceSchema,
  invoiceIdSchema,
  markSentSchema,
  paymentSchema,
  voidInvoiceSchema,
} from "./_lib/schema";

/**
 * Billing writes (docs/02 F20), as the signed-in person. RLS and the guards
 * decide (docs/04 §3): Finance writes invoices and payments, the brand's
 * Account Manager marks an invoice sent. The database sets sent_by and
 * source, and moves an invoice to partially paid or paid from its payments.
 *
 * TODO(Q-08): default B, manual entry. With option A the sync writes instead.
 */

type Parsed<T> = { data: T } | { state: RegisterFormState };

function read<S extends z.ZodType>(
  schema: S,
  formData: FormData,
): Parsed<z.output<S>> & { values: Record<string, string> } {
  const values: Record<string, string> = {};
  for (const [name, value] of formData.entries())
    if (typeof value === "string" && !name.startsWith("$"))
      values[name] = value;
  const parsed = schema.safeParse(values);
  if (parsed.success) return { data: parsed.data, values };
  const fields: Record<string, string> = {};
  for (const issue of parsed.error.issues)
    fields[String(issue.path[0] ?? "form")] ??= issue.message;
  // A hidden field that does not parse has no place to show its message.
  const error = fields.id ?? fields.form;
  return { state: { fields, values, ...(error ? { error } : {}) }, values };
}

function refresh(id: string) {
  revalidatePath("/billing");
  revalidatePath(`/billing/${id}`);
  revalidatePath("/brands/[slug]", "page");
}

/** One invoice's change; an update that matches no row is a refusal, not a success. */
async function updateInvoice(
  id: string,
  change: Record<string, unknown>,
  values: Record<string, string>,
  from?: string[],
): Promise<RegisterFormState> {
  const supabase = await createClient();
  let query = supabase.from("invoices").update(change).eq("id", id);
  if (from) query = query.in("status", from);
  const { data, error } = await query.select("id");
  if (error) return { error: billingErrorMessage(error), values };
  if (!data || data.length === 0)
    return {
      error: from
        ? "This invoice has changed, or you cannot change it. Refresh the page."
        : "You cannot make this change to this invoice.",
      values,
    };
  refresh(id);
  return { saved: true };
}

export async function createInvoice(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(createInvoiceSchema, formData);
  if ("state" in form) return form.state;
  const { bill_to, ...invoice } = form.data;
  const billTo = bill_to.slice(bill_to.indexOf(":") + 1);
  const supabase = await createClient();
  let brandId = billTo;
  let contractId: string | null = null;
  if (bill_to.startsWith("contract:")) {
    const { data: contract } = await supabase
      .from("contracts")
      .select("id, brand_id")
      .eq("id", billTo)
      .maybeSingle();
    if (!contract)
      return {
        fields: { bill_to: "Choose the contract or the brand." },
        values: form.values,
      };
    contractId = contract.id;
    brandId = contract.brand_id;
  }
  const { data, error } = await supabase
    .from("invoices")
    .insert({
      ...invoice,
      brand_id: brandId,
      contract_id: contractId,
      ...onceId(form.values),
    })
    .select("id")
    .single();
  if (error || !data)
    return { error: billingErrorMessage(error), values: form.values };
  refresh(data.id);
  return openMade(`/billing/${data.id}`);
}

export async function editInvoice(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(editInvoiceSchema, formData);
  if ("state" in form) return form.state;
  const { id, ...change } = form.data;
  return updateInvoice(id, change, form.values);
}

/** Finance or the brand's Account Manager. An empty date is today. */
export async function markInvoiceSent(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(markSentSchema(istToday()), formData);
  if ("state" in form) return form.state;
  const { id, sent_on } = form.data;
  return updateInvoice(
    id,
    { status: "sent", ...(sent_on ? { sent_on } : {}) },
    form.values,
    ["draft", "not_sent"],
  );
}

/** "Sent" clicked by mistake, before any payment. */
export async function markInvoiceNotSent(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(invoiceIdSchema, formData);
  if ("state" in form) return form.state;
  return updateInvoice(form.data.id, { status: "not_sent" }, form.values, [
    "sent",
  ]);
}

/** An invoice is never deleted (G-02): a wrong one is voided and stays in the list. */
export async function voidInvoice(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(voidInvoiceSchema, formData);
  if ("state" in form) return form.state;
  return updateInvoice(form.data.id, { status: "void" }, form.values, [
    "draft",
    "not_sent",
    "sent",
  ]);
}

/** "UTR 12-34" and "utr1234": one reference (private.payment_reference_key). */
const referenceKey = (reference: string | null) =>
  (reference ?? "").toLowerCase().replace(/[\s\u2010-\u2015\u2212-]+/g, "");

/**
 * What looks wrong with a payment and may be right: one like it on the
 * invoice, a high TDS, an old year. The check of payments.csv asks the same
 * (private.payment_notes). Null when the payments could not be read.
 */
async function doubts(
  supabase: Awaited<ReturnType<typeof createClient>>,
  invoiceId: string,
  payment: {
    amount: number;
    tds: number | null;
    received_on: string;
    reference: string | null;
  },
  exceptId?: string,
): Promise<string[] | null> {
  let query = supabase
    .from("payments")
    .select("id, reference")
    .eq("invoice_id", invoiceId)
    .eq("amount", payment.amount)
    .eq("received_on", payment.received_on)
    .is("cancelled_at", null);
  if (exceptId) query = query.neq("id", exceptId);
  const { data, error } = await query.limit(50);
  if (error || !data) return null;
  const mine = referenceKey(payment.reference);
  const same = data.some(({ reference }) => {
    const other = referenceKey(reference);
    return !mine || !other || mine === other;
  });
  const tds = payment.tds ?? 0;
  return [
    same &&
      "A payment with the same amount and date is already on this invoice, with the same reference or with none.",
    tds * 5 > payment.amount + tds &&
      "The TDS is more than 20 percent of this payment.",
    payment.received_on < "2010-01-01" && "The date is before 2010.",
  ].filter((text) => text !== false);
}
/** The figures a tick speaks for. Changed after the tick, they are asked about again. */
const figures = (values: Record<string, string>) =>
  ["amount", "tds", "received_on", "reference"]
    .map((name) => (values[name] ?? "").trim())
    .join("|");
const confirmed = (values: Record<string, string>) =>
  values.confirm_duplicate === "yes" &&
  values.confirmed_figures === figures(values);
const asked = (
  questions: readonly string[],
  values: Record<string, string>,
): RegisterFormState => ({
  fields: {
    confirm_duplicate: `${questions.join(" ")} Tick the box if this is right.`,
  },
  values: {
    ...values,
    confirm_duplicate: "",
    confirmed_figures: figures(values),
  },
});

export async function recordPayment(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(paymentSchema(istToday()), formData);
  if ("state" in form) return form.state;
  const { id, confirm_duplicate: _, ...payment } = form.data;
  const { values } = form;
  const supabase = await createClient();
  if (!confirmed(values)) {
    const questions = await doubts(supabase, id, payment);
    if (questions === null) return { error: billingErrorMessage(null), values };
    if (questions.length) return asked(questions, values);
  }
  const { error } = await supabase
    .from("payments")
    .insert({ ...payment, invoice_id: id, ...onceId(values) });
  if (error) return { error: billingErrorMessage(error), values };
  refresh(id);
  return { saved: true };
}

/** A payment that was cancelled meanwhile, or that RLS hides, matches no row: a refusal, not a success. */
async function updatePayment(
  id: string,
  change: Record<string, unknown>,
  values: Record<string, string>,
): Promise<RegisterFormState> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("payments")
    .update(change)
    .eq("id", id)
    .is("cancelled_at", null)
    .select("invoice_id");
  if (error) return { error: billingErrorMessage(error), values };
  if (!data || data.length === 0)
    return {
      error:
        "This payment has changed, or you cannot change it. Refresh the page.",
      values,
    };
  refresh(data[0].invoice_id);
  return { saved: true };
}

/** Finance corrects a payment; the invoice's status follows (the audit log keeps the old figures). */
export async function editPayment(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(paymentSchema(istToday()), formData);
  if ("state" in form) return form.state;
  const { id, confirm_duplicate: _, ...payment } = form.data;
  const { values } = form;
  if (!confirmed(values)) {
    const supabase = await createClient();
    const { data: current, error } = await supabase
      .from("payments")
      .select("invoice_id")
      .eq("id", id)
      .maybeSingle();
    const questions =
      error || !current
        ? null
        : await doubts(supabase, current.invoice_id, payment, id);
    if (questions === null) return { error: billingErrorMessage(null), values };
    if (questions.length) return asked(questions, values);
  }
  return updatePayment(id, payment, values);
}

/** A payment is never deleted (G-02): it is cancelled with a reason, stays listed and counts nowhere. */
export async function cancelPayment(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(cancelPaymentSchema, formData);
  if ("state" in form) return form.state;
  const { id, cancel_reason } = form.data;
  return updatePayment(id, { cancel_reason }, form.values);
}
