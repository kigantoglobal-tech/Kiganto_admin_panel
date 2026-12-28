"use client";

import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Briefcase,
  ChartColumn,
  Download,
  FileText,
  MessageSquare,
  Pin,
  RotateCw,
  SquareCheckBig,
  X,
} from "lucide-react";
import {
  type ElementType,
  type ReactNode,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { StatusChip } from "@/components/data/StatusChip";
import { ErrorState } from "@/components/data/ErrorState";
import { enumLabel } from "@/lib/enums";
import { formatTime } from "@/lib/format";
import { answerOr } from "@/lib/keep-typed";
import { isPlainKey } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";
import { signAttachment } from "./attachment-action";
import { useBadges } from "./BadgeProvider";
import { type StatusAction, Composer } from "./Composer";
import {
  type ConversationData,
  loadConversation,
  loadOlder,
  loadRights,
  markRead,
  moveThread,
  muteThread,
  sendReply,
  setReaction,
  ThreadsError,
  type UnreadAbove,
  watchThread,
} from "./data";
import {
  EditForm,
  OwnTools,
  Reactions,
  ReactPicker,
  ReasonPanel,
  RemovePanel,
} from "./MessageTools";
import {
  type Actions,
  actionsFor,
  type Attachment,
  attachmentsOf,
  buildTimeline,
  canMute,
  canRaiseTyped,
  type DbRights,
  defaultReplyTarget,
  editRule,
  initials,
  keyId,
  type MessageRow,
  type PersonInfo,
  type Reaction,
  type ReactionGroup,
  reactionsByMessage,
  remarkHeadline,
  removeRule,
  type ThreadRow,
  withReaction,
} from "./model";
import { type ChatTarget, useThreads, type Viewer } from "./PopoverProvider";
import {
  PromoteButtons,
  type PromoteKind,
  PromotePanel,
  promoteKinds,
} from "./PromotePanel";
import { listenToThread } from "./realtime";

/** The icon of a record type, for the chat header, the dock and the Remarks list. */
export function RecordIcon({
  recordType,
  className,
}: {
  recordType: string;
  className?: string;
}) {
  switch (recordType) {
    case "brand":
      return <Briefcase aria-hidden="true" className={className} />;
    case "task":
      return <SquareCheckBig aria-hidden="true" className={className} />;
    case "kpi":
      return <ChartColumn aria-hidden="true" className={className} />;
    case "page":
      return <FileText aria-hidden="true" className={className} />;
    default:
      return <MessageSquare aria-hidden="true" className={className} />;
  }
}

interface Pending {
  tempId: string;
  threadId: string;
  body: string;
  mentions: string[];
  attachments: Attachment[];
  createdAt: string;
  failed: boolean;
}

/** What is open under one of their own messages; `why` when it may not be changed. */
interface Changing {
  kind: "edit" | "remove";
  why?: string;
}

const NO_REACTIONS: readonly ReactionGroup[] = [];
const MAX_LIVE_THREADS = 10;
/** This many pixels from the end still counts as reading the newest message. */
const NEAR_END = 80;

/** The remarks with the newest activity: live, and ready to be answered at once. */
const newestThreads = (threads: readonly ThreadRow[]): string[] =>
  threads
    .slice()
    .sort((a, b) =>
      (b.last_message_at ?? b.created_at).localeCompare(
        a.last_message_at ?? a.created_at,
      ),
    )
    .slice(0, MAX_LIVE_THREADS)
    .map((t) => t.id);

/**
 * One conversation (docs/03 §2, docs/09 §1 Chat): every message on the record
 * from every remark and person, in time order with day separators, own
 * messages on the right (N18). Used by the centred window, the dock and (later)
 * the Inbox pane. It reads through RLS, listens on the remarks' private
 * channels, marks itself read when opened, and sends optimistically.
 */
export function Conversation({
  chat,
  variant,
  focusThreadId = null,
  messageId = null,
  onBack,
  backLabel = "Back to remarks",
  onClose,
  onGoTo,
  headActions,
  TitleAs = "h2",
  onNewMessage,
  passive = false,
  composerRef,
}: {
  chat: ChatTarget;
  variant: "window" | "dock" | "pane";
  focusThreadId?: string | null;
  messageId?: string | null;
  onBack?: () => void;
  /** What the back arrow says. */
  backLabel?: string;
  onClose?: () => void;
  /**
   * Called after every Go to (the header button, a system item's link, a
   * promoted record): the bell closes itself so the page it opens is not
   * hidden behind it (P1-T11 N-3).
   */
  onGoTo?: () => void;
  /** More buttons in the head, after Go to (the Inbox: Details). */
  headActions?: ReactNode;
  TitleAs?: ElementType;
  /** The dock counts messages that arrive from others while it is folded. */
  onNewMessage?: (fromOthers: number) => void;
  /** A folded dock chat: live, but not marked read until it is opened. */
  passive?: boolean;
  /** Handed to the composer's textarea: the window's initial focus. */
  composerRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const { viewer, pin, goTo: openRecord, bump } = useThreads();
  const goTo = (...args: Parameters<typeof openRecord>) => {
    openRecord(...args);
    onGoTo?.();
  };
  const { refresh: refreshBadges } = useBadges();
  /** The reader was at the end when the chat was last drawn or scrolled. */
  const atEnd = useRef(true);
  const onNew = useRef(onNewMessage);
  const reloadRef = useRef<(() => Promise<void>) | null>(null);
  const passiveRef = useRef(passive);
  useEffect(() => {
    const wasPassive = passiveRef.current;
    passiveRef.current = passive;
    // Opening a folded dock chat reads it again, which marks it read.
    if (wasPassive && !passive) {
      void reloadRef.current?.();
      // Folded it has no height, so it could not follow what came in.
      if (atEnd.current) setJump({ id: null });
    }
  }, [passive]);
  useEffect(() => {
    onNew.current = onNewMessage;
  }, [onNewMessage]);
  const [data, setData] = useState<ConversationData | null>(null);
  const [failed, setFailed] = useState(false);
  const [rights, setRights] = useState<Map<string, DbRights>>(new Map());
  const [pending, setPending] = useState<Pending[]>([]);
  const [replyTo, setReplyTo] = useState<string | null>(focusThreadId);
  const [mode, setMode] = useState<"reply" | "new">("reply");
  const [typing, setTypingIds] = useState<string[]>([]);
  const [busy, setBusy] = useState<StatusAction | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // P1-T16: the message being turned into a task or a decision (one at a time).
  const [promoting, setPromoting] = useState<{
    messageId: string;
    kind: PromoteKind;
  } | null>(null);
  // The message of their own that is being corrected or removed (one at a time).
  const [changing, setChanging] = useState<
    (Changing & { messageId: string }) | null
  >(null);
  const scroller = useRef<HTMLDivElement>(null);
  const seen = useRef<Set<string> | null>(null);
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const { key } = chat;

  // What is on the screen, for reading it again and for "Show older messages".
  const shown = useRef<ConversationData | null>(null);
  const link = useRef({ threadId: focusThreadId, messageId });
  /**
   * A move that was asked for: to a message, or (null) to the end. Each is a
   * new object and is followed once. Nothing else moves the reader, but for
   * who reads at the end: they stay at the end.
   */
  const [jump, setJump] = useState<{ id: string | null } | null>(null);
  const jumped = useRef(jump);
  /** Something came in below, out of sight. */
  const [below, setBelow] = useState(false);
  const lastMessage = useRef<string | null>(null);
  /** Read at opening, before the chat is marked read (docs/03 §2 Unread). */
  const [unread, setUnread] = useState<UnreadAbove | null>(null);
  /** A message that lies too far back: the link's, or the first unread one. */
  const [tooFar, setTooFar] = useState<"link" | "unread" | null>(null);
  const [older, setOlder] = useState<"idle" | "loading" | "shown" | "failed">(
    "idle",
  );
  /** One read at a time: an answer that was asked for earlier never replaces a later one. */
  const reads = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(read: () => Promise<T>): Promise<T> => {
    const next = reads.current.then(read, read);
    reads.current = next.catch(() => undefined);
    return next;
  }, []);
  /** Kept while older messages come in above: how far the reader is from the end. */
  const keepPlace = useRef<number | null>(null);
  const answering = useRef<string | null>(null);
  const chatId = keyId(key);
  const shownChat = useRef(chatId);

  const reload = useCallback(async () => {
    try {
      const next = await inTurn(async () => {
        // Another record in the same window starts from its own end.
        if (shownChat.current !== chatId) {
          shown.current = null;
          seen.current = null;
        }
        shownChat.current = chatId;
        const before = shown.current;
        const read = await loadConversation(
          key,
          before
            ? { shown: before, me: viewer.personId }
            : {
                link: link.current,
                unreadFor: viewer.personId,
                me: viewer.personId,
              },
        );
        shown.current = read;
        if (!before) {
          setJump({ id: read.linked });
          setUnread(read.unread ?? null);
          setTooFar(read.tooFar ? "link" : null);
        }
        setData(read);
        return read;
      });
      setFailed(false);
      const ids = next.threads.map((t) => t.id);
      // Asked one by one, so only for the remarks that are likely answered;
      // the one that is chosen is asked for when it is chosen (below).
      const ready = new Set(newestThreads(next.threads));
      if (answering.current) ready.add(answering.current);
      setRights(await loadRights([...ready]));
      // Opening (or reading new messages in) the chat marks it read.
      if (ids.length > 0 && !passiveRef.current) {
        await markRead(ids);
        refreshBadges();
      }
      const fresh = next.messages.filter(
        (m) =>
          m.author_id !== viewer.personId && !(seen.current?.has(m.id) ?? true),
      ).length;
      if (seen.current && fresh > 0) onNew.current?.(fresh);
      // Added, not replaced: older ones may have come in while this was read.
      seen.current ??= new Set();
      for (const m of next.messages) seen.current.add(m.id);
    } catch {
      // What is on the screen stays, with a message that is being corrected in
      // it; only another record's chat is not left standing here.
      if (!shown.current) setData(null);
      setFailed(true);
    }
  }, [key, chatId, viewer.personId, refreshBadges, inTurn]);

  const showOlder = async () => {
    if (older === "loading") return;
    setOlder("loading");
    try {
      await inTurn(async () => {
        const now = shown.current;
        if (!now?.messages[0] || !now.older) return;
        const more = await loadOlder(
          now.threads.map((t) => t.id),
          now.messages[0],
        );
        // Not new: the dock counts only what arrives.
        for (const m of more.messages) seen.current?.add(m.id);
        const el = scroller.current;
        if (el && more.messages.length > 0)
          keepPlace.current = el.scrollHeight - el.scrollTop;
        shown.current = {
          ...now,
          messages: [...more.messages, ...now.messages],
          people: new Map([...more.people, ...now.people]),
          older: more.older,
        };
        setData(shown.current);
        setUnread((u) =>
          more.messages.some((m) => m.id === u?.first.messageId) ? null : u,
        );
        // The button is gone with the last page: the keyboard stays in the chat.
        if (!more.older) el?.focus({ preventScroll: true });
      });
      setOlder("shown");
    } catch {
      setOlder("failed");
    }
  };

  /** Reads back to a message and shows it: a second link, or the first unread one. */
  const goToMessage = useCallback(
    async (
      to: { threadId: string | null; messageId: string | null },
      why: "link" | "unread",
    ) => {
      setNotice(null);
      setTooFar(null);
      setOlder("loading");
      try {
        await inTurn(async () => {
          const now = shown.current;
          if (!now) return;
          if (now.messages.some((m) => m.id === to.messageId)) {
            setJump({ id: to.messageId });
          } else {
            const read = await loadConversation(key, {
              shown: now,
              link: to,
              me: viewer.personId,
            });
            // Not new: the dock counts only what arrives.
            const first = now.messages[0]?.created_at ?? "";
            for (const m of read.messages)
              if (m.created_at < first) seen.current?.add(m.id);
            shown.current = read;
            setData(read);
            if (read.tooFar) setTooFar(why);
            // The first unread one out of reach: the reader stays where they are.
            if (why === "link" || !read.tooFar) setJump({ id: read.linked });
            if (why === "unread" && read.tooFar) return;
          }
          if (why === "unread") {
            setUnread(null);
            // The button is gone: the keyboard stays in the chat.
            scroller.current?.focus({ preventScroll: true });
          }
        });
        setOlder("shown");
      } catch {
        setOlder("idle");
        setNotice("The message could not be loaded. Try again.");
      }
    },
    [key, inTurn, viewer.personId],
  );
  // Another link to this remark while its chat is open moves the chat there.
  const followed = useRef(messageId);
  useEffect(() => {
    if (followed.current === messageId) return;
    followed.current = messageId;
    if (!messageId) return;
    link.current = { threadId: focusThreadId, messageId };
    void goToMessage(link.current, "link");
  }, [messageId, focusThreadId, goToMessage]);

  // Only once the older messages stand there is the chat read out again.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (older === "shown") setOlder("idle");
  }, [older]);

  useEffect(() => {
    reloadRef.current = reload;
    // Loading from the database is the external system here; state is set when it answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void reload();
  }, [reload]);

  // What came in while the connection was away is not sent again: read it.
  useEffect(() => {
    const back = () => void reloadRef.current?.();
    window.addEventListener("online", back);
    return () => window.removeEventListener("online", back);
  }, []);

  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => void reload(), 150);
  }, [reload]);

  // Live: each remark's private channel (newest first, up to 10).
  const liveIds = useMemo(
    () => newestThreads(data?.threads ?? []).join(","),
    [data],
  );
  useEffect(() => {
    if (!liveIds) return;
    const typingBy = new Map<string, string[]>();
    const stops = liveIds.split(",").map((id) =>
      listenToThread(id, {
        onChange: scheduleReload,
        onTyping: (ids) => {
          typingBy.set(id, ids);
          setTypingIds([...new Set([...typingBy.values()].flat())]);
        },
      }),
    );
    return () => {
      stops.forEach((stop) => stop());
      if (reloadTimer.current) clearTimeout(reloadTimer.current);
    };
  }, [liveIds, scheduleReload]);

  const threads = useMemo(() => data?.threads ?? [], [data]);
  const participants = useMemo(() => data?.participants ?? [], [data]);
  const messages = useMemo(() => data?.messages ?? [], [data]);
  const people = useMemo(() => data?.people ?? new Map(), [data]);

  const target: ThreadRow | null = useMemo(() => {
    const chosen = replyTo ? threads.find((t) => t.id === replyTo) : null;
    return chosen ?? defaultReplyTarget(threads, participants, viewer.personId);
  }, [replyTo, threads, participants, viewer.personId]);

  // An older remark that is picked to be answered: what may be done with it.
  const targetId = target?.id ?? null;
  const asked =
    targetId === null ||
    rights.has(targetId) ||
    newestThreads(threads).includes(targetId);
  useEffect(() => {
    answering.current = targetId;
    if (targetId === null || asked) return;
    let live = true;
    void loadRights([targetId]).then((found) => {
      const row = found.get(targetId);
      if (live && row) setRights((all) => new Map([...all, [targetId, row]]));
    });
    return () => {
      live = false;
    };
  }, [targetId, asked]);

  const reactions = useMemo(
    () => reactionsByMessage(data?.reactions ?? [], people, viewer.personId),
    [data, people, viewer.personId],
  );
  /** null: there is nothing to mute here. */
  const muted: boolean | null = !target
    ? null
    : data?.muted?.has(target.id)
      ? true
      : canMute(target, rights.get(target.id) ?? null)
        ? false
        : null;

  const effectiveMode = data && threads.length === 0 ? "new" : mode;
  const actions: Actions | null = target
    ? actionsFor(target, rights.get(target.id) ?? null)
    : null;

  const timeline = useMemo(
    () =>
      buildTimeline(
        threads,
        messages,
        viewer.personId,
        new Date(),
        new Map(
          participants
            .filter((p) => p.role === "raiser")
            .map((p) => [p.thread_id, p.person_id]),
        ),
        data?.older ? (messages[0]?.created_at ?? null) : null,
      ),
    [threads, messages, participants, viewer.personId, data?.older],
  );

  // Where the chat stands after each change. Only the chat's own scroller
  // moves; the page behind never does (N1).
  const itemCount = timeline.length + pending.length;
  const newest = messages.at(-1)?.id ?? null;
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const came = lastMessage.current !== newest;
    lastMessage.current = newest;
    if (jumped.current !== jump) {
      // The chat opens, a link leads somewhere, or the end was asked for.
      jumped.current = jump;
      keepPlace.current = null;
      const msg = jump?.id
        ? el.querySelector<HTMLElement>(
            `[data-message-id="${CSS.escape(jump.id)}"]`,
          )
        : null;
      el.scrollTop = msg
        ? msg.offsetTop - el.clientHeight / 3
        : el.scrollHeight;
    } else if (keepPlace.current !== null) {
      // Older messages came in above: the reader stays on the same line.
      el.scrollTop = el.scrollHeight - keepPlace.current;
      keepPlace.current = null;
    } else if (atEnd.current && !changing) {
      // Somebody correcting a message is not pulled away from it either.
      el.scrollTop = el.scrollHeight;
    } else if (came) {
      // Never pulled away from what they read: a button brings them down.
      setBelow(true);
    }
    noteEnd(el);
  }, [itemCount, newest, jump, changing]);

  /** Is the reader at the end? Then nothing new is out of sight. */
  function noteEnd(el: HTMLElement) {
    // Folded in the dock: no height, and no place either.
    if (el.clientHeight === 0) return;
    atEnd.current =
      el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END;
    if (atEnd.current) setBelow(false);
  }

  const send = useCallback(
    async (
      input: {
        threadId: string;
        body: string;
        mentions: string[];
        attachments: Attachment[];
      },
      retryId?: string,
    ) => {
      const tempId = retryId ?? `pending-${crypto.randomUUID()}`;
      const item: Pending = {
        tempId,
        ...input,
        createdAt: new Date().toISOString(),
        failed: false,
      };
      // From wherever they were reading, the chat goes on at its end.
      setJump({ id: null });
      setTooFar(null);
      setPending((list) =>
        retryId
          ? list.map((p) => (p.tempId === retryId ? item : p))
          : [...list, item],
      );
      try {
        // The same id on Retry: the first try may have arrived.
        const id = tempId.replace(/^pending-/, "");
        await sendReply({ ...input, id, authorId: viewer.personId });
        await reload();
        setPending((list) => list.filter((p) => p.tempId !== tempId));
        bump();
      } catch (e) {
        setPending((list) =>
          list.map((p) => (p.tempId === tempId ? { ...p, failed: true } : p)),
        );
        if (e instanceof ThreadsError && e.code === "42501")
          setNotice(e.message);
      }
    },
    [viewer.personId, reload, bump],
  );

  const onAction = useCallback(
    async (action: StatusAction, reason?: string): Promise<boolean> => {
      if (!target) return false;
      setBusy(action);
      setNotice(null);
      try {
        if (action === "watch") await watchThread(target.id, viewer.personId);
        else if (action === "mute" || action === "unmute")
          await muteThread(target.id, viewer.personId, action === "mute");
        else await moveThread(target.id, action);
      } catch (e) {
        setNotice(
          e instanceof ThreadsError
            ? e.message
            : "That did not work. Nothing was changed.",
        );
        setBusy(null);
        return false;
      }
      try {
        await reload();
        bump();
      } catch {
        setNotice(
          "Saved. The remark could not be refreshed; close and open it again.",
        );
      } finally {
        setBusy(null);
      }
      // Reopen may carry a reason (P1-T15): posted once the remark is open
      // again, as an ordinary message. If that fails it stays in the chat as
      // "Not sent" with Retry, so the typed reason is not lost (G-15).
      if (action === "reopened" && reason) {
        await send({
          threadId: target.id,
          body: `Reason for reopening: ${reason}`,
          mentions: [],
          attachments: [],
        });
      }
      return true;
    },
    [target, viewer.personId, reload, bump, send],
  );

  /** A message of their own that was just corrected or removed: at once, then the chat is read again. */
  const onChanged = (row: MessageRow) => {
    setChanging(null);
    const now = shown.current;
    if (now) {
      shown.current = {
        ...now,
        messages: now.messages.map((m) => (m.id === row.id ? row : m)),
      };
      setData(shown.current);
    }
    void reload();
    bump();
  };

  /** Shown at once; in turn with the reads, so an older answer does not undo it. */
  const react = (messageId: string, reaction: Reaction | null) => {
    setNotice(null);
    const show = (rows: ConversationData["reactions"]) => {
      if (!shown.current) return;
      shown.current = { ...shown.current, reactions: rows };
      setData(shown.current);
    };
    const mine = (id: string, to: Reaction | null) =>
      show(
        withReaction(shown.current?.reactions ?? [], id, viewer.personId, to),
      );
    const before =
      reactions.get(messageId)?.find((group) => group.mine)?.id ?? null;
    mine(messageId, reaction);
    void inTurn(async () => {
      try {
        await setReaction(messageId, viewer.personId, reaction);
        mine(messageId, reaction);
      } catch (e) {
        mine(messageId, before);
        setNotice(
          e instanceof ThreadsError
            ? e.message
            : "Your reaction was not saved.",
        );
        void reload();
      }
    });
  };

  const nameOf = (id: string | null) =>
    id ? (people.get(id)?.name ?? null) : null;
  // Typing is shown only for people this chat read from the database, by the name it read.
  const typingNames = typing
    .map((id) => people.get(id)?.name)
    .filter((n): n is string => !!n);

  const pinChat = () => {
    if (pin(chat)) onClose?.();
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-conversation={chat.meta.label}
      onKeyDown={(event) => {
        // P pins (docs/03 §2): the one shortcut of the window itself.
        if (
          variant !== "window" ||
          event.key.toLowerCase() !== "p" ||
          !isPlainKey(event.nativeEvent)
        )
          return;
        event.preventDefault();
        pinChat();
      }}
    >
      {variant !== "dock" ? (
        <header className="flex items-center gap-2 border-b px-3 py-2">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              <span className="sr-only">{backLabel}</span>
            </button>
          ) : null}
          <span className="bg-selected text-link flex size-8 shrink-0 items-center justify-center rounded-lg">
            <RecordIcon recordType={key.recordType} className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <TitleAs className="truncate text-sm leading-tight font-semibold">
              {chat.meta.label}
            </TitleAs>
            <p className="text-muted-foreground truncate text-xs leading-tight">
              {chat.meta.place}
            </p>
          </div>
          <button
            type="button"
            onClick={() => goTo(chat, target)}
            className="h-8 shrink-0 rounded-lg border px-2.5 text-xs font-medium hover:bg-[var(--s3)]"
          >
            {chat.meta.goToLabel}
          </button>
          {headActions}
          {variant === "window" ? (
            <button
              type="button"
              onClick={pinChat}
              aria-keyshortcuts="P"
              className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
            >
              <Pin aria-hidden="true" className="size-4" />
              <span className="sr-only">Pin to the dock</span>
            </button>
          ) : null}
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
            >
              <X aria-hidden="true" className="size-4" />
              <span className="sr-only">Close</span>
            </button>
          ) : null}
        </header>
      ) : null}

      {unread ? (
        <div role="status" className="bg-card border-b px-3 py-1.5">
          <button
            type="button"
            onClick={() => {
              if (older !== "loading") void goToMessage(unread.first, "unread");
            }}
            aria-disabled={older === "loading"}
            className="bg-selected text-link flex min-h-8 w-full items-center justify-center gap-1.5 rounded-lg px-3 py-1 text-xs font-medium"
          >
            <ArrowUp aria-hidden="true" className="size-3.5 shrink-0" />
            {unread.more
              ? `Over ${(Math.floor(unread.count / 100) * 100).toLocaleString("en-IN")}`
              : unread.count.toLocaleString("en-IN")}{" "}
            unread {unread.count === 1 ? "message" : "messages"} further up
          </button>
        </div>
      ) : null}
      {tooFar ? (
        <p
          role="status"
          className="text-muted-foreground bg-card border-b px-4 py-1.5 text-xs"
        >
          {tooFar === "link"
            ? "This message is too far back to open here. The chat is at its newest messages."
            : "The first unread message is too far back to open here. Show older messages at the top of the chat reads back step by step."}
        </p>
      ) : null}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scroller}
          onScroll={(e) => noteEnd(e.currentTarget)}
          className="bg-surface-2 relative min-h-0 flex-1 overflow-y-auto px-3 py-3"
          role="log"
          aria-label={`Messages on ${chat.meta.label}`}
          // Takes the focus when "Show older messages" goes away.
          tabIndex={-1}
          // Older messages are asked for, not news: they are not read out.
          aria-live={
            older === "loading" || older === "shown" ? "off" : "polite"
          }
          aria-busy={data === null && !failed}
        >
          {failed && data === null ? (
            <ErrorState
              title="The conversation could not be loaded"
              description="Nothing was changed. Try again in a moment."
            />
          ) : data === null ? (
            <div className="space-y-3" aria-hidden="true">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className={cn(
                    "h-12 animate-pulse rounded-2xl bg-[var(--s3)]",
                    i === 1 ? "ml-auto w-2/3" : "w-3/4",
                  )}
                />
              ))}
            </div>
          ) : threads.length === 0 ? (
            <div className="text-muted-foreground flex h-full flex-col items-center justify-center gap-2 text-center text-sm">
              <MessageSquare aria-hidden="true" className="size-6" />
              <p className="text-foreground font-medium">No remarks here yet</p>
              <p>
                Start one below. Everyone who can open {chat.meta.label} can
                read and reply.
              </p>
            </div>
          ) : (
            <>
              {data.older ? (
                <div className="mb-2 flex flex-col items-center gap-1">
                  <button
                    type="button"
                    onClick={() => void showOlder()}
                    // Not disabled: a button that goes off loses the focus.
                    aria-disabled={older === "loading"}
                    className="bg-card h-8 rounded-full border px-3 text-xs font-medium hover:bg-[var(--s3)]"
                  >
                    {older === "loading"
                      ? "Loading older messages"
                      : "Show older messages"}
                  </button>
                  {older === "failed" ? (
                    <p role="alert" className="text-status-critical text-xs">
                      The older messages could not be loaded. Try again.
                    </p>
                  ) : null}
                </div>
              ) : null}
              <ol className="flex flex-col gap-1.5">
                {timeline.map((item) => {
                  if (item.kind === "day") {
                    return (
                      <li key={item.id} className="my-2 flex justify-center">
                        <span className="bg-card text-muted-foreground rounded-full border px-2.5 py-0.5 text-[11.5px]">
                          {item.label}
                        </span>
                      </li>
                    );
                  }
                  if (item.kind === "system") {
                    return (
                      <li
                        key={item.id}
                        className="text-muted-foreground my-1 text-center text-xs"
                      >
                        {item.text}{" "}
                        <span className="text-tertiary">{item.time}</span>
                        {item.link ? (
                          <>
                            {" "}
                            <button
                              type="button"
                              onClick={() =>
                                goTo({
                                  ...chat,
                                  meta: {
                                    ...chat.meta,
                                    goToHref: item.link!.url,
                                  },
                                })
                              }
                              className="text-link font-medium underline-offset-4 hover:underline"
                            >
                              Open {item.link.name}
                            </button>
                          </>
                        ) : null}
                      </li>
                    );
                  }
                  const author = people.get(item.message.author_id);
                  return (
                    <Bubble
                      key={item.id}
                      item={item}
                      authorName={author?.name ?? "Someone"}
                      authorRole={author?.roleLabel ?? ""}
                      ownerName={nameOf(item.thread.assignee_id)}
                      targeted={
                        target?.id === item.thread.id && threads.length > 1
                      }
                      onReply={() => {
                        setReplyTo(item.thread.id);
                        setMode("reply");
                      }}
                      promoteKinds={
                        item.message.removed_at
                          ? []
                          : promoteKinds(viewer.role, item.thread.type)
                      }
                      promoting={
                        promoting?.messageId === item.message.id
                          ? promoting.kind
                          : null
                      }
                      onPromote={(kind) =>
                        setPromoting(
                          kind ? { messageId: item.message.id, kind } : null,
                        )
                      }
                      onPromoted={() => void reload()}
                      onOpenRecord={(href) => {
                        setPromoting(null);
                        goTo({
                          ...chat,
                          meta: { ...chat.meta, goToHref: href },
                        });
                      }}
                      chat={chat}
                      viewer={viewer}
                      people={people}
                      edit={editRule(item, messages)}
                      remove={removeRule(item)}
                      changing={
                        changing?.messageId === item.message.id
                          ? changing
                          : null
                      }
                      onChanging={(next) =>
                        setChanging(
                          next && { ...next, messageId: item.message.id },
                        )
                      }
                      onChanged={onChanged}
                      onStale={() => void reload()}
                      reactions={reactions.get(item.message.id) ?? NO_REACTIONS}
                      onReact={(reaction) => react(item.message.id, reaction)}
                    />
                  );
                })}
                {pending.map((p) => (
                  <li
                    key={p.tempId}
                    className="flex justify-end"
                    data-pending={p.failed ? "failed" : "sending"}
                  >
                    <div className="max-w-[80%] text-right">
                      <div className="bg-primary text-primary-foreground rounded-[14px] rounded-tr-[4px] px-[11px] py-[7px] text-left text-sm leading-[1.45] whitespace-pre-wrap opacity-60">
                        {p.body}
                      </div>
                      {p.failed ? (
                        <p className="text-status-critical mt-0.5 flex items-center justify-end gap-2 text-[11px]">
                          Not sent.
                          <button
                            type="button"
                            className="inline-flex items-center gap-1 font-medium underline underline-offset-2"
                            onClick={() =>
                              void send(
                                {
                                  threadId: p.threadId,
                                  body: p.body,
                                  mentions: p.mentions,
                                  attachments: p.attachments,
                                },
                                p.tempId,
                              )
                            }
                          >
                            <RotateCw aria-hidden="true" className="size-3" />
                            Retry
                          </button>
                        </p>
                      ) : (
                        <p className="text-tertiary mt-0.5 text-[11px]">
                          Sending…
                        </p>
                      )}
                    </div>
                  </li>
                ))}
              </ol>
            </>
          )}
        </div>
        {below ? (
          <button
            type="button"
            onClick={() => {
              setJump({ id: null });
              // The button goes away: the keyboard stays in the chat.
              scroller.current?.focus({ preventScroll: true });
            }}
            className="bg-card text-link absolute bottom-2 left-1/2 inline-flex h-8 -translate-x-1/2 items-center gap-1.5 rounded-full border px-3 text-xs font-medium shadow-md hover:bg-[var(--s3)]"
          >
            <ArrowDown aria-hidden="true" className="size-3.5" />
            New messages
          </button>
        ) : null}
      </div>

      {typingNames.length > 0 ? (
        <p
          className="text-muted-foreground bg-surface-2 px-4 pb-1 text-xs"
          aria-live="polite"
        >
          {typingNames.join(" and ")} {typingNames.length === 1 ? "is" : "are"}{" "}
          typing…
        </p>
      ) : null}
      {failed && data !== null ? (
        <p
          role="status"
          className="bg-card flex flex-wrap items-center gap-x-2 border-t px-4 py-1.5 text-xs"
        >
          The newest messages could not be loaded.
          <button
            type="button"
            onClick={() => void reload()}
            className="text-link min-h-6 font-medium underline underline-offset-4"
          >
            Try again
          </button>
        </p>
      ) : null}
      {notice ? (
        <p
          role="alert"
          className="text-status-critical bg-card border-t px-4 py-1.5 text-xs font-medium"
        >
          {notice}
        </p>
      ) : null}

      {data ? (
        <Composer
          chat={chat}
          viewer={viewer}
          mode={effectiveMode}
          onMode={setMode}
          replyThread={
            effectiveMode === "reply"
              ? target
              : threads.length > 0
                ? target
                : null
          }
          participants={participants}
          people={people}
          actions={actions}
          muted={muted}
          canStartTyped={canRaiseTyped(viewer.role)}
          onSend={(input) => void send(input)}
          onStarted={(threadId) => {
            setReplyTo(threadId);
            setMode("reply");
            void reload();
            bump();
          }}
          onAction={onAction}
          busyAction={busy}
          autoFocus={variant !== "dock"}
          inputRef={composerRef}
        />
      ) : null}
    </div>
  );
}

