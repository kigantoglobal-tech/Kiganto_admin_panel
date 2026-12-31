"use client";

import { Dialog } from "@base-ui/react/dialog";
import { ArrowLeft, Info, LockKeyhole, X } from "lucide-react";
import {
  type ElementType,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ErrorState } from "@/components/data/ErrorState";
import {
  MessageBubble,
  NewMessagesButton,
  PendingMessage,
  Quote,
} from "@/components/threads/MessageParts";
import {
  EditForm,
  type MessageIO,
  OwnTools,
  RemovePanel,
} from "@/components/threads/MessageTools";
import { attachmentsOf, type PersonInfo } from "@/components/threads/model";
import { useThreads } from "@/components/threads/PopoverProvider";
import { cn } from "@/lib/utils";
import { ChatComposer, type NewMessage } from "./ChatComposer";
import { ChatDetails } from "./ChatDetails";
import { ChatIcon, PersonMark } from "./ChatIcon";
import {
  answersFor,
  ChatsError,
  editChatMessage,
  loadChanges,
  loadChat,
  loadChatPeople,
  loadMessages,
  loadQuoted,
  markChatRead,
  peopleOf,
  removeChatMessage,
  sendMessage,
} from "./data";
import {
  chatAbout,
  type ChatItem,
  type ChatMessage,
  type ChatPerson,
  type ChatSummary,
  chatTimeline,
  lastChange,
  mergeMessages,
  quoteOf,
} from "./model";
import { changeUnsent, type Unsent, useUnsent } from "./unsent";
import { useChatNews } from "./useChatNews";

interface Shown {
  chat: ChatSummary;
  people: ChatPerson[];
  messages: ChatMessage[];
  older: boolean;
  /** Everybody who wrote, also who left meanwhile. */
  names: ReadonlyMap<string, PersonInfo>;
  /** Messages that are answered here and lie further back. */
  quoted: ReadonlyMap<string, ChatMessage>;
}

/** This many pixels from the end still counts as reading the newest message. */
const NEAR_END = 80;
/** And this many from the top asks for the messages before. */
const NEAR_TOP = 120;

/**
 * A chat between people (docs/03 §4): the same bubbles, day lines and field as
 * a remark, without its type, owner, reply-by and status. Used as the pane of
 * the Inbox and as a window over a page. It reads through RLS, again on each
 * hint, and marks itself read while somebody looks at it.
 */
