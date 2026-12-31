"use client";

import {
  BellOff,
  BellRing,
  Crown,
  LogOut,
  UserMinus,
  UserPlus,
  Users,
} from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ChatIcon, PersonMark } from "./ChatIcon";
import {
  ChatsError,
  handOverChat,
  leaveChat,
  loadChat,
  loadChatPeople,
  muteChat,
  removeFromChat,
  renameChat,
} from "./data";
import {
  chatAbout,
  type ChatPerson,
  type ChatSummary,
  GROUP_NAME_MAX,
} from "./model";
import { PeopleDialog, type PeopleTask } from "./PeopleDialog";
import { useChatNews } from "./useChatNews";

/** What is asked once more before it is done. */
type Asking =
  | { kind: "leave" }
  | { kind: "remove"; person: ChatPerson }
  | { kind: "owner"; person: ChatPerson };

const ICON =
  "hover:bg-accent text-muted-foreground hover:text-foreground flex size-8 shrink-0 items-center justify-center rounded-lg disabled:opacity-50 pointer-coarse:size-10";

/**
 * The details of a chat between people (docs/03 §4): its name, who is in it,
 * mute, and for a group rename, add, remove, another owner and leave. The
 * database decides each of them; the buttons only show what may be done.
 */
export function ChatDetails({
  chatId,
  meId,
  onOpen,
  onLeft,
}: {
  chatId: string;
  meId: string;
  /** Another chat was made from here. */
  onOpen: (chatId: string) => void;
  /** The person left the group. */
  onLeft: () => void;
}) {
  const news = useChatNews(meId);
  const [again, setAgain] = useState(0);
  const [facts, setFacts] = useState<{
    chat: ChatSummary;
    people: ChatPerson[];
  } | null>(null);
  const [failed, setFailed] = useState(false);
  /** `seen`: the name the form was opened on; another one only by the person's choice. */
  const [renaming, setRenaming] = useState<{
    text: string;
    seen: string;
  } | null>(null);
  const [asking, setAsking] = useState<Asking | null>(null);
  const [task, setTask] = useState<PeopleTask | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [said, setSaid] = useState("");
  const opener = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all([loadChat(chatId), loadChatPeople(chatId)])
      .then(([chat, people]) => {
        if (!live) return;
        setFacts(chat && { chat, people });
        setFailed(!chat);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [chatId, news, again]);

  async function run(what: () => Promise<void>, done: string) {
    setBusy(true);
    setError(null);
    setSaid("");
    try {
      await what();
      setSaid(done);
      setAsking(null);
      setRenaming(null);
      setAgain((n) => n + 1);
      // What was pressed may be gone: the keyboard stays in the details.
      heading.current?.focus();
    } catch (e) {
      setError(
        e instanceof ChatsError ? e.message : "That did not work. Try again.",
      );
      // It may have been refused for what changed meanwhile.
      setAgain((n) => n + 1);
    } finally {
      setBusy(false);
    }
  }

  if (!facts)
    return (
      <p
        role="status"
        className="text-muted-foreground flex-1 p-4 text-sm"
        data-chat-details=""
      >
        {failed ? "The details could not be loaded." : "Loading…"}
      </p>
    );
  const { chat, people } = facts;
  const group = chat.kind === "group";
  const owner = people.find((p) => p.isOwner);
  const ask = (next: Asking) => {
    setError(null);
    setAsking(next);
  };
  const open = (next: PeopleTask) => {
    opener.current = document.activeElement as HTMLElement | null;
    setTask(next);
  };

  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-y-auto"
      data-chat-details=""
    >
      <div className="space-y-3 border-b p-4">
        <ChatIcon chat={chat} className="size-10 text-sm" />
        {renaming === null ? (
          <div>
            <h2
              ref={heading}
              tabIndex={-1}
              className="text-[15px] font-semibold wrap-anywhere outline-none"
            >
              {chat.name}
            </h2>
            <p className="text-muted-foreground text-xs">{chatAbout(chat)}</p>
          </div>
        ) : (
          <form
            className="space-y-2"
            onSubmit={(event) => {
              event.preventDefault();
              void run(
                () => renameChat(chatId, renaming.text, renaming.seen),
                "The name was changed.",
              );
            }}
          >
            <label className="block space-y-1">
              <span className="text-xs font-medium">Group name</span>
              <input
                autoFocus
                required
                value={renaming.text}
                maxLength={GROUP_NAME_MAX}
                autoComplete="off"
                onChange={(event) => {
                  setRenaming({ ...renaming, text: event.target.value });
                  setError(null);
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  event.stopPropagation();
                  setRenaming(null);
                }}
                className="border-input bg-background focus-visible:ring-ring/50 h-9 w-full rounded-lg border px-3 text-sm outline-none focus-visible:ring-3"
              />
            </label>
            {chat.name !== renaming.seen ? (
              <div className="bg-surface-2 space-y-2 rounded-md border p-2 text-xs">
                <p role="status" className="wrap-anywhere">
                  The group was renamed meanwhile. It is now called{" "}
                  <span className="font-medium">{chat.name}</span>.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => setRenaming(null)}
                  >
                    Take that name
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setError(null);
                      setRenaming({ ...renaming, seen: chat.name });
                    }}
                  >
                    Keep mine
                  </Button>
                </div>
              </div>
            ) : null}
            <div className="flex gap-2">
              <Button
                type="submit"
                size="sm"
                disabled={busy || renaming.text.trim() === ""}
              >
                {busy ? "Saving…" : "Save"}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRenaming(null)}
              >
                Cancel
              </Button>
            </div>
          </form>
        )}
        <div className="flex flex-wrap gap-2">
          {chat.isOwner && renaming === null ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setError(null);
                setRenaming({ text: chat.name, seen: chat.name });
              }}
            >
              Rename
            </Button>
          ) : null}
          <Button
            size="sm"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(
                () => muteChat(chatId, meId, !chat.muted),
                chat.muted ? "Not muted any more." : "Muted.",
              )
            }
          >
            {chat.muted ? (
              <BellRing aria-hidden="true" />
            ) : (
              <BellOff aria-hidden="true" />
            )}
            {chat.muted ? "Unmute" : "Mute"}
          </Button>
          {!group && chat.person?.here ? (
            <Button
              size="sm"
              variant="outline"
              onClick={() => open({ kind: "group", people: [chat.person!.id] })}
            >
              <Users aria-hidden="true" />
              Make a group
            </Button>
          ) : null}
        </div>
        {chat.muted ? (
          <p className="text-muted-foreground text-xs">
            You are told only when somebody mentions you here.
          </p>
        ) : null}
        <p role="status" className="sr-only">
          {said}
        </p>
        {error && !asking ? <Refused>{error}</Refused> : null}
      </div>

      {group ? (
        <section aria-labelledby="chat-people" className="border-b p-4">
          <div className="mb-2 flex items-center gap-2">
            <h3
              id="chat-people"
              className="text-muted-foreground flex-1 text-xs font-semibold"
            >
              People <span className="tabular-nums">{people.length}</span>
            </h3>
            {chat.isOwner ? (
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  open({
                    kind: "add",
                    chatId,
                    name: chat.name,
                    inside: people.map((p) => p.id),
                  })
                }
              >
                <UserPlus aria-hidden="true" />
                Add people
              </Button>
            ) : null}
          </div>
          <ul className="space-y-1">
            {people.map((p) => (
              <li key={p.id}>
                <div className="flex items-center gap-2 text-sm">
                  <PersonMark name={p.name} className="size-7.5" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate">
                      {p.name}
                      {p.id === meId ? " (you)" : ""}
                      {p.isOwner ? (
                        <span className="text-link ml-1.5 text-xs font-medium">
                          Owner
                        </span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground block truncate text-xs">
                      {p.here ? p.about : "Has left the company"}
                    </span>
                  </span>
                  {chat.isOwner && p.id !== meId ? (
                    <>
                      {p.here ? (
                        <button
                          type="button"
                          title="Make owner"
                          className={ICON}
                          disabled={busy}
                          onClick={() => ask({ kind: "owner", person: p })}
                        >
                          <Crown aria-hidden="true" className="size-4" />
                          <span className="sr-only">Make {p.name} owner</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        title="Remove"
                        className={ICON}
                        disabled={busy}
                        onClick={() => ask({ kind: "remove", person: p })}
                      >
                        <UserMinus aria-hidden="true" className="size-4" />
                        <span className="sr-only">Remove {p.name}</span>
                      </button>
                    </>
                  ) : null}
                </div>
                {asking?.kind === "remove" && asking.person.id === p.id ? (
                  <Confirm
                    yes="Remove"
                    busy={busy}
                    error={error}
                    onNo={() => setAsking(null)}
                    onYes={() =>
                      void run(
                        () => removeFromChat(chatId, p.id),
                        `${p.name} was removed.`,
                      )
                    }
                  >
                    Remove {p.name}? They will not be able to read anything in
                    this group any more, also what was written before.
                  </Confirm>
                ) : null}
                {asking?.kind === "owner" && asking.person.id === p.id ? (
                  <Confirm
                    yes="Make owner"
                    busy={busy}
                    error={error}
                    onNo={() => setAsking(null)}
                    onYes={() =>
                      void run(
                        () => handOverChat(chatId, p.id),
                        `${p.name} is the owner now.`,
                      )
                    }
                  >
                    Make {p.name} the owner? You stay in the group, but cannot
                    rename it or add and remove people any more.
                  </Confirm>
                ) : null}
              </li>
            ))}
          </ul>
          {!chat.isOwner && owner ? (
            <p className="text-muted-foreground mt-3 text-xs">
              {owner.name} owns this group and adds and removes people.
            </p>
          ) : null}
        </section>
      ) : null}

      <div className="space-y-3 p-4">
        <p className="text-muted-foreground text-xs">
          Only the people in this chat can read it.
        </p>
        {group ? (
          asking?.kind === "leave" ? (
            <Confirm
              yes="Leave group"
              busy={busy}
              error={error}
              onNo={() => setAsking(null)}
              onYes={() => {
                setBusy(true);
                setError(null);
                leaveChat(chatId).then(onLeft, (e: unknown) => {
                  setBusy(false);
                  setError(
                    e instanceof ChatsError
                      ? e.message
                      : "You are still in the group. Try again.",
                  );
                });
              }}
            >
              Leave {chat.name}? You will not be able to read it any more.
              {chat.isOwner && people.length > 1
                ? " Whoever has been in it longest becomes the owner."
                : ""}
            </Confirm>
          ) : (
            <Button
              size="sm"
              variant="outline"
              onClick={() => ask({ kind: "leave" })}
            >
              <LogOut aria-hidden="true" />
              Leave group
            </Button>
          )
        ) : null}
      </div>
      <PeopleDialog
        task={task}
        meId={meId}
        opener={opener}
        onClose={() => setTask(null)}
        onDone={(id) => {
          const added = task?.kind === "add";
          setTask(null);
          if (added) {
            setSaid("Added to the group.");
            setAgain((n) => n + 1);
          } else onOpen(id);
        }}
      />
    </div>
  );
}

function Refused({ children }: { children: string }) {
  return (
    <p role="alert" className="text-status-critical text-xs font-medium">
      {children}
    </p>
  );
}

function Confirm({
  children,
  yes,
  busy,
  error,
  onYes,
  onNo,
}: {
  children: ReactNode;
  yes: string;
  busy: boolean;
  error: string | null;
  onYes: () => void;
  onNo: () => void;
}) {
  return (
    <div
      role="group"
      aria-label={yes}
      className="bg-surface-2 my-1 space-y-2 rounded-lg border p-2.5 text-xs"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.preventDefault();
        event.stopPropagation();
        onNo();
      }}
    >
      <p>{children}</p>
      {error ? <Refused>{error}</Refused> : null}
      <div className="flex gap-2">
        <Button size="sm" autoFocus disabled={busy} onClick={onYes}>
          {busy ? "One moment…" : yes}
        </Button>
        <Button size="sm" variant="outline" disabled={busy} onClick={onNo}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
