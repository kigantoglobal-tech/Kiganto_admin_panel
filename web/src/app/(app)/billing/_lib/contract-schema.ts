import { z } from "zod";
import {
  months,
  optionalDate,
  optionalMoney,
  optionalText,
  realDate,
  termFields,
} from "@/app/(app)/sales/_lib/schema";
import { checkTerms } from "@/app/(app)/sales/_lib/performance";
import { ENUM_VALUES } from "@/lib/enums";

/** What may be corrected on a contract without a deal; the database holds the same limits (private.check_contract). */
const END = "The end date is before the start date.";

export const contractFieldsSchema = z
  .object({
    number: optionalText(80),
    start_on: z
      .string("Add the start date.")
      .refine(realDate, "Add the start date."),
    end_on: optionalDate,
    term_months: months,
    monthly_fee: optionalMoney,
    one_time_fee: optionalMoney,
    /** Not there: a page from before the form asked it. Then the terms stay too. */
    pricing_model: z
      .enum(ENUM_VALUES.pricing_model, "Choose a pricing model.")
      .optional(),
    ...termFields,
  })
  .superRefine(checkTerms)
  .refine((v) => !v.end_on || v.end_on >= v.start_on, {
    path: ["end_on"],
    message: END,
  });

/** Finance's part. */
export const contractTermsSchema = z.object({
  number: optionalText(80),
  gst_rate: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,2}(\.\d{1,2})?$/.test(v) && Number(v) <= 40,
      "Enter a GST rate from 0 to 40.",
    )
    .transform(Number),
  payment_terms_days: z
    .string()
    .trim()
    .refine(
      (v) => /^\d{1,3}$/.test(v) && Number(v) <= 180,
      "Enter whole days, from 0 to 180.",
    )
    .transform(Number),
});

/** Both parts, for the Business Head and the Founder. */
export const contractRowSchema = contractFieldsSchema.and(contractTermsSchema);

export const contractServiceSchema = z
  .object({
    monthly_fee: optionalMoney,
    one_time_fee: optionalMoney,
    start_on: optionalDate,
    end_on: optionalDate,
  })
  .refine((v) => !v.start_on || !v.end_on || v.end_on >= v.start_on, {
    path: ["end_on"],
    message: END,
  });