export function ChatView({
  chatId,
  messageId = null,
  onBack,
  onClose,
  onOpen,
  onLeft,
  detailsOpen,
  onDetails,
  TitleAs = "h2",
  composerRef,
}: {
  chatId: string;
  /** A link's message: the chat opens there. */
  messageId?: string | null;
  onBack?: () => void;
  onClose?: () => void;
  /** Another chat to show here (a group made from a chat of two). */
  onOpen?: (chatId: string) => void;
  /** The person left this group. */
  onLeft?: () => void;
  /** The details stand beside the chat; without it they open in a window. */
  detailsOpen?: boolean;
  onDetails?: () => void;
  TitleAs?: ElementType;
  composerRef?: RefObject<HTMLTextAreaElement | null>;
}) {
  const { viewer } = useThreads();
  const me = viewer.personId;
  const news = useChatNews(me);
  const [other, setOther] = useState<string | null>(null);
  // In a window, a group made from here takes the place of this chat.
  const id = other ?? chatId;
  const show = onOpen ?? setOther;
  const pending = useUnsent(me, id);
  const setPending = useCallback(
    (change: Parameters<typeof changeUnsent>[2]) =>
      changeUnsent(me, id, change),
    [me, id],
  );

  const [data, setData] = useState<Shown | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "failed" | "gone">(
    "loading",
  );
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const [changing, setChanging] = useState<{
    id: string;
    kind: "edit" | "remove";
  } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  /** The newest read failed: what is on the screen may be old. */
  const [stale, setStale] = useState(false);
  const [below, setBelow] = useState(false);
  const [reading, setReading] = useState<"idle" | "loading" | "failed">("idle");
  const [details, setDetails] = useState(false);
  /** Asked for: a message, or (null) the end. Each is followed once. */
  const [jump, setJump] = useState<{ id: string | null } | null>(null);
  const jumped = useRef(jump);
  const shown = useRef<Shown | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const input = composerRef ?? field;
  const atEnd = useRef(true);
  const keepPlace = useRef<number | null>(null);
  const newest = useRef<string | null>(null);
  const focused = useRef(false);
  /** One read at a time: an earlier answer never replaces a later one. */
  const reads = useRef<Promise<unknown>>(Promise.resolve());
  const inTurn = useCallback(<T,>(read: () => Promise<T>): Promise<T> => {
    const next = reads.current.then(read, read);
    reads.current = next.catch(() => undefined);
    return next;
  }, []);

  const put = useCallback(async (next: Omit<Shown, "names" | "quoted">) => {
    const before = shown.current;
    const quoted = new Map(before?.quoted);
    const known = new Map(next.messages.map((m) => [m.id, m]));
    const missing = [
      ...new Set(
        next.messages.flatMap((m) =>
          m.reply_to_id && !m.removed_at && !known.has(m.reply_to_id)
            ? [m.reply_to_id]
            : [],
        ),
      ),
    ].filter((q) => !quoted.has(q));
    for (const m of await loadQuoted(next.chat.id, missing))
      quoted.set(m.id, m);
    const names = new Map(before?.names);
    for (const p of next.people)
      names.set(p.id, { id: p.id, name: p.name, roleLabel: p.about });
    const writers = [...next.messages, ...quoted.values()].map(
      (m) => m.author_id,
    );
    for (const [pid, p] of await peopleOf(writers.filter((w) => !names.has(w))))
      names.set(pid, p);
    shown.current = { ...next, names, quoted };
    setData(shown.current);
  }, []);

  const load = useCallback(async () => {
    try {
      await inTurn(async () => {
        const before = shown.current?.chat.id === id ? shown.current : null;
        const since = before && lastChange(before.messages);
        const [chat, people, changed] = await Promise.all([
          loadChat(id),
          loadChatPeople(id),
          since ? loadChanges(id, since) : null,
        ]);
        if (!chat) {
          // Not there, or not in it (any more): nothing of it stays on the screen.
          shown.current = null;
          setData(null);
          setPending(() => []);
          setState("gone");
          return;
        }
        let page;
        if (before && changed) {
          page = {
            messages: mergeMessages(before.messages, changed),
            older: before.older,
          };
        } else {
          const link = before || id !== chatId ? null : messageId;
          page = await loadMessages(id, { upTo: link });
          const there = page.messages.some((m) => m.id === link);
          setJump({ id: there ? link : null });
          if (link && !there)
            setNotice(
              "This message is too far back to open here. The chat is at its newest messages.",
            );
        }
        await put({ chat, people, ...page });
        setState("ready");
        setStale(false);
        // Read while it is looked at; in a tab behind others it stays unread, so the phone still tells.
        if (
          document.visibilityState === "visible" &&
          (!before || chat.unread > 0 || chat.called)
        )
          await markChatRead(id, page.messages.at(-1)?.created_at ?? null);
      });
    } catch {
      setState(shown.current ? "ready" : "failed");
      setStale(shown.current !== null);
    }
  }, [id, chatId, messageId, inTurn, put, setPending]);

  useEffect(() => {
    // Loading from the database is the external system here; state is set when it answers.
    void load();
  }, [load, news]);

  async function showOlder() {
    if (reading === "loading") return;
    setReading("loading");
    try {
      await inTurn(async () => {
        const now = shown.current;
        if (!now?.older || !now.messages[0]) return;
        const more = await loadMessages(now.chat.id, {
          before: now.messages[0],
        });
        const el = scroller.current;
        if (el) keepPlace.current = el.scrollHeight - el.scrollTop;
        await put({
          ...now,
          messages: [...more.messages, ...now.messages],
          older: more.older,
        });
        // The button is gone with the last page: the keyboard stays in the chat.
        if (!more.older && el?.contains(document.activeElement))
          el.focus({ preventScroll: true });
      });
      setReading("idle");
    } catch {
      setReading("failed");
    }
  }

  const messages = useMemo(() => data?.messages ?? [], [data]);
  const timeline = useMemo(() => chatTimeline(messages, me), [messages, me]);
  const last = messages.at(-1)?.id ?? null;
  const count = timeline.length + pending.length;

  // Where the chat stands after each change: at the end for who reads there, else where they were.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const came = newest.current !== last;
    newest.current = last;
    if (jumped.current !== jump) {
      jumped.current = jump;
      keepPlace.current = null;
      const to = jump?.id
        ? el.querySelector<HTMLElement>(
            `[data-message-id="${CSS.escape(jump.id)}"]`,
          )
        : null;
      el.scrollTop = to ? to.offsetTop - el.clientHeight / 3 : el.scrollHeight;
    } else if (keepPlace.current !== null) {
      el.scrollTop = el.scrollHeight - keepPlace.current;
      keepPlace.current = null;
    } else if (atEnd.current && !changing) {
      el.scrollTop = el.scrollHeight;
    } else if (came) {
      setBelow(true);
    }
    noteEnd(el);
  }, [count, last, jump, changing]);

  function noteEnd(el: HTMLElement) {
    if (el.clientHeight === 0) return;
    atEnd.current =
      el.scrollHeight - el.scrollTop - el.clientHeight <= NEAR_END;
    if (atEnd.current) setBelow(false);
  }

  // The cursor is in the field once the chat is there (docs/03 §4), and only once.
  const ready = state === "ready";
  useEffect(() => {
    if (!ready || focused.current) return;
    focused.current = true;
    input.current?.focus({ preventScroll: true });
  }, [ready, input]);

  async function send(message: NewMessage, again?: Unsent) {
    const item: Unsent = again
      ? { ...again, failed: false }
      : {
          ...message,
          id: crypto.randomUUID(),
          replyTo: replyTo?.id ?? null,
          failed: false,
        };
    setNotice(null);
    setReplyTo(null);
    setJump({ id: null });
    setPending((list) =>
      again ? list.map((p) => (p.id === item.id ? item : p)) : [...list, item],
    );
    try {
      // The same id on Retry: the first try may have arrived.
      const row = await sendMessage({ ...item, chatId: id, authorId: me });
      await inTurn(async () => {
        const now = shown.current;
        if (now?.chat.id === row.chat_id)
          await put({ ...now, messages: mergeMessages(now.messages, [row]) });
      });
      setPending((list) => list.filter((p) => p.id !== item.id));
    } catch (e) {
      setPending((list) =>
        list.map((p) => (p.id === item.id ? { ...p, failed: true } : p)),
      );
      setNotice(
        e instanceof ChatsError ? e.message : "Your message was not sent.",
      );
    }
  }

  // The same from one hint to the next, and always about who is in it now: a
  // message that comes in does not move the choice in an open list of names.
  const io = useMemo<MessageIO<ChatMessage>>(
    () => ({
      // In a chat of two there is nobody to name: the other one is told anyway.
      find: async (query) => {
        const now = shown.current;
        if (now?.chat.kind !== "group") return [];
        const word = query.toLowerCase();
        return now.people
          .filter(
            (p) => p.here && p.id !== me && p.name.toLowerCase().includes(word),
          )
          .slice(0, 8)
          .map((p) => ({
            id: p.id,
            name: p.name,
            roleLabel: p.about,
            canSee: true,
          }));
      },
      check: async (asked) =>
        answersFor(
          shown.current?.people ?? [],
          shown.current?.names ?? new Map(),
          asked,
        ),
      refusal: (who) => `${who} is not in this chat`,
      edit: editChatMessage,
      remove: removeChatMessage,
    }),
    [me],
  );

  function changed(row: ChatMessage) {
    setChanging(null);
    void inTurn(async () => {
      const now = shown.current;
      if (now)
        await put({ ...now, messages: mergeMessages(now.messages, [row]) });
    });
  }

  const name = (person: string) =>
    person === me ? "You" : (data?.names.get(person)?.name ?? "Someone");
  const messageOf = (message: string) =>
    messages.find((m) => m.id === message) ?? data?.quoted.get(message);

  const chat = data?.chat ?? null;
  const writable = chat?.kind === "group" || chat?.person?.here !== false;
  const goBack = onBack ?? (other ? () => setOther(null) : undefined);

  return (
    <div
      className="flex h-full min-h-0 flex-col"
      data-chat={id}
      data-chat-state={state}
    >
      <header className="flex items-center gap-2 border-b px-3 py-2">
        {goBack ? (
          <button
            type="button"
            onClick={goBack}
            className="hover:bg-accent flex size-9 shrink-0 items-center justify-center rounded-lg"
          >
            <ArrowLeft aria-hidden="true" className="size-4" />
            <span className="sr-only">Back</span>
          </button>
        ) : null}
        {chat ? <ChatIcon chat={chat} /> : null}
        <div className="min-w-0 flex-1">
          <TitleAs className="truncate text-sm leading-tight font-semibold">
            {chat?.name ?? "Chat"}
          </TitleAs>
          {chat ? (
            <p className="text-muted-foreground truncate text-xs leading-tight">
              {chatAbout(chat)}
              {chat.muted ? " · Muted" : ""}
            </p>
          ) : null}
        </div>
        {chat ? (
          <button
            type="button"
            {...(onDetails
              ? { "aria-pressed": detailsOpen === true }
              : { "aria-haspopup": "dialog" as const })}
            onClick={onDetails ?? (() => setDetails(true))}
            className="hover:bg-accent aria-pressed:bg-selected aria-pressed:text-link flex size-9 shrink-0 items-center justify-center rounded-lg"
          >
            <Info aria-hidden="true" className="size-4" />
            <span className="sr-only">Details</span>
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

      {state === "gone" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <span className="bg-selected text-link flex size-11 items-center justify-center rounded-full">
            <LockKeyhole aria-hidden="true" className="size-5" />
          </span>
          <p className="text-base font-semibold">You cannot open this chat</p>
          <p className="text-muted-foreground max-w-sm text-sm">
            It is not there, or you are not in it. Only the people in a chat can
            read it.
          </p>
        </div>
      ) : (
        <>
          <div className="relative flex min-h-0 flex-1 flex-col">
            <div
              ref={scroller}
              onScroll={(event) => {
                const el = event.currentTarget;
                noteEnd(el);
                if (
                  el.scrollTop < NEAR_TOP &&
                  data?.older &&
                  reading === "idle"
                )
                  void showOlder();
              }}
              className="bg-surface-2 relative min-h-0 flex-1 overflow-y-auto px-3 py-3 outline-none"
              role="log"
              aria-label={`Messages with ${chat?.name ?? "this chat"}`}
              tabIndex={-1}
              aria-live={reading === "loading" ? "off" : "polite"}
              aria-busy={state === "loading"}
            >
              {state === "failed" ? (
                <ErrorState
                  title="This chat could not be loaded"
                  description="Its messages are safe. Try again in a moment."
                  retry={() => void load()}
                />
              ) : !data ? (
                <p role="status" className="text-muted-foreground p-2 text-sm">
                  Opening the chat…
                </p>
              ) : (
                <>
                  {data.older ? (
                    <div className="flex justify-center pb-2">
                      <button
                        type="button"
                        onClick={() => void showOlder()}
                        aria-disabled={reading === "loading"}
                        className="text-link min-h-8 rounded-full px-3 text-xs font-medium hover:bg-[var(--s3)]"
                      >
                        {reading === "loading"
                          ? "Loading older messages…"
                          : reading === "failed"
                            ? "Older messages could not be loaded. Try again"
                            : "Show older messages"}
                      </button>
                    </div>
                  ) : (
                    <p className="text-muted-foreground mx-auto max-w-sm px-3 py-3 text-center text-xs">
                      Only the people in this chat can read it.
                      {data.chat.last ? "" : " Write the first message below."}
                    </p>
                  )}
                  <ol className="flex flex-col gap-1.5">
                    {timeline.map((item) => (
                      <Line
                        key={item.id}
                        item={item}
                        names={data.names}
                        group={data.chat.kind === "group"}
                        me={me}
                        io={io}
                        quote={
                          item.kind === "message" &&
                          item.message.reply_to_id &&
                          !item.message.removed_at
                            ? quoteOf(
                                messageOf(item.message.reply_to_id),
                                name(
                                  messageOf(item.message.reply_to_id)
                                    ?.author_id ?? "",
                                ),
                              )
                            : null
                        }
                        changing={
                          changing?.id === item.id ? changing.kind : null
                        }
                        writable={writable}
                        onReply={(message) => {
                          setReplyTo(message);
                          input.current?.focus({ preventScroll: true });
                        }}
                        onChanging={(kind) =>
                          setChanging(kind && { id: item.id, kind })
                        }
                        onChanged={changed}
                        onStale={() => void load()}
                      />
                    ))}
                    {pending.map((p) => (
                      <PendingMessage
                        key={p.id}
                        body={p.body}
                        failed={p.failed}
                        onRetry={() => void send(p, p)}
                      />
                    ))}
                  </ol>
                </>
              )}
            </div>
            {below ? (
              <NewMessagesButton
                onClick={() => {
                  setJump({ id: null });
                  // The button goes away: the keyboard stays in the chat.
                  scroller.current?.focus({ preventScroll: true });
                }}
              />
            ) : null}
          </div>
          {stale ? (
            <p
              role="status"
              className="bg-card flex flex-wrap items-center gap-x-2 border-t px-4 py-1.5 text-xs"
            >
              The newest messages could not be loaded.
              <button
                type="button"
                onClick={() => void load()}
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
          {data && chat ? (
            writable ? (
              <ChatComposer
                key={id}
                chatId={id}
                meId={me}
                find={io.find}
                replyTo={replyTo && quoteOf(replyTo, name(replyTo.author_id))}
                onForgetReply={() => setReplyTo(null)}
                onSend={(message) => void send(message)}
                inputRef={input}
              />
            ) : (
              <p className="text-muted-foreground bg-card border-t px-4 py-3 text-sm">
                {chat.name} has left the company, so nobody can write to them
                any more.
              </p>
            )
          ) : null}
        </>
      )}

      {!onDetails ? (
        <Dialog.Root
          open={details && chat !== null}
          onOpenChange={(next) => setDetails(next)}
        >
          <Dialog.Portal>
            <Dialog.Backdrop className="fixed inset-0 z-50 bg-black/20" />
            <Dialog.Popup className="bg-card text-card-foreground fixed inset-x-0 bottom-0 z-50 flex max-h-[85vh] flex-col overflow-hidden rounded-t-2xl border shadow-2xl outline-none sm:inset-x-auto sm:top-1/2 sm:bottom-auto sm:left-1/2 sm:w-[380px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl">
              <div className="flex items-center gap-2 border-b px-4 py-2">
                <Dialog.Title className="flex-1 text-sm font-semibold">
                  Details
                </Dialog.Title>
                <Dialog.Close className="hover:bg-accent flex size-9 items-center justify-center rounded-lg">
                  <X aria-hidden="true" className="size-4" />
                  <span className="sr-only">Close</span>
                </Dialog.Close>
              </div>
              <ChatDetails
                chatId={id}
                meId={me}
                onOpen={(next) => {
                  setDetails(false);
                  show(next);
                }}
                onLeft={() => {
                  setDetails(false);
                  (onLeft ?? onClose)?.();
                }}
              />
            </Dialog.Popup>
          </Dialog.Portal>
        </Dialog.Root>
      ) : null}
    </div>
  );
}

function Line({
  item,
  names,
  group,
  me,
  io,
  quote,
  changing,
  writable,
  onReply,
  onChanging,
  onChanged,
  onStale,
}: {
  item: ChatItem;
  names: ReadonlyMap<string, PersonInfo>;
  /** In a chat of two the head says who the other one is. */
  group: boolean;
  me: string;
  io: MessageIO<ChatMessage>;
  quote: string | null;
  changing: "edit" | "remove" | null;
  writable: boolean;
  onReply: (message: ChatMessage) => void;
  onChanging: (kind: "edit" | "remove" | null) => void;
  onChanged: (row: ChatMessage) => void;
  onStale: () => void;
}) {
  const reply = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  if (item.kind === "day")
    return (
      <li className="my-2 flex justify-center">
        <span className="bg-card text-muted-foreground rounded-full border px-2.5 py-0.5 text-[11.5px]">
          {item.label}
        </span>
      </li>
    );
  if (item.kind === "system")
    return (
      <li className="text-muted-foreground my-1 text-center text-xs wrap-anywhere">
        {item.text} <span className="text-tertiary">{item.time}</span>
      </li>
    );
  const { message, own, startsRun } = item;
  const author = names.get(message.author_id);
  const authorName = author?.name ?? "Someone";
  const editing = changing === "edit" && !message.removed_at;
  // The focus goes back to what was pressed, or to Reply when that is gone.
  const focusBack = (button: HTMLButtonElement | null) =>
    requestAnimationFrame(() =>
      (button?.isConnected ? button : reply.current)?.focus({
        preventScroll: true,
      }),
    );
  const close = () => {
    const button = changing === "edit" ? edit : remove;
    onChanging(null);
    requestAnimationFrame(() => focusBack(button.current));
  };
  const saved = (row: ChatMessage) => {
    onChanged(row);
    requestAnimationFrame(() => focusBack(edit.current));
  };
  return (
    <li
      className={cn(
        "flex gap-2",
        own ? "justify-end" : "justify-start",
        startsRun && "mt-1.5",
      )}
      data-message-id={message.id}
      data-own={own ? "true" : "false"}
    >
      {own ? null : startsRun ? (
        <PersonMark
          name={authorName}
          className={cn("size-7", group && "mt-5")}
        />
      ) : (
        <span aria-hidden="true" className="w-7 shrink-0" />
      )}
      <div
        className={cn(
          "flex min-w-0 flex-col",
          editing ? "w-full max-w-[92%]" : "max-w-[80%]",
          own ? "items-end" : "items-start",
        )}
      >
        {!own && startsRun ? (
          <p className={group ? "mb-0.5 text-xs" : "sr-only"}>
            <span className="font-medium" data-testid="author">
              {authorName}
            </span>
          </p>
        ) : null}
        <MessageBubble
          message={message}
          own={own}
          className={cn(
            startsRun && (own ? "rounded-tr-[4px]" : "rounded-tl-[4px]"),
          )}
        >
          {quote ? <Quote own={own}>{quote}</Quote> : null}
        </MessageBubble>
        <span className="flex flex-wrap items-center gap-x-1 gap-y-1.5">
          {writable && !message.removed_at ? (
            <button
              ref={reply}
              type="button"
              onClick={() => onReply(message)}
              className="text-tertiary hover:text-foreground mt-0.5 min-h-6 rounded px-1 text-[11px] font-medium"
            >
              Reply
              <span className="sr-only">
                {" "}
                to {own ? "your" : `${authorName}'s`} message
              </span>
            </button>
          ) : null}
          {own && !message.removed_at ? (
            <OwnTools
              canEdit={!editing}
              canRemove={!editing}
              editRef={edit}
              removeRef={remove}
              onPick={onChanging}
            />
          ) : null}
        </span>
        {editing ? (
          <EditForm
            io={io}
            viewer={{ personId: me }}
            message={message}
            people={names}
            onSaved={saved}
            onStale={onStale}
            onClose={close}
          />
        ) : changing === "remove" && !message.removed_at ? (
          <RemovePanel
            message={message}
            remove={io.remove}
            files={attachmentsOf(message.attachments).length > 0}
            onRemoved={saved}
            onClose={close}
          />
        ) : null}
      </div>
    </li>
  );
}
