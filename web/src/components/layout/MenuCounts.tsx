"use client";

import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { useAlertsOptional } from "@/components/alerts/AlertsProvider";
import { useNotificationsOptional } from "@/components/notifications/NotificationsProvider";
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
 * menu, read again when the Inbox count is (the person's channel, the tab
 * coming back, every minute) and after the person's own remark or alert
 * action. The sidebar and the phone's list of pages share it.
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
  const [rows, setRows] = useState<readonly PlaceCount[] | null>(null);

  useEffect(() => {
    // The notifications are read first; a hidden tab waits until it is looked at.
    if (news === 0 || document.visibilityState === "hidden") return;
    let live = true;
    const timer = setTimeout(() => {
      loadMenuCounts().then(
        (next) => {
          if (live) setRows(next);
        },
        () => {
          // The last numbers stay; before the first there are none.
        },
      );
    }, DEBOUNCE_MS);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [news, acted, said]);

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

/**
 * The number inside a menu link, for the eye. The link keeps its plain name;
 * WaitingWords says the number beside it, and the link points there
 * (aria-describedby).
 */
export function WaitingCount({ count }: { count: number }) {
  return (
    <span
      aria-hidden="true"
      data-waiting={count}
      className="text-muted-foreground bg-muted sidebar-collapsed:absolute sidebar-collapsed:top-1 sidebar-collapsed:right-1 sidebar-collapsed:size-2 sidebar-collapsed:min-w-0 sidebar-collapsed:p-0 sidebar-collapsed:bg-primary ml-auto inline-flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full px-1.5 text-xs font-medium tabular-nums"
    >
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
