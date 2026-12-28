"use client";

import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type Hands, watchHands } from "@/components/live/busy";
import { Button } from "@/components/ui/button";

/**
 * For a place where the page puts another form as soon as a record exists
 * ("Add a plan", then "Change the plan"). A live refresh already waits for
 * what is typed (components/live/busy.ts); a save of another form on the page
 * reads it again at once. So the form somebody typed into stays until it is
 * sent or let go, and a line says that there is something new.
 */
export function HeldForm({
  form,
  news,
  children,
}: {
  /** Which form the children are. Another value: another form. */
  form: string;
  /** What to say when another form waits: "Somebody added a plan for this month." */
  news: string;
  children: ReactNode;
}) {
  const [held, setHeld] = useState({ form, children });
  const place = useRef<HTMLDivElement>(null);
  const hands = useRef<Hands>(null);
  useEffect(() => {
    const on = watchHands(() => place.current);
    hands.current = on;
    return () => on.stop();
  }, []);
  const waits = held.form !== form;
  // Before the browser shows it: a form nobody typed into goes at once.
  useLayoutEffect(() => {
    if (waits && !hands.current?.holds()) setHeld({ form, children });
  }, [waits, form, children]);
  return (
    <div ref={place} className="flex flex-col gap-3">
      {waits ? (
        <div role="status" className="flex flex-col items-start gap-2 text-sm">
          <p>{news} What you typed is still here.</p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setHeld({ form, children })}
          >
            Leave it and show the new form
          </Button>
        </div>
      ) : null}
      <div key={held.form} className="contents">
        {waits ? held.children : children}
      </div>
    </div>
  );
}
