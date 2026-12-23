"use client";

import { usePathname, useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import { BadgeProvider, useBadges } from "./BadgeProvider";
import { brandSlug, loadThread } from "./data";
import { DeepLinkOpener } from "./DeepLinkOpener";
import { clearAllDrafts } from "./drafts";
import { MiniWindowDock } from "./MiniWindowDock";
import {
  addToDock,
  type AppRole,
  type ConversationKey,
  conversationOf,
  goToHref,
  goToLabel,
  keyId,
  outlineTargets,
  placeOf,
  sameKey,
  type ThreadRow,
} from "./model";
import { RemarkWindow } from "./RemarkWindow";
import { setRealtimePerson, teardownRealtime } from "./realtime";

/**
 * The threads layer of the signed-in shell (docs/03 §2, docs/09 §5): one
 * centred RemarkWindow, the MiniWindowDock, the Remarks list, deep links and
 * the outline that Go to leaves on the page. It lives in the app layout, so
 * docked chats stay open across page changes (N15). It never navigates except
 * on Go to (G-15).
 */

export interface Viewer {
  personId: string;
  name: string;
  role: AppRole;
}

/** What the window shows about the record a conversation is on. */
export interface ChatMeta {
  label: string;
  place: string;
  goToHref: string;
  goToLabel: string;
  /** The page_key a new remark from here is stored with (start_thread). */
  pageKey: string;
}

export interface ChatTarget {
  key: ConversationKey;
  meta: ChatMeta;
}

interface ActiveWindow {
  view: "chat" | "list" | "no-access";
  chat: ChatTarget | null;
  /** Remark the composer replies to first (a deep link or a list row). */
  threadId: string | null;
  messageId: string | null;
  /** Opened from the Remarks list: the header shows a back arrow to it. */
  fromList: boolean;
  /** Opened from a ?thread= link: closing removes it from the URL. */
  fromLink: boolean;
}

export interface DockItem extends ChatTarget {
  folded: boolean;
}

interface ThreadsContextValue {
  viewer: Viewer;
  openChat: (chat: ChatTarget, opener?: HTMLElement | null) => void;
  openThread: (
    threadId: string,
    options?: {
      messageId?: string | null;
      fromLink?: boolean;
      fromList?: boolean;
    },
  ) => Promise<void>;
  openList: (opener?: HTMLElement | null) => void;
  close: () => void;
  pin: (chat: ChatTarget) => boolean;
  unpin: (key: ConversationKey) => void;
  setFolded: (key: ConversationKey, folded: boolean) => void;
  goTo: (chat: ChatTarget, thread?: ThreadRow | null) => void;
  outline: (targets: readonly string[]) => void;
  dock: readonly DockItem[];
  dockFull: boolean;
  dismissDockFull: () => void;
  /** Bumped when remarks change (sends, moves): lists and counts read again. */
  version: number;
  bump: () => void;
}

const ThreadsContext = createContext<ThreadsContextValue | null>(null);

export function useThreads(): ThreadsContextValue {
  const value = useContext(ThreadsContext);
  if (!value)
    throw new Error("useThreads() needs a <PopoverProvider> above it.");
  return value;
}

/** The same as useThreads(), or null outside the signed-in shell (unit tests of pages). */
export function useThreadsOptional(): ThreadsContextValue | null {
  return useContext(ThreadsContext);
}

const DOCK_STORAGE = "kiganto.remarks.dock";

function readDock(): DockItem[] {
  try {
    const raw = sessionStorage.getItem(DOCK_STORAGE);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (d): d is DockItem =>
          !!d &&
          typeof d === "object" &&
          typeof (d as DockItem).key?.recordType === "string" &&
          typeof (d as DockItem).meta?.label === "string",
      )
      .slice(0, 3);
  } catch {
    return [];
  }
}

