import { z } from "zod";
import { UUID } from "@/app/(app)/decisions/_lib/registers";
import { ENUM_VALUES } from "@/lib/enums";
import { parseRupees } from "@/lib/format";
import { SAVED_BEFORE_RULE } from "@/lib/once";

/** Form schemas of the billing actions. Money is typed in rupees and leaves here as whole paise (G-08). */

const blankToNull = (value: string) => (value === "" ? null : value);
const DAY = /^\d{4}-\d{2}-\d{2}$/;

const id = z.string().regex(UUID, "Open the invoice again.");
const optionalDay = z
  .string()
  .trim()
  .transform(blankToNull)
  .refine((v) => v === null || DAY.test(v), "Pick a date.");

function rupees(value: string, ctx: z.RefinementCtx, zero: boolean) {
  const paise = parseRupees(value);
  if (paise === null || paise < 0 || (!zero && paise === 0)) {
    ctx.addIssue({
      code: "custom",
      message: "Enter an amount in rupees, such as 1,25,000 or 1,25,000.50.",
    });
    return z.NEVER;
  }
  return paise;
}

const amount = z
  .string()
  .trim()
  .transform((v, ctx) => rupees(v, ctx, false));
/** Blank stays missing (G-10); 0 is a real answer: no GST. */
const optionalAmount = z
  .string()
  .trim()
  .transform((v, ctx) => (v === "" ? null : rupees(v, ctx, true)));

const details = {
  number: z
    .string()
    .trim()
    .max(60, "At most 60 characters.")
    .transform(blankToNull),
  period_month: z
    .string()
    .trim()
    .transform(blankToNull)
    .refine(
      (v) => v === null || /^\d{4}-(0[1-9]|1[0-2])$/.test(v),
      "Pick a month.",
    )
    .transform((v) => (v === null ? null : `${v}-01`)),
  issued_on: optionalDay,
  due_on: optionalDay,
  amount,
  gst: optionalAmount,
  pdf_url: z
    .string()
    .trim()
    .max(500, "At most 500 characters.")
    .transform(blankToNull)
    .refine(
      (v) => v === null || /^https:\/\/[^\s]+$/.test(v),
      "Paste a link that starts with https://.",
    ),
};

type Details = {
  issued_on: string | null;
  due_on: string | null;
  amount: number;
  gst: number | null;
};
const dueAfterIssue = (v: Details) =>
  !v.issued_on || !v.due_on || v.due_on >= v.issued_on;
const DUE_MESSAGE = {
  path: ["due_on"],
  message: "The due date is on or after the issue date.",
};

/** The total is worked out, never typed; unknown while the GST is. */
function withTotal<T extends Details>(v: T) {
  return { ...v, total: v.gst === null ? null : v.amount + v.gst };
}

export const createInvoiceSchema = z
  .object({
    // "contract:<id>" or "brand:<id>"
    bill_to: z
      .string()
      .refine(
        (v) =>
          /^(contract|brand):/.test(v) &&
          UUID.test(v.slice(v.indexOf(":") + 1)),
        "Choose the contract or the brand.",
      ),
    kind: z.enum(ENUM_VALUES.invoice_kind),
    ...details,
  })
  .refine(dueAfterIssue, DUE_MESSAGE)
  .transform(withTotal);

export const editInvoiceSchema = z
  .object({ id, ...details })
  .refine(dueAfterIssue, DUE_MESSAGE)
  .transform(withTotal);

export const markSentSchema = (today: string) =>
  z.object({
    id,
    sent_on: optionalDay.refine(
      (v) => v === null || v <= today,
      "The sent date is not in the future.",
    ),
  });

export const invoiceIdSchema = z.object({ id });

export const voidInvoiceSchema = z.object({
  id,
  confirm: z.literal("yes", "Tick the box to void the invoice."),
});

/**
 * Text that holds a card, account or PAN number (G-07): the same rule as the
 * database's private.has_account_number, which decides.
 */
