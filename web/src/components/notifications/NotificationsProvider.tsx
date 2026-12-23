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
import { useThreads } from "@/components/threads/PopoverProvider";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import {
  loadActive,
  loadQuietHours,
  namesOf,
  patchNotifications,
  type QuietHours,
  unseenCount,
} from "./data";
import {
  inQuietHours,
  type NotificationRow,
  type ReadStatePatch,
  shouldToast,
  TOAST_MS,
} from "./model";
import { forgetBrowserPush } from "./push";
import { PushPrompt } from "./PushPrompt";
import { listenToPerson } from "./realtime";
import { Toaster, type ToastItem } from "./Toaster";
import { UpdateWindow } from "./UpdateWindow";

/**
 * The notifications layer of the signed-in shell (docs/03 §4, docs/09 §3):
 * the bell's rows and count, toasts, and the window an update opens in. It
 * sits inside the remarks layer (PopoverProvider), so a toast or a bell line
 * on a remark opens the same RemarkWindow.
 *
 * Fresh data: the person's private channel person:<id> says when to read again
 * (11b_realtime_person); the tab coming back and a 60 s timer are the fallback
 * if the socket is down. Every read goes through RLS; a hint carries nothing.
 */

interface NotificationsContextValue {
  /** Active (not done, not snoozed) notifications, newest first, at most 100. */
  rows: readonly NotificationRow[];
  unseen: number;
  names: ReadonlyMap<string, string>;
  loaded: boolean;
  failed: boolean;
  quiet: QuietHours | null;
  /** Bumped after every read: lists elsewhere (the Inbox) read again with it. */
  version: number;
  refresh: () => void;
  patch: (ids: readonly string[], patch: ReadStatePatch) => Promise<void>;
  openUpdate: (row: NotificationRow, opener?: HTMLElement | null) => void;
}

const NotificationsContext = createContext<NotificationsContextValue | null>(
  null,
);

export function useNotifications(): NotificationsContextValue {
  const value = useContext(NotificationsContext);
  if (!value)
    throw new Error(
      "useNotifications() needs a <NotificationsProvider> above it.",
    );
  return value;
}

export function useNotificationsOptional(): NotificationsContextValue | null {
  return useContext(NotificationsContext);
}