/** Derives what the window shows from a remark row (deep links and the Remarks list). */
export async function chatForThread(thread: ThreadRow): Promise<ChatTarget> {
  const key = conversationOf(thread);
  const slug =
    key.recordType === "brand" && key.recordId
      ? await brandSlug(key.recordId)
      : null;
  return {
    key,
    meta: {
      label: thread.record_label,
      place: placeOf(key, thread.record_label),
      goToHref: goToHref(key, thread.record_label, { slug }),
      goToLabel: goToLabel(key.recordType),
      pageKey: thread.page_key,
    },
  };
}

const OUTLINE_MS = 2_000;

/** Scrolls to the first element found for these anchors and outlines it for 2 seconds. */
function outlineOnPage(targets: readonly string[]) {
  let tries = 0;
  const find = () => {
    for (const id of targets) {
      const el = document.querySelector<HTMLElement>(
        `[data-remark-anchor="${CSS.escape(id)}"]`,
      );
      if (el) return el;
    }
    return null;
  };
  const attempt = () => {
    const el = find();
    if (!el) {
      tries += 1;
      if (tries < 50) setTimeout(attempt, 100);
      return;
    }
    el.scrollIntoView({ block: "center", behavior: "auto" });
    const before = {
      outline: el.style.outline,
      offset: el.style.outlineOffset,
    };
    el.style.outline = "2px solid var(--acc)";
    el.style.outlineOffset = "3px";
    el.dataset.outlined = "true";
    setTimeout(() => {
      el.style.outline = before.outline;
      el.style.outlineOffset = before.offset;
      delete el.dataset.outlined;
    }, OUTLINE_MS);
  };
  attempt();
}

export function PopoverProvider({
  viewer,
  children,
}: {
  viewer: Viewer;
  children: ReactNode;
}) {
  return (
    <BadgeProvider>
      <ThreadsLayer viewer={viewer}>{children}</ThreadsLayer>
    </BadgeProvider>
  );
}

