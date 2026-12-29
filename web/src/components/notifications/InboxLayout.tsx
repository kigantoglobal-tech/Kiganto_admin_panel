"use client";

import { Info, MessagesSquare } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MyAlerts, useMyAlerts } from "@/components/alerts/MyAlerts";
import { EmptyState } from "@/components/data/EmptyState";
import { ErrorState } from "@/components/data/ErrorState";
import { Conversation } from "@/components/threads/Conversation";
import { type ListData, loadRemarksList } from "@/components/threads/data";
import { CutNote } from "@/components/threads/RemarksList";
import {
  OPEN_STATUSES,
  placeOf,
  type ThreadRow,
} from "@/components/threads/model";
import {
  type ChatTarget,
  chatForThread,
  useThreads,
} from "@/components/threads/PopoverProvider";
import { Button } from "@/components/ui/button";
import { isGoing, shortcutsOn } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { ConversationDetails } from "./ConversationDetails";
import { ConversationList } from "./ConversationList";
import {
  namesOf,
  newestForThreads,
  searchMessages,
  unreadByThread,
} from "./data";
import {
  buildInboxRows,
  filterCounts,
  ilikePattern,
  type InboxFilter,
  type InboxRow,
  isShortcutTarget,
  matchesSearch,
  passesInboxFilter,
  sortInboxRows,
  step,
} from "./inbox-model";
import {
  groupNotifications,
  type NotificationLine,
  type NotificationRow,
} from "./model";
import { useNotifications } from "./NotificationsProvider";
import { SnoozeDialog, UpdatesList } from "./UpdatesList";

const DETAILS_STORAGE = "kiganto.inbox.details";

type InboxTab = "chats" | "updates" | "alerts";

