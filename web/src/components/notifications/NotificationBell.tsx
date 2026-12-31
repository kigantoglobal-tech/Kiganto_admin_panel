"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, Bell, BellOff, Check, LockKeyhole, X } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AlertView } from "@/components/alerts/AlertView";
import { ChatView } from "@/components/chats/ChatView";
import { Conversation } from "@/components/threads/Conversation";
import { loadThread } from "@/components/threads/data";
import {
  type ChatTarget,
  chatForThread,
  useThreads,
} from "@/components/threads/PopoverProvider";
import { BAR_BUTTON, BAR_COUNT } from "@/components/layout/bar-button";
import { Button } from "@/components/ui/button";
import { formatRelative } from "@/lib/format";
import { cn } from "@/lib/utils";
import { initials } from "@/components/threads/model";
import {
  chatIdOf,
  dockSignature,
  groupNotifications,
  lineExtra,
  messageOf,
  type NotificationLine,
  type NotificationRow,
  onBehalfChip,
  reasonChip,
} from "./model";
import { useNotifications } from "./NotificationsProvider";
import { UpdateView } from "./UpdateWindow";

type View =
  | { kind: "list" }
  | { kind: "loading"; row: NotificationRow }
  | {
      kind: "chat";
      chat: ChatTarget;
      threadId: string;
      messageId: string | null;
    }
  | { kind: "people"; chatId: string; messageId: string | null }
  | { kind: "update"; row: NotificationRow }
  | { kind: "alert"; id: string }
  | { kind: "no-access" };

/**
 * The bell (docs/03 §4): the count of unseen notifications, and a window in
 * the middle of the screen (440 px, light backdrop) with the latest 20 lines.
 * Clicking a line opens the remark or update right there, with a back arrow
 * to the list; the page underneath does not move. Go to (in the chat header)
 * is the only thing that navigates, and it closes the bell.
 */
