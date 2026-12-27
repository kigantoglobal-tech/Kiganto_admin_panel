"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  startTransition,
  useActionState,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
} from "react";
import { Button } from "@/components/ui/button";
import { useKeptNotice } from "@/lib/kept-notice";
import { type Again, keepTyped } from "@/lib/keep-typed";
import type { BrandFormState } from "../actions";

type Action = (
  previous: BrandFormState,
  formData: FormData,
) => Promise<BrandFormState>;

/**
 * A form that edits a stored row. Another form on the page refreshes it, and
 * then the row is new while the fields still show the old one (React fills a
 * field once). So the row the fields were filled from is kept here, with its
 * version, and sent back as "seen": a save over a newer row is refused by the
 * database, never merged. It changes only after the person's own save, or
 * when they load the new values.
 *
 * Use: give the fields `key={filled.round}` and fill them from `filled.start`.
 */
export interface Filled<T> {
  /** The row the fields were filled from. */
  start: T;
  /** Goes up when the new values are loaded, so the fields are made anew. */
  round: number;
  /** The page has a newer row than the fields. */
  changed: boolean;
  /** Keeps what the person's own save stored. */
  stored: (row: Partial<T>) => void;
  load: () => void;
  loading: boolean;
  /** The last look for new values found none. */
  nothingNewer: boolean;
}

export function useFilled<T extends object>(
  current: T,
  version: keyof T,
): Filled<T> {
  const router = useRouter();
  const [filled, setFilled] = useState({ start: current, round: 0 });
  const [asked, setAsked] = useState<"no" | "loading" | "nothing">("no");
  const [loading, startLoading] = useTransition();
  const changed = current[version] !== filled.start[version];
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

/** useActionState for such a form: a save hands back what it stored. */
export function useFilledAction<T extends object>(
  action: Action,
  filled: Filled<T>,
  /** What a second press does; a form that also adds a row says "once" or "look". */
  again: Again = "harmless",
) {
  return useActionState<BrandFormState, FormData>(async (previous, data) => {
    const next = await keepTyped(action, again)(previous, data);
    const row = next.stored;
    if (row) startTransition(() => filled.stored(row as Partial<T>));
    return next;
  }, {});
}

/**
 * The save button of such a form. It is off while the new values load: a save
 * in that moment would send the old version and be refused.
 */
export function SaveFilled<T>({
  filled,
  pending,
  label,
  ariaLabel,
}: {
  filled: Filled<T>;
  pending: boolean;
  label: string;
  /** Says what is saved, on a page with many such forms. */
  ariaLabel?: string;
}) {
  return (
    <div>
      <Button
        type="submit"
        disabled={pending || filled.loading}
        aria-label={pending ? undefined : ariaLabel}
      >
        {pending ? "Saving" : label}
      </Button>
    </div>
  );
}

/** Says that the fields are out of date, and loads the new values when asked. */
export function FilledNotice<T>({
  filled,
  state,
}: {
  filled: Filled<T>;
  state: BrandFormState;
}) {
  if (filled.changed || state.stale)
    return (
      <div className="flex flex-col items-start gap-2 text-sm">
        <p>
          {filled.changed
            ? "This was changed after the fields here were filled in, so it cannot be saved over. "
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

// ------------------------------------------------------------------ results

const Announce = createContext<(text: string) => void>(() => {});

/**
 * Where a panel says that something left its list, or came back: the form
 * that did it is gone with its row. Focus moves to the panel's heading.
 */
export function AnnounceArea({
  headingId,
  children,
}: {
  headingId: string;
  children: ReactNode;
}) {
  const [{ text: message }, keep] = useKeptNotice(headingId);
  const say = useCallback(
    (text: string) => {
      keep(text);
      document.getElementById(headingId)?.focus();
    },
    [headingId, keep],
  );
  return (
    <Announce value={say}>
      {/* Always there: a live region added with its text is not read out. */}
      <p
        role="status"
        data-panel-result=""
        className={message ? "text-status-ok text-sm break-words" : "sr-only"}
      >
        {message}
      </p>
      {children}
    </Announce>
  );
}

/** Says something in the panel, for a form that goes with its row only sometimes. */
export function useAnnounce() {
  return useContext(Announce);
}

/** useActionState for a form that goes with its row: `done` is said in the panel. */
export function useAnnouncedAction(action: Action, done: string) {
  const say = useContext(Announce);
  return useActionState<BrandFormState, FormData>(async (previous, data) => {
    const next = await keepTyped(action, "harmless")(previous, data);
    if (next.saved) say(done);
    return next;
  }, {});
}
