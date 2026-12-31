"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAlertsOptional } from "@/components/alerts/AlertsProvider";
import {
  useNotificationsOptional,
  useUnreadCount,
} from "@/components/notifications/NotificationsProvider";
import { useThreadsOptional } from "@/components/threads/PopoverProvider";
import type { NavEntry } from "@/lib/nav";
import { createClient } from "@/lib/supabase/browser";
import { countByEntry, type PlaceCount } from "./menu-counts";

const NONE: ReadonlyMap<string, number> = new Map();
const MenuCountsContext = createContext<ReadonlyMap<string, number>>(NONE);

/** How many remarks and alerts wait for me under each menu entry, by its href; no entry while unknown (G-10). */
export function useMenuCounts(): ReadonlyMap<string, number> {
  return useContext(MenuCountsContext);
}

const DEBOUNCE_MS = 400;
/** Without news the numbers are read at every fifth minute (a little less: the minutes are not exact). */
const QUIET_MS = 4.5 * 60_000;

async function loadMenuCounts(): Promise<PlaceCount[]> {
  const db = createClient() as unknown as {
    rpc: (
      name: string,
    ) => PromiseLike<{ data: PlaceCount[] | null; error: unknown }>;
  };
  const { data, error } = await db.rpc("menu_counts");
  if (error || !data) throw new Error("menu_counts");
  return data;
}

/**
 * The numbers beside the menu entries (docs/03 §4): one call for the whole
 * menu. Read again at once when the Inbox count changes, on news of a remark
 * or an alert (the person's channel), when the tab comes back and after the
 * person's own action; else every 5 minutes, although the notifications are
 * read every minute: the counts cost the database far more. The sidebar and
 * the phone's list of pages share it.
 */
export function MenuCountsProvider({
  entries,
  children,
}: {
  entries: readonly NavEntry[];
  children: ReactNode;
}) {
  const news = useNotificationsOptional()?.version ?? 0;
  const acted = useAlertsOptional()?.version ?? 0;
  const said = useThreadsOptional()?.version ?? 0;
  const inbox = useUnreadCount();
  /** What the last read was for, and when; null: a read is due. */
  const read = useRef<{ what: string; at: number } | null>(null);
  const [rows, setRows] = useState<readonly PlaceCount[] | null>(null);

  useEffect(() => {
    // The notifications are read first; a hidden tab waits until it is looked at.
    if (news === 0 || document.visibilityState === "hidden") return;
    const what = `${acted} ${said} ${inbox}`;
    if (read.current?.what === what && Date.now() - read.current.at < QUIET_MS)
      return;
    let live = true;
    const timer = setTimeout(() => {
      loadMenuCounts().then(
        (next) => {
          if (!live) return;
          read.current = { what, at: Date.now() };
          setRows(next);
        },
        () => {
          // The last numbers stay; before the first there are none. Asked
          // again with the next minute.
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [news, acted, said, inbox]);

  const counts = useMemo(
    () => (rows ? countByEntry(rows, entries) : NONE),
    [rows, entries],
  );
  return (
    <MenuCountsContext.Provider value={counts}>
      {children}
    </MenuCountsContext.Provider>
  );
}

/** A number in the menu: plain and red, at the end of the line; folded, a dot on the corner. */
export const MENU_NUMBER =
  "text-status-critical sidebar-collapsed:absolute sidebar-collapsed:top-0.5 sidebar-collapsed:right-0.5 sidebar-collapsed:size-2 sidebar-collapsed:rounded-full sidebar-collapsed:bg-destructive ml-auto shrink-0 text-xs font-semibold tabular-nums";

/**
 * The number inside a menu link, for the eye. The link keeps its plain name;
 * WaitingWords says the number beside it, and the link points there
 * (aria-describedby).
 */
export function WaitingCount({ count }: { count: number }) {
  return (
    <span aria-hidden="true" data-waiting={count} className={MENU_NUMBER}>
      <span className="sidebar-collapsed:sr-only">
        {count >= 100 ? "99+" : count}
      </span>
    </span>
  );
}

export function WaitingWords({ id, count }: { id: string; count: number }) {
  return (
    <span id={id} className="sr-only">
      {waitingText(count)}
    </span>
  );
}

export function waitingText(count: number): string {
  return `${count >= 100 ? "More than 99" : count} waiting for you`;
}