function Bubble({
  item,
  authorName,
  authorRole,
  ownerName,
  targeted,
  onReply,
  promoteKinds: kinds = [],
  promoting = null,
  onPromote,
  onPromoted,
  onOpenRecord,
  chat,
  viewer,
  people,
  edit,
  remove,
  changing,
  onChanging,
  onChanged,
  onStale,
  reactions,
  onReact,
}: {
  item: Extract<ReturnType<typeof buildTimeline>[number], { kind: "message" }>;
  authorName: string;
  authorRole: string;
  ownerName: string | null;
  targeted: boolean;
  onReply: () => void;
  /** P1-T16: what this message can become (docs/03 §3). */
  promoteKinds?: PromoteKind[];
  promoting?: PromoteKind | null;
  onPromote?: (kind: PromoteKind | null) => void;
  /** After a record was made: reload, so the system line shows at once. */
  onPromoted?: () => void;
  onOpenRecord?: (href: string) => void;
  chat: ChatTarget;
  viewer: Viewer;
  people: ReadonlyMap<string, PersonInfo>;
  /** May they correct or remove it, or why not (docs/03 §1). */
  edit: ReturnType<typeof editRule>;
  remove: ReturnType<typeof removeRule>;
  changing: Changing | null;
  onChanging: (next: Changing | null) => void;
  onChanged: (row: MessageRow) => void;
  onStale: () => void;
  reactions: readonly ReactionGroup[];
  onReact: (reaction: Reaction | null) => void;
}) {
  const { message, thread, own, startsRun, opening, quote } = item;
  const files = attachmentsOf(message.attachments);
  const [firstWording, setFirstWording] = useState(false);
  const replyRef = useRef<HTMLButtonElement>(null);
  const editRef = useRef<HTMLButtonElement>(null);
  const removeRef = useRef<HTMLButtonElement>(null);
  /** Closes what was open under the message and puts the focus back. */
  const closeChange = () => {
    const from = changing?.kind === "edit" ? editRef : removeRef;
    onChanging(null);
    requestAnimationFrame(() =>
      (from.current ?? replyRef.current)?.focus({ preventScroll: true }),
    );
  };
  const changed = (row: MessageRow) => {
    onChanged(row);
    requestAnimationFrame(() =>
      (editRef.current ?? replyRef.current)?.focus({ preventScroll: true }),
    );
  };
  // Decided when it is opened: the form stays when the remark is answered or
  // closed meanwhile. The database says so on Save, and the text is still here.
  const editing =
    changing?.kind === "edit" && !changing.why && !message.removed_at;
  const why = changing?.why ?? null;
  const edited = !message.removed_at && !!message.original_body;
  const headline = opening ? remarkHeadline(thread, ownerName) : null;
  return (
    <li
      className={cn(
        "flex gap-2",
        own ? "justify-end" : "justify-start",
        startsRun && "mt-1.5",
      )}
      data-message-id={message.id}
      data-own={own ? "true" : "false"}
      data-thread-id={thread.id}
    >
      {!own ? (
        startsRun ? (
          <span
            aria-hidden="true"
            className="bg-selected text-link mt-5 flex size-7 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold"
          >
            {initials(authorName)}
          </span>
        ) : (
          <span aria-hidden="true" className="w-7 shrink-0" />
        )
      ) : null}
      <div
        className={cn(
          "flex min-w-0 flex-col",
          editing ? "w-full max-w-[92%]" : "max-w-[80%]",
          own ? "items-end" : "items-start",
        )}
      >
        {!own && startsRun ? (
          <p className="mb-0.5 text-xs">
            <span className="font-medium" data-testid="author">
              {authorName}
            </span>
            {authorRole ? (
              <span className="text-muted-foreground"> · {authorRole}</span>
            ) : null}
          </p>
        ) : null}
        <div
          className={cn(
            "rounded-[14px] px-[11px] py-[7px] text-sm leading-[1.45]",
            own ? "bg-primary text-primary-foreground" : "bg-card border",
            startsRun && (own ? "rounded-tr-[4px]" : "rounded-tl-[4px]"),
            targeted && !own && "ring-primary/40 ring-2",
          )}
        >
          {opening ? (
            <div className="mb-1 flex flex-wrap items-center gap-1.5">
              <StatusChip enumName="thread_status" value={thread.status} />
              <span
                className={cn(
                  "inline-flex h-5 items-center rounded-full border px-2 text-xs font-medium",
                  own
                    ? "border-primary-foreground/60 text-primary-foreground"
                    : "text-muted-foreground",
                )}
              >
                {enumLabel("thread_type", thread.type)}
              </span>
              {headline ? (
                <span
                  className={cn(
                    "text-xs",
                    own ? "text-primary-foreground" : "text-muted-foreground",
                  )}
                >
                  {headline}
                </span>
              ) : null}
            </div>
          ) : null}
          {quote ? (
            <p
              className={cn(
                "mb-1 truncate border-l-[3px] pl-2 text-xs",
                own
                  ? "border-primary-foreground/70 text-primary-foreground"
                  : "border-primary text-muted-foreground",
              )}
            >
              {quote}
            </p>
          ) : null}
          {message.removed_at ? (
            <p className="italic opacity-80">Message removed</p>
          ) : (
            <p className="break-words whitespace-pre-wrap">{message.body}</p>
          )}
          {edited && firstWording ? (
            <p
              className={cn(
                "mt-1 border-l-[3px] pl-2 text-xs break-words whitespace-pre-wrap",
                own
                  ? "border-primary-foreground/70 text-primary-foreground"
                  : "border-primary text-muted-foreground",
              )}
            >
              It said first: {message.original_body}
            </p>
          ) : null}
          {files.length > 0 ? (
            <ul className="mt-1.5 flex flex-col gap-1">
              {files.map((f) => (
                <li key={f.path ?? f.url}>
                  <FileLink file={f} own={own} />
                </li>
              ))}
            </ul>
          ) : null}
          <p
            className={cn(
              "mt-0.5 text-[11px]",
              own ? "text-primary-foreground" : "text-tertiary",
            )}
          >
            {formatTime(message.created_at)}
            {edited ? (
              <>
                {" · "}
                <button
                  type="button"
                  aria-expanded={firstWording}
                  onClick={() => setFirstWording((shown) => !shown)}
                  className="min-h-6 underline underline-offset-2"
                >
                  Edited{" "}
                  <span className="sr-only">
                    ({firstWording ? "hide" : "show"} what it said first)
                  </span>
                </button>
              </>
            ) : null}
          </p>
        </div>
        {!message.removed_at ? (
          <Reactions groups={reactions} onReact={own ? undefined : onReact} />
        ) : null}
        {/* One row, so each small control keeps 24 px of space around it (WCAG 2.5.8). */}
        <span className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
          <button
            ref={replyRef}
            type="button"
            onClick={onReply}
            className="text-tertiary hover:text-foreground mt-0.5 rounded px-1 text-[11px] font-medium"
          >
            Reply
            <span className="sr-only">
              {" "}
              to {own ? "your" : `${authorName}'s`} message
            </span>
          </button>
          {kinds.length > 0 && onPromote ? (
            <PromoteButtons
              kinds={kinds}
              authorLabel={own ? "your" : `${authorName}'s`}
              onPick={(kind) => onPromote(kind)}
            />
          ) : null}
          {own ? (
            <OwnTools
              canEdit={edit !== "no" && !editing}
              canRemove={remove !== "no" && !editing}
              editRef={editRef}
              removeRef={removeRef}
              onPick={(kind) => {
                const rule = kind === "edit" ? edit : remove;
                onChanging({
                  kind,
                  ...(typeof rule === "object" ? { why: rule.why } : {}),
                });
              }}
            />
          ) : !message.removed_at ? (
            <ReactPicker
              authorLabel={`${authorName}'s`}
              mine={reactions.find((g) => g.mine)?.id ?? null}
              onReact={onReact}
            />
          ) : null}
        </span>
        {editing ? (
          <EditForm
            chat={chat}
            viewer={viewer}
            message={message}
            people={people}
            onSaved={changed}
            onStale={onStale}
            onClose={closeChange}
          />
        ) : why ? (
          <ReasonPanel why={why} onClose={closeChange} />
        ) : changing?.kind === "remove" && !message.removed_at ? (
          <RemovePanel
            message={message}
            files={files.length > 0}
            onRemoved={changed}
            onClose={closeChange}
          />
        ) : null}
        {promoting && onPromote ? (
          <PromotePanel
            messageId={message.id}
            body={message.body}
            kind={promoting}
            onCancel={() => onPromote(null)}
            onDone={onPromoted}
            onOpen={(href) => onOpenRecord?.(href)}
          />
        ) : null}
      </div>
    </li>
  );
}

