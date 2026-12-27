import { type FormEvent, startTransition, useActionState } from "react";
import { keepTyped } from "@/lib/keep-typed";
import type { Filled } from "../../brands/_components/Filled";
import type { FormState } from "../actions";

/**
 * The state of a form that writes one stored text: my daily update, a weekly
 * summary. A save hands back the version it left, so the next one is not taken
 * for an old form. It is sent from onSubmit: React resets a form after its
 * action, which would bring back the text it was opened with.
 */
export function useTextForm<T extends { version: string | null }>(
  action: (previous: FormState, formData: FormData) => Promise<FormState>,
  filled: Filled<T>,
) {
  const [state, send, pending] = useActionState<FormState, FormData>(
    async (previous, data) => {
      // A second press after a lost answer: the version refuses it if the first one arrived.
      const next = await keepTyped(action, "harmless")(previous, data);
      const version = next.stored?.version;
      if (version)
        startTransition(() => filled.stored({ version } as Partial<T>));
      return next;
    },
    {},
  );
  const form = {
    action: send,
    onSubmit: (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      const { submitter } = event.nativeEvent as SubmitEvent;
      const data = new FormData(event.currentTarget, submitter);
      startTransition(() => send(data));
    },
  };
  return { state, form, pending };
}
