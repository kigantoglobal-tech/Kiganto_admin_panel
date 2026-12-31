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
import { noAccessHref } from "@/components/access/scope";
import { parseDeepLink } from "@/lib/deeplink";
import { forgetPlaces } from "@/lib/places";
import { SIGNOUT_PATH } from "@/lib/supabase/routes";
import { BadgeProvider, useBadges } from "./BadgeProvider";
import { closedRecord, loadThread, recordRef } from "./data";
import { DeepLinkOpener } from "./DeepLinkOpener";
import { clearUnsent } from "@/components/chats/unsent";
import { clearAllDrafts, keepOnlyDraftsOf } from "./drafts";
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
import { createClient } from "@/lib/supabase/browser";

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
  /** No access: where to ask for the record, if the page behind names it. */
  requestHref?: string | null;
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
  /** Opens a page and outlines the first of `targets` found there (Go to, also of an alert). */
  visit: (href: string, targets: readonly string[]) => void;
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

/** The dock is kept per person, like drafts (review L-1). */
function dockKey(personId: string): string {
  return `${DOCK_STORAGE}.${personId}`;
}

/** Removes the dock of everyone but `personId` (everyone when null). */
function dropDocks(personId: string | null): void {
  try {
    for (let i = sessionStorage.length - 1; i >= 0; i -= 1) {
      const k = sessionStorage.key(i);
      if (k?.startsWith(DOCK_STORAGE) && (!personId || k !== dockKey(personId)))
        sessionStorage.removeItem(k);
    }
  } catch {
    // nothing to clear
  }
}

/** Everything the remarks layer keeps on this device, gone: on sign-out or when the session ends. */
function forgetDevice(): void {
  dropDocks(null);
  clearAllDrafts();
  clearUnsent();
  forgetPlaces();
}