function ThreadsLayer({
  viewer,
  children,
}: {
  viewer: Viewer;
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { refresh: refreshBadges } = useBadges();
  const [active, setActive] = useState<ActiveWindow | null>(null);
  const [dock, setDock] = useState<DockItem[]>([]);
  const [dockFull, setDockFull] = useState(false);
  const [version, setVersion] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const dockLoaded = useRef(false);

  useEffect(() => {
    setRealtimePerson(viewer.personId);
  }, [viewer.personId]);

  // The dock survives a reload of the tab (sessionStorage), not other tabs.
  // Read after hydration, so the server and the first client render agree.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDock(readDock());
    dockLoaded.current = true;
  }, []);
  useEffect(() => {
    if (!dockLoaded.current) return;
    try {
      sessionStorage.setItem(DOCK_STORAGE, JSON.stringify(dock));
    } catch {
      // Storage full or blocked: the dock still works for this page.
    }
  }, [dock]);

  // Sign-out: every Realtime channel removed and the socket closed before the
  // form posts (P1-T06r security I-2), and again when the shell unmounts.
  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement | null;
      if (form?.getAttribute("action") === SIGNOUT_PATH) {
        try {
          sessionStorage.removeItem(DOCK_STORAGE);
        } catch {
          // nothing to clear
        }
        clearAllDrafts();
        void teardownRealtime();
      }
    };
    document.addEventListener("submit", onSubmit, true);
    return () => {
      document.removeEventListener("submit", onSubmit, true);
      void teardownRealtime();
    };
  }, []);

  const bump = useCallback(() => {
    setVersion((v) => v + 1);
    refreshBadges();
  }, [refreshBadges]);

  const openChat = useCallback(
    (chat: ChatTarget, from?: HTMLElement | null) => {
      opener.current = from ?? (document.activeElement as HTMLElement | null);
      setActive({
        view: "chat",
        chat,
        threadId: null,
        messageId: null,
        fromList: false,
        fromLink: false,
      });
    },
    [],
  );

  const openList = useCallback((from?: HTMLElement | null) => {
    opener.current = from ?? (document.activeElement as HTMLElement | null);
    setActive({
      view: "list",
      chat: null,
      threadId: null,
      messageId: null,
      fromList: false,
      fromLink: false,
    });
  }, []);

  const outline = useCallback(
    (targets: readonly string[]) => outlineOnPage(targets),
    [],
  );

  const openThread = useCallback<ThreadsContextValue["openThread"]>(
    async (threadId, options = {}) => {
      if (!options.fromList)
        opener.current = document.activeElement as HTMLElement | null;
      const thread = await loadThread(threadId);
      if (!thread) {
        // Missing and not readable look the same: no text was sent (N3).
        setActive({
          view: "no-access",
          chat: null,
          threadId,
          messageId: null,
          fromList: !!options.fromList,
          fromLink: !!options.fromLink,
        });
        return;
      }
      const chat = await chatForThread(thread);
      if (options.fromLink) outlineOnPage(outlineTargets(thread));
      setActive({
        view: "chat",
        chat,
        threadId: thread.id,
        messageId: options.messageId ?? null,
        fromList: !!options.fromList,
        fromLink: !!options.fromLink,
      });
    },
    [],
  );

  const close = useCallback(() => {
    setActive((current) => {
      if (current?.fromLink) {
        const url = new URL(window.location.href);
        url.searchParams.delete("thread");
        url.searchParams.delete("msg");
        url.searchParams.delete("alert");
        window.history.replaceState(
          window.history.state,
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
      return null;
    });
  }, []);

  const dockRef = useRef<DockItem[]>([]);
  useEffect(() => {
    dockRef.current = dock;
  }, [dock]);
  const pin = useCallback((chat: ChatTarget) => {
    const result = addToDock(dockRef.current, { ...chat, folded: false });
    if (!result.ok) {
      setDockFull(true);
      return false;
    }
    dockRef.current = result.items;
    setDock(result.items);
    return true;
  }, []);

  const unpin = useCallback((key: ConversationKey) => {
    setDock((items) => items.filter((i) => !sameKey(i.key, key)));
    setDockFull(false);
  }, []);

  const setFolded = useCallback((key: ConversationKey, folded: boolean) => {
    setDock((items) =>
      items.map((i) => (sameKey(i.key, key) ? { ...i, folded } : i)),
    );
  }, []);

  const goTo = useCallback(
    (chat: ChatTarget, thread?: ThreadRow | null) => {
      // Go to closes the window and keeps the chat minimised in the dock.
      setDock((items) => {
        const result = addToDock(items, { ...chat, folded: true });
        return result.ok
          ? result.items.map((i) =>
              sameKey(i.key, chat.key) ? { ...i, folded: true } : i,
            )
          : result.items;
      });
      setActive(null);
      const targets = thread ? outlineTargets(thread) : [keyId(chat.key)];
      const target = chat.meta.goToHref.split("#")[0];
      if (target !== `${window.location.pathname}${window.location.search}`)
        router.push(target);
      outlineOnPage(targets);
    },
    [router],
  );

  const value = useMemo<ThreadsContextValue>(
    () => ({
      viewer,
      openChat,
      openThread,
      openList,
      close,
      pin,
      unpin,
      setFolded,
      goTo,
      outline,
      dock,
      dockFull,
      dismissDockFull: () => setDockFull(false),
      version,
      bump,
    }),
    [
      viewer,
      openChat,
      openThread,
      openList,
      close,
      pin,
      unpin,
      setFolded,
      goTo,
      outline,
      dock,
      dockFull,
      version,
      bump,
    ],
  );

  const onInbox = pathname === "/inbox" || pathname.startsWith("/inbox/");

  return (
    <ThreadsContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <DeepLinkOpener />
      </Suspense>
      <RemarkWindow
        state={active}
        opener={opener}
        onClose={close}
        onBackToList={() =>
          setActive({
            view: "list",
            chat: null,
            threadId: null,
            messageId: null,
            fromList: false,
            fromLink: false,
          })
        }
        onOpenFromList={(threadId) =>
          void openThread(threadId, { fromList: true })
        }
      />
      {/* Docked chats are hidden on the Inbox, where every chat is in the list (docs/03 §4). */}
      {onInbox ? null : <MiniWindowDock />}
    </ThreadsContext.Provider>
  );
}