export function NotificationBell() {
  const { rows, unseen, names, loaded, failed, patch, markAll, refresh } =
    useNotifications();
  const { dock } = useThreads();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState<View>({ kind: "list" });
  // Set once the bell is live (hydrated, the dock read): what e2e waits for
  // before its first click, and nothing a person sees.
  const [live, setLive] = useState(false);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLive(true);
  }, []);
  const buttonRef = useRef<HTMLButtonElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const popupRef = useRef<HTMLDivElement | null>(null);
  const pathname = usePathname();
  const lines = groupNotifications(rows, names).slice(0, 20);

  // Go to and Pin hand the chat to the dock and the page: the bell steps aside.
  // The dock is followed by what is in it, not by the array: its first read
  // after hydration is a new, equal array and must not close a bell just opened.
  const docked = dockSignature(dock);
  const seenDock = useRef(docked);
  const seenPath = useRef(pathname);
  useEffect(() => {
    if (seenDock.current === docked && seenPath.current === pathname) return;
    seenDock.current = docked;
    seenPath.current = pathname;
    // Following the page and the dock is what closes the bell.
    setOpen(false);
  }, [docked, pathname]);

  function close() {
    setOpen(false);
  }

  /** ✓ on a line: done, and the focus moves to the next line's ✓, else the previous, else the heading (QA D5). */
  function doneLine(line: NotificationLine) {
    const at = lines.findIndex((l) => l.key === line.key);
    const neighbour = lines[at + 1] ?? lines[at - 1] ?? null;
    void patch(
      line.rows.map((r) => r.id),
      { done_at: new Date().toISOString() },
    );
    window.requestAnimationFrame(() => {
      const popup = popupRef.current;
      const next = neighbour
        ? popup?.querySelector<HTMLElement>(
            `[data-bell-done="${CSS.escape(neighbour.key)}"]`,
          )
        : null;
      (
        next ?? popup?.querySelector<HTMLElement>("[data-bell-heading]")
      )?.focus();
    });
  }

  async function openLine(line: NotificationLine) {
    const row = line.newest;
    const now = new Date().toISOString();
    const ids = line.rows
      .filter((r) => !r.seen_at || !r.read_at)
      .map((r) => r.id);
    // A failed write puts the line back and says so (the provider's error toast).
    if (ids.length > 0) void patch(ids, { seen_at: now, read_at: now });
    const people = chatIdOf(row);
    if (people) {
      setView({ kind: "people", chatId: people, messageId: messageOf(row) });
      return;
    }
    if (!row.thread_id) {
      setView(
        row.alert_id
          ? { kind: "alert", id: row.alert_id }
          : { kind: "update", row },
      );
      return;
    }
    setView({ kind: "loading", row });
    try {
      const thread = await loadThread(row.thread_id);
      if (!thread) {
        setView({ kind: "no-access" });
        return;
      }
      const chat = await chatForThread(thread);
      setView({
        kind: "chat",
        chat,
        threadId: thread.id,
        messageId: messageOf(row),
      });
    } catch {
      setView({ kind: "no-access" });
    }
  }

  const title =
    view.kind === "chat"
      ? view.chat.meta.label
      : view.kind === "update"
        ? view.row.title
        : view.kind === "no-access"
          ? "No access to this remark"
          : "Notifications";

  return (
    <Dialog.Root
      open={open}
      modal="trap-focus"
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setView({ kind: "list" });
          refresh();
        }
      }}
    >
      <Dialog.Trigger
        ref={buttonRef}
        data-notification-bell=""
        data-live={live ? "" : undefined}
        aria-label={
          unseen > 0 ? `Notifications, ${unseen} new` : "Notifications"
        }
        className={BAR_BUTTON}
      >
        <Bell aria-hidden="true" className="size-4" />
        {unseen > 0 ? (
          <span
            aria-hidden="true"
            data-bell-count=""
            className={cn(BAR_COUNT, "bg-destructive text-sidebar")}
          >
            {unseen > 99 ? "99+" : unseen}
          </span>
        ) : null}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" />
        <Dialog.Popup
          ref={popupRef}
          data-bell-window=""
          finalFocus={buttonRef}
          initialFocus={
            view.kind === "chat" || view.kind === "people"
              ? () => {
                  const input = composerRef.current;
                  return input && !input.disabled ? input : popupRef.current;
                }
              : true
          }
          className={`bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex h-[90vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl transition-[opacity,translate] outline-none data-ending-style:opacity-0 data-starting-style:opacity-0 sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:h-[min(700px,calc(100vh-2rem))] sm:max-w-[calc(100vw-2rem)] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl ${view.kind === "chat" || view.kind === "people" || view.kind === "alert" ? "sm:w-[540px]" : "sm:w-[440px]"}`}
        >
          {view.kind === "chat" ? (
            <Conversation
              key={view.threadId}
              chat={view.chat}
              variant="window"
              focusThreadId={view.threadId}
              messageId={view.messageId}
              onBack={() => setView({ kind: "list" })}
              onClose={close}
              onGoTo={close}
              TitleAs={Dialog.Title}
              composerRef={composerRef}
            />
          ) : view.kind === "people" ? (
            <ChatView
              key={view.chatId}
              chatId={view.chatId}
              messageId={view.messageId}
              onBack={() => setView({ kind: "list" })}
              onClose={close}
              TitleAs={Dialog.Title}
              composerRef={composerRef}
            />
          ) : view.kind === "alert" ? (
            <AlertView
              key={view.id}
              alertId={view.id}
              onBack={() => setView({ kind: "list" })}
              onClose={close}
              onOpenOther={(id) => setView({ kind: "alert", id })}
              TitleAs={Dialog.Title}
            />
          ) : view.kind === "update" ? (
            <UpdateView
              row={view.row}
              onBack={() => setView({ kind: "list" })}
              onClose={close}
              onDone={() => {
                void patch([view.row.id], {
                  done_at: new Date().toISOString(),
                });
                setView({ kind: "list" });
              }}
              TitleAs={Dialog.Title}
            />
          ) : (
            <div className="flex h-full min-h-0 flex-col">
              <div className="flex items-center gap-2 border-b px-3 py-2">
                {view.kind === "no-access" ? (
                  <button
                    type="button"
                    onClick={() => setView({ kind: "list" })}
                    className="hover:bg-accent flex size-9 items-center justify-center rounded-lg"
                  >
                    <ArrowLeft aria-hidden="true" className="size-4" />
                    <span className="sr-only">Back to notifications</span>
                  </button>
                ) : null}
                <Dialog.Title
                  data-bell-heading=""
                  tabIndex={-1}
                  className="flex-1 truncate text-sm font-semibold outline-none"
                >
                  {title}
                </Dialog.Title>
                {view.kind === "list" && unseen > 0 ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      void markAll("seen");
                      // The button goes away with the count: the focus goes to the heading.
                      window.requestAnimationFrame(() =>
                        popupRef.current
                          ?.querySelector<HTMLElement>("[data-bell-heading]")
                          ?.focus(),
                      );
                    }}
                  >
                    Mark all seen
                  </Button>
                ) : null}
                <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Close</span>
                </Dialog.Close>
              </div>
              {view.kind === "no-access" ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                  <span className="bg-selected text-link flex size-11 items-center justify-center rounded-full">
                    <LockKeyhole aria-hidden="true" className="size-5" />
                  </span>
                  <p className="text-base font-semibold">
                    You don&apos;t have access to this remark
                  </p>
                  <p className="text-muted-foreground max-w-sm text-sm">
                    It is on a record that is not shared with you any more, or
                    it no longer exists.
                  </p>
                </div>
              ) : failed && !loaded ? (
                <div
                  role="alert"
                  className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center"
                >
                  <p className="text-base font-semibold">
                    Notifications could not be loaded
                  </p>
                  <p className="text-muted-foreground text-sm">
                    Your notifications are safe. Try again in a moment.
                  </p>
                  <Button variant="outline" onClick={refresh}>
                    Try again
                  </Button>
                </div>
              ) : !loaded ? (
                <p className="text-muted-foreground p-6 text-sm" role="status">
                  Loading notifications…
                </p>
              ) : lines.length === 0 ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
                  <span className="bg-muted flex size-11 items-center justify-center rounded-full">
                    <BellOff aria-hidden="true" className="size-5" />
                  </span>
                  <p className="text-base font-semibold">
                    You&apos;re all caught up
                  </p>
                  <p className="text-muted-foreground text-sm">
                    New remarks, mentions and updates for you show here.
                  </p>
                </div>
              ) : (
                <ul
                  className="min-h-0 flex-1 overflow-y-auto py-1"
                  aria-label="Latest notifications"
                >
                  {lines.map((line) => {
                    const row = line.newest;
                    const when = formatRelative(row.created_at);
                    const actor = row.actor_id
                      ? names.get(row.actor_id)
                      : undefined;
                    const loading =
                      view.kind === "loading" && view.row.id === row.id;
                    return (
                      <li
                        key={line.key}
                        data-bell-line=""
                        className="group relative flex items-start gap-2 px-2"
                      >
                        <button
                          type="button"
                          onClick={() => void openLine(line)}
                          aria-busy={loading || undefined}
                          className={`hover:bg-accent flex min-w-0 flex-1 items-start gap-3 rounded-lg p-2 text-left ${line.unseen ? "bg-selected/50" : ""}`}
                        >
                          <span
                            aria-hidden="true"
                            className="bg-muted flex size-8 shrink-0 items-center justify-center rounded-full text-xs font-semibold"
                          >
                            {actor ? (
                              initials(actor)
                            ) : (
                              <Bell className="size-4" />
                            )}
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center gap-2 text-xs">
                              <span className="bg-muted rounded px-1.5 py-0.5 font-medium">
                                {reasonChip(row)}
                              </span>
                              <span className="sr-only">. </span>
                              {onBehalfChip(row, names) ? (
                                <>
                                  <span
                                    data-on-behalf=""
                                    className="rounded border px-1.5 py-0.5 font-medium"
                                  >
                                    {onBehalfChip(row, names)}
                                  </span>
                                  <span className="sr-only">. </span>
                                </>
                              ) : null}
                              <span className="text-muted-foreground">
                                {when}
                              </span>
                              <span className="sr-only">. </span>
                              {line.unread ? (
                                <span
                                  className="bg-primary size-2 rounded-full"
                                  aria-hidden="true"
                                />
                              ) : null}
                            </span>
                            <span className="mt-1 line-clamp-2 block text-sm">
                              {line.title}
                              {line.count > 1 ? (
                                <span className="text-muted-foreground">
                                  {" "}
                                  ({line.count})
                                </span>
                              ) : null}
                              <span className="sr-only">{lineExtra(line)}</span>
                            </span>
                            {row.body ? (
                              <span className="text-muted-foreground mt-0.5 line-clamp-1 block text-xs">
                                {row.body}
                              </span>
                            ) : null}
                          </span>
                        </button>
                        <button
                          type="button"
                          data-bell-done={line.key}
                          onClick={() => doneLine(line)}
                          className="hover:bg-accent mt-2 flex size-8 shrink-0 items-center justify-center rounded-lg"
                        >
                          <Check aria-hidden="true" className="size-4" />
                          <span className="sr-only">
                            Mark done: {line.title}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
              {view.kind === "list" || view.kind === "loading" ? (
                <div className="border-t p-2 text-center">
                  <Link
                    href="/inbox"
                    onClick={close}
                    className="text-link text-sm font-medium underline-offset-4 hover:underline"
                  >
                    Open the Inbox
                  </Link>
                </div>
              ) : null}
            </div>
          )}
        </Dialog.Popup>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
