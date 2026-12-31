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
import { useAlertsOptional } from "@/components/alerts/AlertsProvider";
import { useThreads } from "@/components/threads/PopoverProvider";
import {
  type KnownSubjects,
  loadActive,
  loadQuietHours,
  markAllRead,
  markAllSeen,
  namesOf,
  patchNotifications,
  type QuietHours,
  unseenCount,
} from "./data";
import { ChatWindow, type OpenChat } from "@/components/chats/ChatWindow";
import {
  chatIdOf,
  inQuietHours,
  messageOf,
  type NotificationRow,
  type ReadStatePatch,
  restoreRows,
  shouldToast,
  TOAST_MS,
} from "./model";
import { reconcilePush } from "./push";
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

export interface NotificationsContextValue {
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
  /**
   * Changes the read state of the person's own rows, shown at once. It never
   * throws: when the write fails, the rows are put back as they were and an
   * error toast with Retry is shown (QA D3). Resolves to whether it saved.
   */
  patch: (ids: readonly string[], patch: ReadStatePatch) => Promise<boolean>;
  /** Mark all seen (the bell) or all read (the Inbox), with the same failure handling. */
  markAll: (which: "seen" | "read") => Promise<boolean>;
  /** An error toast in plain words, with Retry when given. */
  reportError: (message: string, retry?: () => void) => void;
  openUpdate: (row: NotificationRow, opener?: HTMLElement | null) => void;
}

/** Exported for tests only (a stand-in provider value); the app uses NotificationsProvider. */
export const NotificationsContext =
  createContext<NotificationsContextValue | null>(null);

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

/**
 * The person's unread notifications (read_at not set), for a dot or a count
 * outside this folder, such as the sidebar's Inbox entry (P1-T19). null while
 * loading, after a failed first load, or outside the signed-in shell: show
 * nothing then, never 0 (G-10). Counts the active rows the bell holds (at most
 * 100), so 100 means "100 or more".
 */
export function useUnreadCount(): number | null {
  const value = useNotificationsOptional();
  if (!value || !value.loaded) return null;
  return value.rows.filter((r) => !r.read_at).length;
}

const DEBOUNCE_MS = 120;
const FALLBACK_MS = 60_000;
/** Only rows this new become toasts (a reconnect never replays old ones). */
const TOAST_WINDOW_MS = 120_000;
const ERROR_TOAST_MS = 12_000;
const SAVE_FAILED = "That did not work. Nothing was changed.";

/** Where the focus goes when the toast holding it goes away (QA D5). */
function focusAfterToast(id: string) {
  const active = document.activeElement;
  const inside = active?.closest?.(`[data-toast-id="${CSS.escape(id)}"]`);
  if (!inside) return;
  window.requestAnimationFrame(() => {
    const next =
      document.querySelector<HTMLElement>("[data-toast-id] button") ??
      document.querySelector<HTMLElement>("[data-notification-bell]") ??
      document.querySelector<HTMLElement>("main");
    next?.focus();
  });
}

let toastSeq = 0;

/** At most the newest three toasts of each kind (an Array.filter callback). */
function capToasts(
  t: ToastItem,
  _i: number,
  all: readonly ToastItem[],
): boolean {
  return all
    .filter((x) => x.kind === t.kind)
    .slice(-3)
    .includes(t);
}

