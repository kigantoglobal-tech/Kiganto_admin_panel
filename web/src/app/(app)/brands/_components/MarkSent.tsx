"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { markInvoiceSent } from "../../billing/actions";

/** Mark sent in the row of an invoice; the invoice's own page has the same (billing). */
export function MarkSent({
  id,
  name,
  today,
}: {
  id: string;
  /** The invoice as it is named in the row. */
  name: string;
  today: string;
}) {
  const [state, action, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(markInvoiceSent, "harmless"),
    {},
  );
  return (
    <form
      action={action}
      aria-label={`Mark ${name} sent`}
      className="flex flex-col gap-3"
    >
      <input type="hidden" name="id" value={id} />
      <Field
        id={`sent-on-${id}`}
        label="Sent to the client on"
        error={state.fields?.sent_on}
      >
        <input
          id={`sent-on-${id}`}
          name="sent_on"
          type="date"
          required
          max={today}
          defaultValue={state.values?.sent_on ?? today}
          className={INPUT}
        />
      </Field>
      <FormMessage state={state} />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving" : "Save as sent"}
        </Button>
      </div>
    </form>
  );
}