const ACCOUNT_LIKE = [
  /(^|[^0-9A-Za-z])[0-9]{13,19}($|[^0-9A-Za-z])/,
  /(^|[^0-9])[0-9]{4}[^0-9A-Za-z]+[0-9]{4}[^0-9A-Za-z]+[0-9]{4}[^0-9A-Za-z]+[0-9]{1,7}($|[^0-9])/,
  /(^|[^0-9])[0-9]{4}[^0-9A-Za-z]+[0-9]{6}[^0-9A-Za-z]+[0-9]{5}($|[^0-9])/,
  /(card|account|acct|a\/c)[^0-9]{0,12}[0-9]([^0-9A-Za-z]*[0-9]){8}/i,
  /(^|[^a-z]|pan)[a-z]{5}[^0-9a-z]{0,3}[0-9]{4}[^0-9a-z]{0,3}[a-z]($|[^a-z])/i,
];
export function hasAccountNumber(text: string): boolean {
  return (
    /^[0-9]{13,19}$/.test(text.replace(/[^0-9A-Za-z]/g, "")) ||
    ACCOUNT_LIKE.some((pattern) => pattern.test(text))
  );
}
const ACCOUNT_MESSAGE =
  "This looks like a card, account or PAN number. Enter the UTR or receipt number.";

/** A payment's details: `id` is the invoice for a new one, the payment when correcting it. */
export const paymentSchema = (today: string) =>
  z.object({
    id,
    amount,
    // TODO(Q-08): the amount only. Never a rate, tax section, PAN or TAN.
    tds: optionalAmount,
    received_on: z
      .string()
      .regex(DAY, "Pick the date the money arrived.")
      .refine((v) => v <= today, "The date is not in the future."),
    method: z
      .string()
      .transform(blankToNull)
      .pipe(z.enum(ENUM_VALUES.payment_method).nullable()),
    reference: z
      .string()
      .trim()
      .max(60, "At most 60 characters.")
      .transform(blankToNull)
      .refine((v) => v === null || !hasAccountNumber(v), ACCOUNT_MESSAGE),
    /** Ticked after the warning that the same payment is already there. */
    confirm_duplicate: z.literal("yes").optional(),
  });

export const cancelPaymentSchema = z.object({
  id,
  cancel_reason: z
    .string()
    .trim()
    .min(1, "Say why it is cancelled.")
    .max(300, "At most 300 characters.")
    .refine(
      (v) => !hasAccountNumber(v),
      "This looks like a card, account or PAN number. Leave it out.",
    ),
});

/** Plain words for a refused billing write; only the database's own fixed messages are matched (G-06). */
const KNOWN: readonly [RegExp, string][] = [
  SAVED_BEFORE_RULE,
  [/an internal brand is not invoiced/, "Internal brands are not invoiced."],
  [/sent date is not in the future/, "The sent date is not in the future."],
  [/paid invoice needs the date/, "A paid invoice needs the date it was paid."],
  [
    /payments are recorded by Finance/,
    "Payments are recorded by Finance. Ask them to correct it.",
  ],
  [
    /cancel_reason: this looks like/,
    "This looks like a card, account or PAN number. Leave it out.",
  ],
  [/looks like a card, account or PAN number/, ACCOUNT_MESSAGE],
  [
    /cancelled payment is closed/,
    "This payment was cancelled. Record a new one instead.",
  ],
  [
    /Finance (voids an invoice|writes credit notes|corrects an invoice|takes back)/,
    "Only Finance can make this change. Ask them to correct it.",
  ],
  [
    /invoices_total_adds_up/,
    "The total is not the amount plus the GST. Check the form and try again.",
  ],
  [
    /void invoice or a credit note takes no payment/,
    "A void invoice or a credit note takes no payment.",
  ],
  [/invoices_number_key/, "Another invoice already has this number."],
  [
    /invoices_brand_id_contract_id_period_month/,
    "This contract already has a tax invoice for that month.",
  ],
];

export function billingErrorMessage(
  error: { code?: string | null; message?: string | null } | null,
): string {
  const text = error?.message ?? "";
  for (const [pattern, words] of KNOWN) if (pattern.test(text)) return words;
  if (error?.code === "42501")
    return "You cannot make this change to this invoice.";
  if (error?.code === "23514" || error?.code === "22023")
    return "Some details are missing or not valid. Check the form and try again.";
  return "The change could not be saved. Try again in a moment.";
}