const DEBOUNCE_MS = 120;
const FALLBACK_MS = 60_000;
/** Only rows this new become toasts (a reconnect never replays old ones). */
const TOAST_WINDOW_MS = 120_000;

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { viewer, bump, openThread } = useThreads();
  const me = viewer.personId;
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [unseen, setUnseen] = useState(0);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [quiet, setQuiet] = useState<QuietHours | null>(null);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [update, setUpdate] = useState<NotificationRow | null>(null);
  const updateOpener = useRef<HTMLElement | null>(null);
  const known = useRef<Set<string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quietRef = useRef<QuietHours | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const load = useCallback(async () => {
    timer.current = null;
    try {
      const [next, count] = await Promise.all([loadActive(100), unseenCount()]);
      if (!live.current) return;
      const actors = next
        .map((r) => r.actor_id)
        .filter((a): a is string => !!a);
      const nextNames = await namesOf(actors);
      if (!live.current) return;
      // Toasts: rows that arrived since the last read, while the panel is open.
      if (known.current) {
        const now = Date.now();
        const q = quietRef.current;
        const isQuiet = inQuietHours(new Date(), q?.quietStart, q?.quietEnd);
        const fresh = next.filter(
          (r) =>
            !known.current?.has(r.id) &&
            now - new Date(r.created_at).getTime() < TOAST_WINDOW_MS &&
            shouldToast(r, { me, quiet: isQuiet }),
        );
        if (fresh.length > 0) {
          setToasts((list) =>
            [
              ...list,
              ...fresh
                .slice(0, 3)
                .reverse()
                .map((row) => ({ row, until: now + TOAST_MS })),
            ].slice(-3),
          );
        }
      }
      known.current = new Set([
        ...(known.current ?? []),
        ...next.map((r) => r.id),
      ]);
      setRows(next);
      setUnseen(count);
      setNames(nextNames);
      setLoaded(true);
      setFailed(false);
      setVersion((v) => v + 1);
    } catch {
      if (live.current) setFailed(true);
    }
  }, [me]);

  const refresh = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void load(), DEBOUNCE_MS);
  }, [load]);

  // First read, quiet hours, the person's channel, focus and the fallback timer.
  useEffect(() => {
    known.current = null;
    void load();
    void loadQuietHours(me)
      .then((q) => {
        quietRef.current = q;
        if (live.current) setQuiet(q);
      })
      .catch(() => {
        // Defaults (21:00 to 08:00) apply.
      });
    const stop = listenToPerson(me, () => {
      refresh();
      bump();
    });
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        refresh();
        bump();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    const interval = setInterval(refresh, FALLBACK_MS);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVisible);
      clearInterval(interval);
      if (timer.current) clearTimeout(timer.current);
    };
  }, [me, load, refresh, bump]);

  // Sign-out: this browser's push subscription is dropped, so the next person
  // on this device never gets this one's pushes (the row expires when the push
  // service answers 404 or 410 to dispatch).
  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement | null;
      if (form?.getAttribute("action") === SIGNOUT_PATH)
        void forgetBrowserPush();
    };
    document.addEventListener("submit", onSubmit, true);
    return () => document.removeEventListener("submit", onSubmit, true);
  }, []);

  // Toasts last 6 seconds.
  useEffect(() => {
    if (toasts.length === 0) return;
    const next = Math.min(...toasts.map((t) => t.until)) - Date.now();
    const t = setTimeout(
      () => setToasts((list) => list.filter((x) => x.until > Date.now())),
      Math.max(next, 0) + 20,
    );
    return () => clearTimeout(t);
  }, [toasts]);

  const patch = useCallback(
    async (ids: readonly string[], change: ReadStatePatch) => {
      // Shown at once; the database answer (and its hint) follow.
      setRows((list) =>
        list
          .map((r) => (ids.includes(r.id) ? { ...r, ...change } : r))
          .filter(
            (r) =>
              !r.done_at &&
              !(r.snoozed_until && new Date(r.snoozed_until) > new Date()),
          ),
      );
      try {
        await patchNotifications(ids, change);
      } finally {
        refresh();
        bump();
      }
    },
    [refresh, bump],
  );

  const openUpdate = useCallback(
    (row: NotificationRow, opener?: HTMLElement | null) => {
      updateOpener.current =
        opener ?? (document.activeElement as HTMLElement | null);
      setUpdate(row);
    },
    [],
  );

  const value = useMemo<NotificationsContextValue>(
    () => ({
      rows,
      unseen,
      names,
      loaded,
      failed,
      quiet,
      version,
      refresh,
      patch,
      openUpdate,
    }),
    [
      rows,
      unseen,
      names,
      loaded,
      failed,
      quiet,
      version,
      refresh,
      patch,
      openUpdate,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      <Toaster
        items={toasts}
        onOpen={(item) => {
          setToasts((list) => list.filter((t) => t.row.id !== item.row.id));
          if (item.row.thread_id) void openThread(item.row.thread_id);
          else openUpdate(item.row);
        }}
        onDone={(item) => {
          setToasts((list) => list.filter((t) => t.row.id !== item.row.id));
          void patch([item.row.id], { done_at: new Date().toISOString() });
        }}
        onDismiss={(item) =>
          setToasts((list) => list.filter((t) => t.row.id !== item.row.id))
        }
      />
      <PushPrompt
        personId={me}
        eligible={rows.some((r) => r.kind === "remark_assigned")}
      />
      <UpdateWindow
        row={update}
        opener={updateOpener}
        onClose={() => setUpdate(null)}
        onDone={(row) =>
          void patch([row.id], { done_at: new Date().toISOString() })
        }
      />
    </NotificationsContext.Provider>
  );
}