/**
 * A file on a message. The download link is made only when it is clicked,
 * on the server, for 60 seconds and as a download; it is opened at once and
 * never kept (BUILD_PLAN P1-T10, P1-T09 security I-5).
 */
function FileLink({ file, own }: { file: Attachment; own: boolean }) {
  const [state, setState] = useState<"idle" | "busy" | "denied">("idle");
  const cls = cn(
    "inline-flex max-w-full items-center gap-1.5 rounded-md border px-2 py-1 text-xs font-medium",
    own
      ? "border-primary-foreground/50 text-primary-foreground"
      : "bg-surface-2",
  );
  if (file.url) {
    return (
      <a
        href={file.url}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className={cls}
      >
        <FileText aria-hidden="true" className="size-3.5 shrink-0" />
        <span className="truncate">{file.name}</span>
      </a>
    );
  }
  return (
    <button
      type="button"
      className={cls}
      disabled={state === "busy"}
      onClick={async () => {
        setState("busy");
        const result = await answerOr(signAttachment(file.path), () => ({
          status: "error" as const,
        }));
        if (result.status !== "ok") {
          setState("denied");
          return;
        }
        const a = document.createElement("a");
        a.href = result.url;
        a.rel = "noopener noreferrer";
        a.click();
        setState("idle");
      }}
    >
      <Download aria-hidden="true" className="size-3.5 shrink-0" />
      <span className="truncate">
        {state === "denied" ? `${file.name} (not available)` : file.name}
      </span>
    </button>
  );
}

export type { MessageRow };
