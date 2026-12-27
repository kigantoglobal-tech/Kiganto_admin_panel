"use client";

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { fetchBadges } from "./data";
import {
  type BadgeCounts,
  type ConversationKey,
  keyId,
  NO_BADGE,
} from "./model";

/**
 * Badge counts for every ThreadBadge on the page in one call (docs/03 §2,
 * docs/07 §10, N14): each badge registers its key when it mounts, and the
 * provider asks public.thread_badges_for once for all of them a moment later,
 * so a list of 50 rows is one RPC, never one query per row. After a client
 * navigation the new page's badges register and are asked for together, again
 * once.
 *
 * Counts are kept fresh by refresh(): after the person's own sends and status
 * moves, when a live chat changes, when the tab becomes visible again, and
 * every 60 seconds. There is no private Realtime topic for "a remark changed on
 * this record" (the database opens only thread:<id>), so badges of records
 * without an open chat follow by the refresh, not live (see the build report).
 */

interface BadgeContextValue {
  register: (key: ConversationKey) => () => void;
  counts: (key: ConversationKey) => BadgeCounts;
  loaded: (key: ConversationKey) => boolean;
  refresh: () => void;
}

const BadgeContext = createContext<BadgeContextValue | null>(null);

const DEBOUNCE_MS = 40;
const REFRESH_MS = 60_000;

export function BadgeProvider({ children }: { children: ReactNode }) {
  const registry = useRef(
    new Map<string, { key: ConversationKey; count: number }>(),
  );
  const [counts, setCounts] = useState<ReadonlyMap<string, BadgeCounts>>(
    new Map(),
  );
  const [asked, setAsked] = useState<ReadonlySet<string>>(new Set());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    timer.current = null;
    const entries = [...registry.current.values()];
    if (entries.length === 0) return;
    const ids = entries.map((e) => keyId(e.key));
    try {
      const result = await fetchBadges(entries.map((e) => e.key));
      setCounts(result);
      setAsked(new Set(ids));
    } catch {
      // Keep the last counts: a badge never shows a guess (G-10).
    }
  }, []);

  const schedule = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), DEBOUNCE_MS);
  }, [load]);

  const register = useCallback(
    (key: ConversationKey) => {
      const id = keyId(key);
      const found = registry.current.get(id);
      if (found) found.count += 1;
      else {
        registry.current.set(id, { key, count: 1 });
        schedule();
      }
      return () => {
        const entry = registry.current.get(id);
        if (!entry) return;
        entry.count -= 1;
        if (entry.count <= 0) registry.current.delete(id);
      };
    },
    [schedule],
  );

  useEffect(() => {
    const interval = setInterval(schedule, REFRESH_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") schedule();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [schedule]);

  const value = useMemo<BadgeContextValue>(
    () => ({
      register,
      counts: (key) => counts.get(keyId(key)) ?? NO_BADGE,
      loaded: (key) => asked.has(keyId(key)),
      refresh: schedule,
    }),
    [register, counts, asked, schedule],
  );
  return (
    <BadgeContext.Provider value={value}>{children}</BadgeContext.Provider>
  );
}

export function useBadges(): BadgeContextValue {
  const value = useContext(BadgeContext);
  if (!value) throw new Error("useBadges() needs a <BadgeProvider> above it.");
  return value;
}

/** Registers a key while mounted and returns its counts. */
export function useBadge(key: ConversationKey): {
  counts: BadgeCounts;
  loaded: boolean;
} {
  const { register, counts, loaded } = useBadges();
  const id = keyId(key);
  // The key is rebuilt from its id so a new object each render does not re-register.
  const stable = useMemo(() => key, [id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => register(stable), [register, stable]);
  return { counts: counts(stable), loaded: loaded(stable) };
}
