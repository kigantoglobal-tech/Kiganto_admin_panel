"use client";

import { useSearchParams } from "next/navigation";
import {
  createContext,
  type ReactNode,
  type RefObject,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useThreads } from "@/components/threads/PopoverProvider";
import { parseDeepLink, withoutOverlay } from "@/lib/deeplink";

/**
 * Which alert is open in the window in the middle of the screen (P4-T12,
 * docs/03 §2 and §5). Badges, strips, the bell, toasts and the Inbox open one
 * through here, and `?alert=<id>` does on every page. The page underneath
 * never moves; only Go to in the window leaves it (G-15). The window itself
 * is <AlertPopover>, placed under the notifications layer.
 */

export interface OpenAlert {
  id: string;
  /** From a `?alert=` link: closing takes it out of the address. */
  fromLink: boolean;
}

interface AlertsContextValue {
  open: OpenAlert | null;
  opener: RefObject<HTMLElement | null>;
  openAlert: (
    id: string,
    options?: { opener?: HTMLElement | null; fromLink?: boolean },
  ) => void;
  closeAlert: () => void;
  /** Goes up when an alert was acted on: lists read again. */
  version: number;
  changed: () => void;
}

const AlertsContext = createContext<AlertsContextValue | null>(null);

export function useAlerts(): AlertsContextValue {
  const value = useContext(AlertsContext);
  if (!value)
    throw new Error("useAlerts() needs an <AlertsProvider> above it.");
  return value;
}

/** Null outside the signed-in shell (unit tests of pages): links stay plain links there. */
export function useAlertsOptional(): AlertsContextValue | null {
  return useContext(AlertsContext);
}

export function AlertsProvider({ children }: { children: ReactNode }) {
  const { close: closeRemark } = useThreads();
  const [open, setOpen] = useState<OpenAlert | null>(null);
  const [version, setVersion] = useState(0);
  const opener = useRef<HTMLElement | null>(null);

  const openAlert = useCallback<AlertsContextValue["openAlert"]>(
    (id, options = {}) => {
      opener.current =
        options.opener ?? (document.activeElement as HTMLElement | null);
      closeRemark();
      setOpen({ id, fromLink: options.fromLink ?? false });
    },
    [closeRemark],
  );

  const closeAlert = useCallback(() => {
    setOpen(null);
    // An address with ?alert= opened it, or was left behind by it: without it a reload stays closed.
    const { pathname, search, hash } = window.location;
    if (parseDeepLink(search).overlay?.kind === "alert")
      window.history.replaceState(
        window.history.state,
        "",
        withoutOverlay(`${pathname}${search}${hash}`),
      );
  }, []);

  const changed = useCallback(() => setVersion((v) => v + 1), []);
  const value = useMemo(
    () => ({ open, opener, openAlert, closeAlert, version, changed }),
    [open, openAlert, closeAlert, version, changed],
  );
  return (
    <AlertsContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <AlertLinkOpener />
      </Suspense>
    </AlertsContext.Provider>
  );
}

/** `?alert=<id>` on any page (docs/03 §2 Deep links): the page loads normally, then its alert opens over it. */
function AlertLinkOpener() {
  const { openAlert } = useAlerts();
  const { overlay } = parseDeepLink(useSearchParams());
  const id = overlay?.kind === "alert" ? overlay.id : null;
  const handled = useRef<string | null>(null);
  useEffect(() => {
    if (id && handled.current !== id) openAlert(id, { fromLink: true });
    handled.current = id;
  }, [id, openAlert]);
  return null;
}