function readDock(personId: string): DockItem[] {
  try {
    const raw = sessionStorage.getItem(dockKey(personId));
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
  // The conversation is the record's; Go to leads to the row this remark is on.
  const place = { ...key, anchor: thread.anchor };
  return {
    key,
    meta: {
      label: thread.record_label,
      place: placeOf(key, thread.record_label),
      goToHref: goToHref(place, thread.record_label, await recordRef(thread)),
      goToLabel: goToLabel(key.recordType),
      pageKey: thread.page_key,
    },
  };
}

const OUTLINE_MS = 2_000;
/** How long Go to waits for the destination page before it gives up on the outline. */
const GO_TO_WAIT_MS = 5_000;

/** The link's own parameters (?thread=, &msg=, ?alert=) do not make it another page. */
function withoutLinkParams(href: string): string {
  const url = new URL(href, window.location.origin);
  for (const p of ["thread", "msg", "alert"]) url.searchParams.delete(p);
  url.searchParams.sort();
  return `${url.pathname}?${url.searchParams.toString()}`;
}

/** Is the browser already at this href? */
function sameLocation(href: string): boolean {
  return withoutLinkParams(href) === withoutLinkParams(window.location.href);
}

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
  // The path the shell has rendered: set after the new route's commit, so
  // anchors found once it matches belong to the destination page.
  const renderedPath = useRef(pathname);
  useEffect(() => {
    renderedPath.current = pathname;
  }, [pathname]);
  const { refresh: refreshBadges } = useBadges();
  const [active, setActive] = useState<ActiveWindow | null>(null);
  const [dock, setDock] = useState<DockItem[]>([]);
  const [dockFull, setDockFull] = useState(false);
  const [version, setVersion] = useState(0);
  const opener = useRef<HTMLElement | null>(null);
  const dockLoaded = useRef(false);
  /** Go to's outline, kept until the destination page has rendered (review D-1). */
  const pendingOutline = useRef<{
    href: string;
    targets: readonly string[];
    until: number;
  } | null>(null);

  // Nobody waits for a page any more once this is gone.
  useEffect(
    () => () => {
      pendingOutline.current = null;
    },
    [],
  );

  useEffect(() => {
    setRealtimePerson(viewer.personId);
  }, [viewer.personId]);

  // The dock survives a reload of the tab (sessionStorage), not other tabs.
  // Read after hydration, so the server and the first client render agree.
  // Another person's drafts and dock never reach this one (review L-1).
  useEffect(() => {
    keepOnlyDraftsOf(viewer.personId);
    dropDocks(viewer.personId);
    dockLoaded.current = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDock(readDock(viewer.personId));
    dockLoaded.current = true;
  }, [viewer.personId]);
  useEffect(() => {
    if (!dockLoaded.current) return;
    try {
      sessionStorage.setItem(dockKey(viewer.personId), JSON.stringify(dock));
    } catch {
      // Storage full or blocked: the dock still works for this page.
    }
  }, [dock, viewer.personId]);

  // A session that ends any other way (expiry, revocation, sign-out in
  // another tab or from a page outside the shell) clears the same things.
  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    try {
      const { data } = createClient().auth.onAuthStateChange((event) => {
        if (event === "SIGNED_OUT") {
          forgetDevice();
          void teardownRealtime();
        }
      });
      unsubscribe = () => data.subscription.unsubscribe();
    } catch {
      // No client (unit tests without env): the sign-out form still clears.
    }
    return () => unsubscribe?.();
  }, []);

  // Sign-out: every Realtime channel removed and the socket closed before the
  // form posts (P1-T06r security I-2), and again when the shell unmounts.
  useEffect(() => {
    const onSubmit = (event: SubmitEvent) => {
      const form = event.target as HTMLFormElement | null;
      if (form?.getAttribute("action") === SIGNOUT_PATH) {
        forgetDevice();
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
      // A second link while the window is open: focus still goes back to what opened it first.
      const focused = document.activeElement as HTMLElement | null;
      if (!options.fromList && !focused?.closest("[data-remark-window]"))
        opener.current = focused;
      const thread = await loadThread(threadId);
      if (!thread) {
        // Missing and not readable look the same: no text was sent (N3).
        // The Portal Admin asks for no brand or project (docs/04 §1).
        const closed =
          options.fromLink && viewer.role !== "portal_admin"
            ? await closedRecord(window.location.pathname)
            : null;
        setActive({
          requestHref:
            closed && noAccessHref(closed.scopeType, closed.reference),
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
    [viewer.role],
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

  const visit = useCallback(
    (href: string, targets: readonly string[]) => {
      const target = href.split("#")[0];
      // A link to an alert opens its window, so it is followed even to the page the person is on.
      const opens = parseDeepLink(target).overlay?.kind === "alert";
      if (sameLocation(target) && !opens) {
        pendingOutline.current = null;
        outlineOnPage(targets);
        return;
      }
      // Outline on the destination only: the page being left may show the
      // same record (a list row), and that must never be the one outlined.
      pendingOutline.current = {
        href: target,
        targets,
        until: Date.now() + GO_TO_WAIT_MS,
      };
      router.push(target);
      const check = () => {
        const pending = pendingOutline.current;
        if (!pending || pending.href !== target) return;
        if (Date.now() > pending.until) {
          pendingOutline.current = null; // navigation never finished: give up
          return;
        }
        if (
          sameLocation(pending.href) &&
          renderedPath.current ===
            new URL(pending.href, window.location.origin).pathname
        ) {
          pendingOutline.current = null;
          outlineOnPage(pending.targets);
          return;
        }
        setTimeout(check, 50);
      };
      setTimeout(check, 50);
    },
    [router],
  );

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
      // The chat of a whole record holds remarks on its rows too: Go to leads to the row of this one.
      if (thread?.anchor && !chat.key.anchor)
        void chatForThread(thread).then(
          (own) => visit(own.meta.goToHref, targets),
          () => visit(chat.meta.goToHref, targets),
        );
      else visit(chat.meta.goToHref, targets);
    },
    [visit],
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
      visit,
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
      visit,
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