function useMedia(query: string): boolean {
  const [matches, setMatches] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const update = () => setMatches(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/** The remark the chat starts on: the newest unread one, else the most pressing open one, else the newest. */
function startThread(
  row: InboxRow,
  unread: ReadonlyMap<string, readonly NotificationRow[]>,
): ThreadRow {
  const threads = row.conversation.threads;
  const withUnread = threads.find((t) => (unread.get(t.id)?.length ?? 0) > 0);
  return (
    withUnread ??
    threads.find((t) => OPEN_STATUSES.includes(t.status)) ??
    [...threads].sort((a, b) =>
      (b.last_message_at ?? b.created_at).localeCompare(
        a.last_message_at ?? a.created_at,
      ),
    )[0]
  );
}

/**
 * The Inbox (docs/03 §4, G-15): a messenger. The conversation list (340 px)
 * beside the same chat the RemarkWindow shows, as a pane, and on screens
 * 1200 px and wider a details panel (290 px). Updates holds everything that is
 * not a remark; Alerts the alerts that are mine or were escalated to me
 * (docs/03 §5). On a phone the list and the chat take turns, with a back arrow.
 */
export function InboxLayout({
  initialTab = "chats",
}: {
  /** /inbox?tab=alerts opens on that tab. */
  initialTab?: InboxTab;
}) {
  const { viewer, version: threadsVersion } = useThreads();
  const notifications = useNotifications();
  const me = viewer.personId;

  const [tab, setTab] = useState<InboxTab>(initialTab);
  const alerts = useMyAlerts(notifications.version);
  const [data, setData] = useState<ListData | null>(null);
  const [unread, setUnread] = useState<Map<string, NotificationRow[]>>(
    new Map(),
  );
  const [names, setNames] = useState<Map<string, string>>(new Map());
  const [failed, setFailed] = useState(false);
  const [filter, setFilter] = useState<InboxFilter>("all");
  const [query, setQuery] = useState("");
  const [messageHits, setMessageHits] = useState<Set<string>>(new Set());
  const [searching, setSearching] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [chat, setChat] = useState<ChatTarget | null>(null);
  const [chatFailed, setChatFailed] = useState(false);
  const chatRequest = useRef(0);
  const [focusThreadId, setFocusThreadId] = useState<string | null>(null);
  const [details, setDetails] = useState(true);
  const [snoozing, setSnoozing] = useState<NotificationLine | null>(null);
  const [updateCursor, setUpdateCursor] = useState<string | null>(null);
  const [readLocally, setReadLocally] = useState<Set<string>>(new Set());
  const searchRef = useRef<HTMLInputElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  /** After a snooze, the update row (key) the focus goes to; "" for the Updates tab (QA D5). */
  const snoozeReturn = useRef<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const wide = useMedia("(min-width: 1200px)");
  const phone = !useMedia("(min-width: 768px)");

  // Details shown or hidden: the choice is kept.
  useEffect(() => {
    try {
      // Reading the kept choice once, after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDetails(window.localStorage.getItem(DETAILS_STORAGE) !== "hidden");
    } catch {
      // Private mode: shown.
    }
  }, []);
  function toggleDetails() {
    setDetails((d) => {
      try {
        window.localStorage.setItem(DETAILS_STORAGE, d ? "hidden" : "shown");
      } catch {
        // Not kept.
      }
      return !d;
    });
  }

  // Read the list again when remarks or notifications change (sends, hints, focus, the 60 s timer).
  const loadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const load = useCallback(async () => {
    try {
      const [list, byThread] = await Promise.all([
        loadRemarksList(me),
        unreadByThread(),
      ]);
      const ids = new Set<string>();
      for (const m of list.latest.values()) ids.add(m.author_id);
      for (const t of list.threads) if (t.assignee_id) ids.add(t.assignee_id);
      const nameMap = await namesOf(ids);
      setData(list);
      setUnread(byThread);
      setNames(nameMap);
      setReadLocally(new Set());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [me]);
  // One read at a time: a change while one is waiting joins it (a burst of
  // changes can never keep pushing the read back), and a change while one is
  // running asks for one more after it.
  const loading = useRef(false);
  const again = useRef(false);
  const run = useCallback(async () => {
    loadTimer.current = null;
    if (loading.current) {
      again.current = true;
      return;
    }
    loading.current = true;
    try {
      await load();
    } finally {
      loading.current = false;
      if (again.current) {
        again.current = false;
        loadTimer.current = setTimeout(() => void run(), 150);
      }
    }
  }, [load]);
  useEffect(() => {
    if (!loadTimer.current)
      loadTimer.current = setTimeout(() => void run(), 100);
  }, [run, threadsVersion, notifications.version]);
  useEffect(
    () => () => {
      if (loadTimer.current) clearTimeout(loadTimer.current);
    },
    [],
  );

  // Message text is searched in the database (RLS), a moment after typing stops.
  useEffect(() => {
    const text = query.trim();
    if (text.length < 2) {
      // Clearing the hits follows the search box.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setMessageHits(new Set());
      setSearching(false);
      return;
    }
    setSearching(true);
    let live = true;
    const t = setTimeout(() => {
      searchMessages(ilikePattern(text.slice(0, 100)))
        .then((hits) => {
          if (live) setMessageHits(hits);
        })
        .catch(() => {
          if (live) setMessageHits(new Set());
        })
        .finally(() => {
          if (live) setSearching(false);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(t);
    };
  }, [query]);

  const allRows = useMemo(() => {
    if (!data) return [];
    const effective = new Map(unread);
    for (const tid of readLocally) effective.delete(tid);
    return sortInboxRows(
      buildInboxRows({
        threads: data.threads,
        raised: data.raised,
        latest: data.latest,
        unreadByThread: effective,
        meId: me,
      }),
    );
  }, [data, unread, readLocally, me]);

  const searched = useMemo(
    () =>
      allRows.filter((row) =>
        matchesSearch(row, query, {
          place: placeOf(row.key, row.label),
          names: [
            ...(row.latest ? [names.get(row.latest.author_id) ?? ""] : []),
            ...row.conversation.threads.map((t) =>
              t.assignee_id ? (names.get(t.assignee_id) ?? "") : "",
            ),
          ],
          messageHits,
        }),
      ),
    [allRows, query, names, messageHits],
  );
  const counts = useMemo(() => filterCounts(searched), [searched]);
  const rows = useMemo(
    () => searched.filter((row) => passesInboxFilter(row, filter)),
    [searched, filter],
  );
  const openRow = allRows.find((r) => r.id === openId) ?? null;

  const updates = useMemo(
    () =>
      groupNotifications(
        notifications.rows.filter((r) => !r.thread_id),
        notifications.names,
      ),
    [notifications.rows, notifications.names],
  );
  const unreadChats = allRows.filter((r) => r.unread > 0).length;
  const unreadUpdates = updates.filter((l) => l.unread).length;
  const waiting = allRows.filter((r) => r.waiting).length;

  async function openConversation(row: InboxRow) {
    setOpenId(row.id);
    setCursor(row.id);
    const thread = startThread(row, unread);
    setFocusThreadId(thread.id);
    // Opening marks it read (the chat calls mark_threads_read); the row shows it at once.
    setReadLocally(
      (s) => new Set([...s, ...row.conversation.threads.map((t) => t.id)]),
    );
    setChat(null);
    setChatFailed(false);
    // Only the newest request decides what the pane shows.
    chatRequest.current += 1;
    const request = chatRequest.current;
    try {
      const next = await chatForThread(thread);
      if (request === chatRequest.current) setChat(next);
    } catch {
      // QA D4: an error with Retry, never an endless "Opening the conversation…".
      if (request === chatRequest.current) setChatFailed(true);
    }
  }

  function backToList() {
    chatRequest.current += 1;
    setOpenId(null);
    setChat(null);
    setChatFailed(false);
    window.requestAnimationFrame(() => {
      const el = listRef.current?.querySelector<HTMLElement>(
        `[data-conversation-row="${CSS.escape(cursor ?? "")}"]`,
      );
      el?.focus();
    });
  }

  async function markConversationUnread(row: InboxRow) {
    let id: string | null;
    try {
      id = await newestForThreads(row.conversation.threads.map((t) => t.id));
    } catch {
      notifications.reportError(
        "That did not work. Nothing was changed.",
        () => void markConversationUnread(row),
      );
      return;
    }
    if (!id) return;
    // A failed write leaves the conversation as it was and says so (QA D3).
    const saved = await notifications.patch([id], { read_at: null });
    if (saved && openId === row.id) {
      chatRequest.current += 1;
      setOpenId(null);
      setChat(null);
      setChatFailed(false);
    }
    void load();
  }

  function focusRow(selector: string) {
    window.requestAnimationFrame(() => {
      listRef.current?.querySelector<HTMLElement>(selector)?.focus();
    });
  }

  // Keys (docs/03 §4): J/K, Enter, /, Esc on a phone, U; in Updates E and H.
  const keyState = useRef<{
    rows: readonly InboxRow[];
    updates: readonly NotificationLine[];
    cursor: string | null;
    updateCursor: string | null;
    tab: InboxTab;
    openRow: InboxRow | null;
    phone: boolean;
    act: {
      openConversation: (row: InboxRow) => Promise<void>;
      markConversationUnread: (row: InboxRow) => Promise<void>;
      backToList: () => void;
      openUpdate: (line: NotificationLine) => void;
      doneUpdate: (line: NotificationLine) => void;
      markUpdateUnread: (line: NotificationLine) => void;
    } | null;
  }>({
    rows: [],
    updates: [],
    cursor: null,
    updateCursor: null,
    tab: "chats",
    openRow: null,
    phone: false,
    act: null,
  });
  // The handler is added once; it reads this render's state and functions here.
  useEffect(() => {
    keyState.current = {
      rows,
      updates,
      cursor,
      updateCursor,
      tab,
      openRow,
      phone,
      act: {
        openConversation,
        markConversationUnread,
        backToList,
        openUpdate,
        doneUpdate,
        markUpdateUnread: (line) =>
          void notifications.patch(
            line.rows.map((r) => r.id),
            { read_at: null },
          ),
      },
    };
  });
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!isShortcutTarget(event) || isGoing(event)) return;
      const s = keyState.current;
      const act = s.act;
      if (!act) return;
      const key = event.key;
      if (key.length === 1 && !shortcutsOn()) return;
      if (key === "/") {
        event.preventDefault();
        setTab("chats");
        searchRef.current?.focus();
        return;
      }
      if (key === "Escape" && s.phone && s.openRow) {
        event.preventDefault();
        act.backToList();
        return;
      }
      // Alerts are plain buttons: Tab and Enter; E, H and U are not theirs.
      if (s.tab === "alerts") return;
      const lower = key.length === 1 ? key.toLowerCase() : key;
      if (s.tab === "chats") {
        const ids = s.rows.map((r) => r.id);
        const at = s.cursor ? ids.indexOf(s.cursor) : -1;
        if (lower === "j" || lower === "k") {
          event.preventDefault();
          const next = step(at, lower === "j" ? 1 : -1, ids.length);
          if (next < 0) return;
          setCursor(ids[next]);
          focusRow(`[data-conversation-row="${CSS.escape(ids[next])}"]`);
        } else if (
          key === "Enter" &&
          at >= 0 &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          void act.openConversation(s.rows[at]);
        } else if (lower === "u") {
          const row = (at >= 0 ? s.rows[at] : null) ?? s.openRow;
          if (row) {
            event.preventDefault();
            void act.markConversationUnread(row);
          }
        }
      } else {
        const keys = s.updates.map((l) => l.key);
        const at = s.updateCursor ? keys.indexOf(s.updateCursor) : -1;
        const line = at >= 0 ? s.updates[at] : null;
        if (lower === "j" || lower === "k") {
          event.preventDefault();
          const next = step(at, lower === "j" ? 1 : -1, keys.length);
          if (next < 0) return;
          setUpdateCursor(keys[next]);
          focusRow(`[data-update-row="${CSS.escape(keys[next])}"]`);
        } else if (!line) {
          return;
        } else if (
          key === "Enter" &&
          !(event.target instanceof HTMLButtonElement)
        ) {
          event.preventDefault();
          act.openUpdate(line);
        } else if (lower === "e") {
          event.preventDefault();
          act.doneUpdate(line);
        } else if (lower === "h") {
          event.preventDefault();
          setSnoozing(line);
        } else if (lower === "u") {
          event.preventDefault();
          act.markUpdateUnread(line);
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  function openUpdate(line: NotificationLine) {
    setUpdateCursor(line.key);
    const others = line.rows
      .filter((r) => r.id !== line.newest.id && !r.read_at)
      .map((r) => r.id);
    if (others.length > 0) {
      const now = new Date().toISOString();
      void notifications.patch(others, { read_at: now, seen_at: now });
    }
    notifications.openUpdate(line.newest);
  }
  function doneUpdate(line: NotificationLine) {
    const keys = updates.map((l) => l.key);
    const at = keys.indexOf(line.key);
    const next = keys[at + 1] ?? keys[at - 1] ?? null;
    setUpdateCursor(next);
    // A failed write puts the row back and says so (the provider's error toast).
    void notifications.patch(
      line.rows.map((r) => r.id),
      { done_at: new Date().toISOString() },
    );
    if (next) focusRow(`[data-update-row="${CSS.escape(next)}"]`);
    else focusTab("updates");
  }
  function focusTab(id: "chats" | "updates") {
    window.requestAnimationFrame(() =>
      document.getElementById(`inbox-tab-${id}`)?.focus(),
    );
  }
  function snoozeUpdate(line: NotificationLine, until: Date) {
    const keys = updates.map((l) => l.key);
    const at = keys.indexOf(line.key);
    const next = keys[at + 1] ?? keys[at - 1] ?? null;
    setUpdateCursor(next);
    snoozeReturn.current = next ?? "";
    setSnoozing(null);
    void notifications.patch(
      line.rows.map((r) => r.id),
      { snoozed_until: until.toISOString() },
    );
  }

  // G-10: no counts until they are known, and "could not be loaded" when they are not.
  const countsFailed =
    (failed && !data) || (notifications.failed && !notifications.loaded);
  const countsReady = data !== null && notifications.loaded;

  const showDetails = wide && details && openRow !== null && tab === "chats";
  const showList = !phone || !openRow || tab !== "chats";
  const showPane = !phone || (openRow !== null && tab === "chats");

  return (
    <div className="flex h-[calc(100dvh-3.5rem-4rem)] min-h-[420px] flex-col md:h-[calc(100dvh-3.5rem)]">
      {/* On a phone the chat takes the whole screen, and the title is still said. */}
      {showList ? null : <h1 className="sr-only">Inbox</h1>}
      <div className="flex min-h-0 flex-1">
        {showList ? (
          <div
            ref={listRef}
            className="bg-card flex min-h-0 w-full flex-col border-r md:w-[340px] md:shrink-0"
          >
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-4 pt-4 pb-2">
              <h1
                ref={headingRef}
                tabIndex={-1}
                className="text-[22px] leading-tight font-semibold outline-none"
              >
                Inbox
              </h1>
              <p
                className="text-muted-foreground min-w-0 flex-1 text-[13px]"
                data-inbox-summary={
                  countsFailed ? "failed" : countsReady ? "ready" : "loading"
                }
                role={countsFailed ? "status" : undefined}
              >
                {countsFailed
                  ? "Counts could not be loaded"
                  : countsReady
                    ? `${unreadChats + unreadUpdates} unread · ${waiting} waiting for you`
                    : "Loading counts…"}
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={!countsReady || unreadChats + unreadUpdates === 0}
                onClick={() => {
                  // The button is disabled once nothing is unread: the focus goes to the heading.
                  window.requestAnimationFrame(() =>
                    headingRef.current?.focus(),
                  );
                  void notifications.markAll("read").finally(() => void load());
                }}
              >
                Mark all read
              </Button>
            </div>
            <div
              role="tablist"
              aria-label="Inbox"
              className="flex gap-1 border-b px-2.5"
            >
              {(
                [
                  ["chats", "Chats", unreadChats],
                  ["updates", "Updates", unreadUpdates],
                  ["alerts", "Alerts", alerts.open],
                ] as const
              ).map(([id, label, count]) => (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  id={`inbox-tab-${id}`}
                  aria-selected={tab === id}
                  aria-controls={`inbox-panel-${id}`}
                  onClick={() => setTab(id)}
                  className={cn(
                    "-mb-px inline-flex min-h-[42px] items-center gap-1.5 border-b-2 px-2.5 text-sm font-medium",
                    tab === id
                      ? "border-primary text-foreground"
                      : "text-muted-foreground hover:text-foreground border-transparent",
                  )}
                >
                  {label}
                  {count > 0 ? (
                    <span className="bg-primary text-primary-foreground min-w-[19px] rounded-full px-1.5 text-center text-[11px] leading-[19px] font-semibold tabular-nums">
                      {count}
                    </span>
                  ) : null}
                </button>
              ))}
            </div>
            <div
              role="tabpanel"
              id={`inbox-panel-${tab}`}
              aria-labelledby={`inbox-tab-${tab}`}
              className="flex min-h-0 flex-1 flex-col"
            >
              {tab === "alerts" ? (
                <MyAlerts alerts={alerts} />
              ) : tab === "updates" ? (
                notifications.failed && !notifications.loaded ? (
                  <ErrorState
                    title="Updates could not be loaded"
                    description="Your updates are safe. Try again in a moment."
                    retry={notifications.refresh}
                  />
                ) : (
                  <UpdatesList
                    lines={updates}
                    cursorKey={updateCursor}
                    onOpen={openUpdate}
                    onDone={doneUpdate}
                    onSnooze={setSnoozing}
                  />
                )
              ) : failed && !data ? (
                <div className="p-3">
                  <ErrorState
                    title="Your conversations could not be loaded"
                    description="Your remarks are safe. Try again in a moment."
                    retry={() => void load()}
                  />
                </div>
              ) : !data ? (
                <p className="text-muted-foreground p-4 text-sm" role="status">
                  Loading conversations…
                </p>
              ) : allRows.length === 0 ? (
                <div className="p-3">
                  <EmptyState
                    title="No conversations yet"
                    icon={MessagesSquare}
                    headingLevel={2}
                  >
                    Remarks on records you can open show here as chats. Start
                    one from any record with the remarks button.
                  </EmptyState>
                </div>
              ) : (
                <>
                  <ConversationList
                    rows={rows}
                    counts={counts}
                    filter={filter}
                    onFilter={setFilter}
                    query={query}
                    onQuery={setQuery}
                    searchRef={searchRef}
                    openId={openId}
                    cursorId={cursor}
                    onOpen={(row) => void openConversation(row)}
                    names={names}
                    searching={searching}
                  />
                  {data.cut ? <CutNote /> : null}
                </>
              )}
            </div>
          </div>
        ) : null}
        {showPane ? (
          <section
            aria-label="Chat"
            // On a phone it stands over the list: Back leads to the list, as Escape and the arrow do (WayBack).
            data-back-closes={phone && openRow ? "" : undefined}
            className={cn(
              "flex min-h-0 min-w-0 flex-1 flex-col",
              tab !== "chats" && phone && "hidden",
            )}
          >
            {openRow && chat && tab === "chats" ? (
              <Conversation
                // The chat takes its reply target when it opens: a remark picked in Details opens it again on that one.
                key={`${openRow.id}|${focusThreadId ?? ""}`}
                chat={chat}
                variant="pane"
                focusThreadId={focusThreadId}
                onBack={phone ? backToList : undefined}
                headActions={
                  wide ? (
                    <button
                      type="button"
                      aria-pressed={details}
                      onClick={toggleDetails}
                      className="hover:bg-accent aria-pressed:bg-selected aria-pressed:text-link flex size-9 shrink-0 items-center justify-center rounded-lg"
                    >
                      <Info aria-hidden="true" className="size-4" />
                      <span className="sr-only">Details</span>
                    </button>
                  ) : null
                }
              />
            ) : openRow && tab === "chats" && chatFailed ? (
              <div className="p-6">
                <ErrorState
                  title="This conversation could not be opened"
                  description="Its messages are safe. Try again in a moment."
                  retry={() => void openConversation(openRow)}
                />
              </div>
            ) : openRow && tab === "chats" ? (
              <p className="text-muted-foreground p-6 text-sm" role="status">
                Opening the conversation…
              </p>
            ) : (
              <div className="flex flex-1 items-center justify-center p-6">
                <EmptyState
                  title="Pick a conversation"
                  icon={MessagesSquare}
                  headingLevel={2}
                  className="max-w-[420px] border-transparent"
                  action={
                    waiting > 0 ? (
                      <Button
                        variant="outline"
                        onClick={() => {
                          setTab("chats");
                          setFilter("waiting");
                        }}
                      >
                        Show the {waiting} waiting for you
                      </Button>
                    ) : undefined
                  }
                >
                  Every remark you can see is here as a chat: on KPIs, pages,
                  brands and tasks. Your messages are on the right, everyone
                  else&apos;s on the left. Use J and K to move and Enter to
                  open.
                </EmptyState>
              </div>
            )}
          </section>
        ) : null}
        {showDetails && openRow ? (
          <div className="bg-card w-[290px] shrink-0 border-l">
            <ConversationDetails
              key={openRow.id}
              row={openRow}
              chat={chat}
              focusThreadId={focusThreadId}
              onFocusThread={setFocusThreadId}
              names={names}
            />
          </div>
        ) : null}
      </div>
      <SnoozeDialog
        line={snoozing}
        onClose={() => setSnoozing(null)}
        onSnooze={snoozeUpdate}
        finalFocus={() => {
          // Cancelled: back to where it was. Snoozed: the row is gone, so its neighbour or the tab.
          const key = snoozeReturn.current;
          snoozeReturn.current = null;
          if (key === null) return null;
          return (
            (key
              ? listRef.current?.querySelector<HTMLElement>(
                  `[data-update-row="${CSS.escape(key)}"]`,
                )
              : null) ?? document.getElementById("inbox-tab-updates")
          );
        }}
      />
    </div>
  );
}
