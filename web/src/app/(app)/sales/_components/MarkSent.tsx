"use client";

import { markInvoiceSent } from "@/app/(app)/billing/actions";
import { answerOr } from "@/lib/keep-typed";
import { ActionButton } from "./ActionButton";
import { useNotice } from "./LeadForms";

/**
 * Marks a monthly invoice as sent today (P:798), with the action of /billing.
 * Another day, or taking it back, is on the invoice itself. The row leaves the
 * list, so what was done is said above it.
 */
export function MarkSent({
  invoiceId,
  brand,
}: {
  invoiceId: string;
  brand: string;
}) {
  const say = useNotice();
  return (
    <ActionButton
      label="Mark sent"
      name={`Mark sent: invoice of ${brand}`}
      variant="default"
      action={async () => {
        const form = new FormData();
        form.set("id", invoiceId);
        const answer = await answerOr(
          markInvoiceSent({}, form),
          (error) => ({ error }),
          "harmless",
        );
        if (!answer.saved)
          return {
            ok: false,
            error:
              answer.error ??
              "This could not be saved. Open the invoice in Billing.",
          };
        say?.(`The invoice of ${brand} is marked as sent today.`);
        return { ok: true };
      }}
    />
  );
}