export function NotificationsProvider({ children }: { children: ReactNode }) {
  const { viewer, bump, openThread } = useThreads();
  const alerts = useAlertsOptional();
  const openAlert = alerts?.openAlert;
  const me = viewer.personId;
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const rowsRef = useRef<NotificationRow[]>([]);
  const [unseen, setUnseen] = useState(0);
  const unseenRef = useRef(0);
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [quiet, setQuiet] = useState<QuietHours | null>(null);
  const [version, setVersion] = useState(0);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [update, setUpdate] = useState<NotificationRow | null>(null);
  const [people, setPeople] = useState<OpenChat | null>(null);
  const updateOpener = useRef<HTMLElement | null>(null);
  const known = useRef<Set<string> | null>(null);
  const subjects = useRef<KnownSubjects>(new Map());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const quietRef = useRef<QuietHours | null>(null);
  const live = useRef(true);

  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);
  useEffect(() => {
    rowsRef.current = rows;
    unseenRef.current = unseen;
  }, [rows, unseen]);

  const load = useCallback(async () => {
    timer.current = null;
    try {
      const [next, count] = await Promise.all([
        loadActive(100, subjects.current),
        unseenCount(),
      ]);
      if (!live.current) return;
      const actors = next
        .flatMap((r) => [r.actor_id, r.on_behalf_of])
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
                .map((row): ToastItem => ({
                  kind: "notification",
                  id: `n:${row.id}`,
                  row,
                  until: now + TOAST_MS,
                })),
            ].filter(capToasts),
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
    const stop = listenToPerson(me, (hint) => {
      // The chats read themselves again (components/chats/useChatNews); their notices send a hint of their own.
      if (hint === "chats") return;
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

  // A push subscription this browser holds for someone else is dropped (security M1).
  useEffect(() => {
    void reconcilePush(me).catch(() => {});
  }, [me]);

  // Toasts last 6 seconds (errors 12); one that holds the focus waits.
  useEffect(() => {
    if (toasts.length === 0) return;
    const next = Math.min(...toasts.map((t) => t.until)) - Date.now();
    const t = setTimeout(
      () =>
        setToasts((list) => {
          const now = Date.now();
          const focused = document.activeElement
            ?.closest?.("[data-toast-id]")
            ?.getAttribute("data-toast-id");
          return list
            .map((x) =>
              x.id === focused && x.until <= now
                ? { ...x, until: now + TOAST_MS }
                : x,
            )
            .filter((x) => x.until > now);
        }),
      Math.max(next, 0) + 20,
    );
    return () => clearTimeout(t);
  }, [toasts]);

  const removeToast = useCallback((id: string) => {
    focusAfterToast(id);
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const reportError = useCallback((message: string, retry?: () => void) => {
    toastSeq += 1;
    const item: ToastItem = {
      kind: "error",
      id: `e:${toastSeq}`,
      message,
      retry,
      until: Date.now() + ERROR_TOAST_MS,
    };
    setToasts((list) =>
      [
        ...list.filter((t) => !(t.kind === "error" && t.message === message)),
        item,
      ].filter(capToasts),
    );
  }, []);

  const patch = useCallback(
    async function patchRows(
      ids: readonly string[],
      change: ReadStatePatch,
    ): Promise<boolean> {
      const before = rowsRef.current.filter((r) => ids.includes(r.id));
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
        return true;
      } catch {
        if (live.current) {
          setRows((list) => restoreRows(list, before));
          reportError(SAVE_FAILED, () => void patchRows(ids, change));
        }
        return false;
      } finally {
        refresh();
        bump();
      }
    },
    [refresh, bump, reportError],
  );

  const markAll = useCallback(
    async function markAllRows(which: "seen" | "read"): Promise<boolean> {
      const before = rowsRef.current;
      const beforeUnseen = unseenRef.current;
      const now = new Date().toISOString();
      setRows((list) =>
        list.map((r) => ({
          ...r,
          seen_at: r.seen_at ?? now,
          read_at: which === "read" ? (r.read_at ?? now) : r.read_at,
        })),
      );
      setUnseen(0);
      try {
        await (which === "read" ? markAllRead() : markAllSeen());
        return true;
      } catch {
        if (live.current) {
          setRows((list) => restoreRows(list, before));
          setUnseen(beforeUnseen);
          reportError(SAVE_FAILED, () => void markAllRows(which));
        }
        return false;
      } finally {
        refresh();
        bump();
      }
    },
    [refresh, bump, reportError],
  );

  const openUpdate = useCallback(
    (row: NotificationRow, opener?: HTMLElement | null) => {
      // An alert opens itself, not the text of the notification (docs/03 §4).
      if (row.alert_id && openAlert) {
        setUpdate(null);
        openAlert(row.alert_id, { opener });
        return;
      }
      updateOpener.current =
        opener ?? (document.activeElement as HTMLElement | null);
      const chatId = chatIdOf(row);
      if (chatId) {
        setPeople({ chatId, messageId: messageOf(row) });
        return;
      }
      setUpdate(row);
    },
    [openAlert],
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
      markAll,
      reportError,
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
      markAll,
      reportError,
      openUpdate,
    ],
  );

  return (
    <NotificationsContext.Provider value={value}>
      {children}
      <Toaster
        items={toasts}
        onOpen={(item) => {
          // The toast goes away: the window returns the focus to the bell (QA D5).
          const bell = document.querySelector<HTMLElement>(
            "[data-notification-bell]",
          );
          bell?.focus();
          setToasts((list) => list.filter((t) => t.id !== item.id));
          if (item.row.thread_id) {
            alerts?.closeAlert();
            void openThread(item.row.thread_id);
          } else openUpdate(item.row, bell);
        }}
        onDone={(item) => {
          removeToast(item.id);
          void patch([item.row.id], { done_at: new Date().toISOString() });
        }}
        onDismiss={(item) => removeToast(item.id)}
      />
      <ChatWindow
        chat={people}
        opener={updateOpener}
        onClose={() => setPeople(null)}
      />
      <PushPrompt
        personId={me}
        eligible={rows.some(
          (r) => r.kind === "remark_assigned" || chatIdOf(r) !== null,
        )}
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
