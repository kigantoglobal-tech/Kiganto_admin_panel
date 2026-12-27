"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useRef,
} from "react";
import { useKeptNotice } from "@/lib/kept-notice";

const Say = createContext<((text: string) => void) | null>(null);

/**
 * Where a page says what was done with a row that leaves its list, or loses
 * its buttons, with the save: the form is gone before anyone reads it there.
 * The line takes the keyboard focus the pressed button lost. The brand panels
 * have their own (AnnounceArea).
 */
export function SaidArea({
  place,
  children,
}: {
  /** One name for each area of a page. */
  place: string;
  children: ReactNode;
}) {
  const [notice, say] = useKeptNotice(place);
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (notice.text) line.current?.focus();
  }, [notice]);
  return (
    <Say value={say}>
      <p
        ref={line}
        role="status"
        tabIndex={-1}
        data-said={place}
        className={
          notice.text
            ? "text-status-ok text-sm break-words outline-none"
            : "sr-only"
        }
      >
        {notice.text}
      </p>
      {children}
    </Say>
  );
}

/** Says it in the area around the form; null when there is none, and the form says it itself. */
export function useSay() {
  return useContext(Say);
}
