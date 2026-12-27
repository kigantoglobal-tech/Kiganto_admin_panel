import { useActionState } from "react";
import { useSay } from "@/components/forms/SaidArea";
import { keepTyped } from "@/lib/keep-typed";
import type { PeopleFormState } from "../actions";

type Action = (
  previous: PeopleFormState,
  formData: FormData,
) => Promise<PeopleFormState>;

/**
 * useActionState for a form that goes with its row, or with its part of the
 * page: what was done is said in the SaidArea around it, not in the form.
 */
export function useSaidAction(
  action: Action,
  words: (data: FormData, answer: PeopleFormState) => string,
) {
  const say = useSay();
  return useActionState<PeopleFormState, FormData>(async (previous, data) => {
    const next = await keepTyped(action, "harmless")(previous, data);
    if (!next.saved || say === null) return next;
    say(words(data, next));
    return {};
  }, {});
}
