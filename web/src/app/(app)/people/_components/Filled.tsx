"use client";

import { useRouter } from "next/navigation";
import {
  startTransition,
  useActionState,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { Button } from "@/components/ui/button";
import { keepTyped } from "@/lib/keep-typed";
import type { PeopleFormState } from "../actions";

/**
 * A form that edits a stored row, after P2-T10's brands/_components/Filled:
 * a refresh gives an open form a newer row while its fields still show the
 * old one. So what the fields were filled from is kept here and sent back
 * with the save, and it changes only after the person's own save or when they
 * load the new values.
 *
 * Use: give the fields `key={filled.round}` and fill them from `filled.start`.
 */
export interface Filled<T> {
  start: T;
  round: number;
  changed: boolean;
  stored: (row: Partial<T>) => void;
  load: () => void;
  loading: boolean;
  nothingNewer: boolean;
}

export function useFilled<T extends object>(current: T): Filled<T> {
  const router = useRouter();
  const [filled, setFilled] = useState({ start: current, round: 0 });
  const [asked, setAsked] = useState<"no" | "loading" | "nothing">("no");
  const [loading, startLoading] = useTransition();
  const changed = JSON.stringify(current) !== JSON.stringify(filled.start);
  const take = () => {
    setAsked("no");
    setFilled({ start: current, round: filled.round + 1 });
  };
  // The refresh that was asked for has arrived.
  if (asked === "loading" && !loading) {
    if (changed) take();
    else setAsked("nothing");
  }
  return {
    ...filled,
    changed,
    stored: (row) =>
      setFilled((was) => ({ ...was, start: { ...was.start, ...row } })),
    load: () => {
      if (changed) return take();
      setAsked("loading");
      startLoading(() => router.refresh());
    },
    loading,
    nothingNewer: asked === "nothing",
  };
}

type Action = (
  previous: PeopleFormState,
  formData: FormData,
) => Promise<PeopleFormState>;

/**
 * useActionState for such a form: a save hands back what it stored. An answer
 * from before the new values were loaded is dropped, or its typed text would
 * cover them.
 */
export function useFilledAction<T extends object>(
  action: Action,
  filled: Filled<T>,
) {
  const [state, submit, pending] = useActionState<
    PeopleFormState & { round?: number },
    FormData
  >(async (previous, data) => {
    const next = await keepTyped(action, "harmless")(previous, data);
    const row = next.stored;
    if (row) startTransition(() => filled.stored(row as Partial<T>));
    return { ...next, round: filled.round };
  }, {});
  const shown: PeopleFormState = state.round === filled.round ? state : {};
  return [shown, submit, pending] as const;
}

/** Says that the fields are out of date, and loads the new values when asked. */
export function FilledNotice<T>({
  filled,
  state,
}: {
  filled: Filled<T>;
  state: PeopleFormState;
}) {
  if (filled.changed || state.stale)
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p>
          {filled.changed
            ? "This was changed after the fields here were filled in. A field that changed is not saved over. "
            : ""}
          Loading the new values replaces what you typed.
        </p>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={filled.loading}
          onClick={filled.load}
        >
          {filled.loading ? "Loading" : "Load the new values"}
        </Button>
        {filled.nothingNewer ? (
          <p role="status">
            There is nothing newer to load. You may no longer be able to change
            this.
          </p>
        ) : null}
      </div>
    );
  if (filled.round > 0 && !state.saved && !state.error && !state.fields)
    return <Loaded />;
  return null;
}

/** The button that was pressed is gone, so focus comes here. */
function Loaded() {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => line.current?.focus(), []);
  return (
    <p ref={line} tabIndex={-1} role="status" className="text-sm outline-none">
      The new values are loaded.
    </p>
  );
}
