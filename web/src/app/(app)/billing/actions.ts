"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { z } from "zod";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import { istToday } from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  billingErrorMessage,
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
    .insert({ ...invoice, brand_id: brandId, contract_id: contractId })
    .select("id")
    .single();
  if (error || !data)
    return { error: billingErrorMessage(error), values: form.values };
  refresh(data.id);
  redirect(`/billing/${data.id}`);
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

export async function recordPayment(
  _previous: RegisterFormState,
  formData: FormData,
): Promise<RegisterFormState> {
  await requireMe();
  const form = read(paymentSchema(istToday()), formData);
  if ("state" in form) return form.state;
  const { id, ...payment } = form.data;
  const supabase = await createClient();
  const { error } = await supabase
    .from("payments")
    .insert({ ...payment, invoice_id: id });
  if (error) return { error: billingErrorMessage(error), values: form.values };
  refresh(id);
  return { saved: true };
}
