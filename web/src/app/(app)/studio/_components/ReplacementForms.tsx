"use client";

import { useActionState } from "react";
import type { RegisterFormState } from "@/app/(app)/blockers/actions";
import {
  Field,
  FormMessage,
  INPUT,
  type Option,
} from "@/app/(app)/tasks/_components/BlockerForms";
import { FormSelect } from "@/components/forms/FormSelect";
import { Button, buttonVariants } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import { acceptReplacement, deliverReplacement } from "../actions";
import { ActionForm } from "./ActionForm";

/** Studio takes the request on. The person and a refusal with its reason are on the handoff's page. */
export function AcceptReplacement({ id, name }: { id: string; name: string }) {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(acceptReplacement, "harmless"),
    {},
  );
  return (
    <form
      action={run}
      aria-label={`Accept the request for ${name}`}
      className="flex flex-col gap-2"
    >
      <input type="hidden" name="id" value={id} />
      <div>
        <Button type="submit" size="sm" disabled={pending}>
          {pending ? "Saving" : "Accept"}
          <span className="sr-only">: {name}</span>
        </Button>
      </div>
      {state.error ? <FormMessage state={state} /> : null}
    </form>
  );
}

/** The finished item that is the new ad. It goes to whoever asked, and the request is done. */
export function DeliverReplacement({
  id,
  name,
  to,
  items,
  due,
}: {
  id: string;
  name: string;
  /** The team that asked. */
  to: string;
  items: Option[];
  /** The day the form starts with. */
  due: string;
}) {
  const [state, run, pending] = useActionState<RegisterFormState, FormData>(
    keepTyped(deliverReplacement, "harmless"),
    {},
  );
  const at = `replacement-${id}`;
  return (
    <details open={state.error || state.fields ? true : undefined}>
      <summary
        className={buttonVariants({
          size: "sm",
          className:
            "cursor-pointer list-none [&::-webkit-details-marker]:hidden",
        })}
      >
        Replacement delivered
        <span className="sr-only">: {name}</span>
      </summary>
      <ActionForm
        action={run}
        label={`Replacement delivered for ${name}`}
        className="mt-3 flex flex-col gap-3"
      >
        <input type="hidden" name="id" value={id} />
        <Field
          id={`${at}-item`}
          label="The new ad"
          error={state.fields?.studio_item_id}
          hint={`A delivered item with checked files. It is handed to ${to}.`}
        >
          <FormSelect
            id={`${at}-item`}
            name="studio_item_id"
            defaultValue={state.values?.studio_item_id ?? ""}
            className={INPUT}
          >
            <option value="">Choose the finished item</option>
            {items.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </FormSelect>
        </Field>
        <Field
          id={`${at}-due`}
          label="To be live by"
          error={state.fields?.due_on}
        >
          <input
            id={`${at}-due`}
            name="due_on"
            type="date"
            defaultValue={state.values?.due_on ?? due}
            className={INPUT}
          />
        </Field>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="notes_complete"
            defaultChecked={state.values?.notes_complete === "on"}
            className="size-4 shrink-0"
          />
          Handed over with notes, links and the next action
        </label>
        <FormMessage state={state} />
        <div>
          <Button type="submit" size="sm" disabled={pending}>
            {pending ? "Saving" : "Hand over and close"}
          </Button>
        </div>
      </ActionForm>
    </details>
  );
}
