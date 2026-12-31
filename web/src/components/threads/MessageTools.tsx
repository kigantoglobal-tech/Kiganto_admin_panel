"use client";

import { Check, Eye, Pencil, SmilePlus, ThumbsUp, Trash2 } from "lucide-react";
import { type RefObject, useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import {
  CHANGED,
  editMessage,
  type MentionAnswer,
  mentionCheck,
  removeMessage,
  ThreadsError,
} from "./data";
import { readEdit, writeEdit } from "./drafts";
import {
  type FindPeople,
  findForRecord,
  MentionList,
  useMentionPicker,
} from "./mention-picker";
import {
  cannotSeeLine,
  HARD_LIMIT,
  joinNames,
  type MessageRow,
  type PersonInfo,
  type Reaction,
  type ReactionGroup,
  REACTIONS,
} from "./model";
import type { ChatTarget, Viewer } from "./PopoverProvider";

/**
 * What a person does with a message that is already sent (docs/03 §1, §2):
 * correct it, take it back, react to it. The database decides each of them.
 */

const BUTTON = "h-8 rounded-full px-3 text-xs font-medium disabled:opacity-50";
const FAILED = "That did not work. Nothing was changed. Try again.";

/** What the two forms need of a message; the rows of remarks and of chats both have it. */
export type EditableMessage = Pick<
  MessageRow,
  "id" | "body" | "mentions" | "edited_at"
>;

/** Where a message is corrected and removed, and who it may name. */
export interface MessageIO<M> {
  find: FindPeople;
  check: (people: readonly string[]) => Promise<MentionAnswer[]>;
  /** Why somebody cannot be named here. */
  refusal: (name: string) => string;
  edit: (input: {
    id: string;
    body: string;
    mentions: string[];
    seen: string | null;
  }) => Promise<M>;
  remove: (id: string) => Promise<M>;
}

/** On a remark: who can see its record is named (docs/03 §1). */
export function remarkIO(
  chat: ChatTarget,
  viewerId: string,
): MessageIO<MessageRow> {
  return {
    find: (query) => findForRecord(chat, viewerId, query),
    check: (people) => mentionCheck(chat.key, chat.meta.pageKey, people),
    refusal: cannotSeeLine,
    edit: editMessage,
    remove: removeMessage,
  };
}

/**
 * Correcting a message in its place. What is typed is kept as a draft until it
 * is saved or given up with Cancel, so neither new messages, a lost connection
 * nor closing the chat loses it. The version of the message it was opened on
 * goes with the save, so an old form does not write over a newer correction.
 */
export function EditForm<M>({
  io,
  viewer,
  message,
  people,
  onSaved,
  onStale,
  onClose,
}: {
  io: MessageIO<M>;
  viewer: Pick<Viewer, "personId">;
  message: EditableMessage;
  people: ReadonlyMap<string, PersonInfo>;
  onSaved: (row: M) => void;
  /** It was changed elsewhere: read the chat again. */
  onStale: () => void;
  onClose: () => void;
}) {
  const id = useId();
  const [draft] = useState(() => readEdit(viewer.personId, message.id));
  const [text, setText] = useState(draft?.text ?? message.body);
  // The version this text was begun on, also when it waited as a draft;
  // changed only by the person's choice.
  const [seen, setSeen] = useState(
    draft ? draft.seen : (message.edited_at ?? null),
  );
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const [known] = useState(
    () =>
      new Map(
        (message.mentions ?? []).flatMap((pid) => {
          const name = people.get(pid)?.name;
          return name ? [[pid, name] as const] : [];
        }),
      ),
  );
  const picker = useMentionPicker({
    find: io.find,
    text,
    setText,
    textarea,
    onError: setError,
    known,
  });
  const changedElsewhere = (message.edited_at ?? null) !== seen;

  useEffect(() => {
    writeEdit(
      viewer.personId,
      message.id,
      text === message.body ? null : { text, seen },
    );
  }, [viewer.personId, message.id, message.body, text, seen]);

  useEffect(() => {
    const el = textarea.current;
    el?.focus({ preventScroll: true });
    el?.setSelectionRange(el.value.length, el.value.length);
    el?.scrollIntoView?.({ block: "nearest" });
  }, []);

  const giveUp = () => {
    writeEdit(viewer.personId, message.id, null);
    onClose();
  };

  async function save() {
    const body = text.trim();
    if (saving) return;
    if (!body) {
      setError("A message cannot be empty. To take it back, remove it.");
      return;
    }
    if (body.length > HARD_LIMIT) {
      setError(
        `Keep it under ${HARD_LIMIT.toLocaleString("en-IN")} characters.`,
      );
      return;
    }
    if (body === message.body) {
      giveUp();
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const before = message.mentions ?? [];
      const added = picker.mentions.filter((pid) => !before.includes(pid));
      const refused = (await io.check(added)).find((a) => !a.canSee);
      if (refused) {
        setError(io.refusal(refused.name || "That person"));
        return;
      }
      const row = await io.edit({
        id: message.id,
        body,
        // Somebody whose name is not known here stays mentioned.
        mentions: [
          ...picker.mentions,
          ...before.filter((pid) => !known.has(pid)),
        ].filter((pid, i, all) => all.indexOf(pid) === i),
        seen,
      });
      writeEdit(viewer.personId, message.id, null);
      onSaved(row);
    } catch (e) {
      setError(e instanceof ThreadsError ? e.message : FAILED);
      if (e instanceof ThreadsError && e.code === CHANGED) onStale();
    } finally {
      setSaving(false);
    }
  }

  return (
    <form
      aria-label="Edit your message"
      className="bg-card flex w-full flex-col gap-2 rounded-lg border p-2"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <div className="relative">
        <textarea
          ref={textarea}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setError(null);
            picker.follow(event.target.value, event.target.selectionStart);
          }}
          onBlur={() => setTimeout(picker.close, 150)}
          onKeyDown={(event) => {
            if (picker.onKeyDown(event)) return;
            if (event.key === "Escape") {
              // Closes the form, not the window. The draft waits behind Edit.
              event.preventDefault();
              event.stopPropagation();
              onClose();
            } else if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing
            ) {
              event.preventDefault();
              void save();
            }
          }}
          rows={3}
          aria-label="Your message"
          aria-describedby={`${id}-hint`}
          aria-autocomplete="list"
          aria-controls={picker.open ? `${id}-people` : undefined}
          className="bg-background block max-h-60 w-full resize-y rounded-md border px-2 py-1.5 text-sm leading-[1.45]"
        />
        <MentionList
          id={`${id}-people`}
          picker={picker}
          className="top-full mt-1"
        />
      </div>
      <p id={`${id}-hint`} className="text-muted-foreground text-xs">
        Everyone sees that it was edited, and can look at what it said first.
      </p>
      {changedElsewhere ? (
        <div className="bg-surface-2 rounded-md border p-2 text-xs">
          <p>
            This message was changed in another window. It now says:{" "}
            <span className="font-medium break-words whitespace-pre-wrap">
              {message.body}
            </span>
          </p>
          <div className="mt-1 flex flex-wrap gap-1.5">
            <button
              type="button"
              className={cn(BUTTON, "border")}
              onClick={() => {
                setText(message.body);
                setSeen(message.edited_at ?? null);
                setError(null);
              }}
            >
              Take that wording
            </button>
            <button
              type="button"
              className={cn(BUTTON, "border")}
              onClick={() => {
                setSeen(message.edited_at ?? null);
                setError(null);
              }}
            >
              Keep mine
            </button>
          </div>
        </div>
      ) : null}
      {error ? (
        <p role="alert" className="text-status-critical text-xs font-medium">
          {error}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1.5">
        <button
          type="submit"
          disabled={saving}
          className={cn(BUTTON, "bg-primary text-primary-foreground")}
        >
          {saving ? "Saving…" : "Save"}
        </button>
        <button
          type="button"
          onClick={giveUp}
          className={cn(BUTTON, "hover:bg-[var(--s3)]")}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}

/** Asked once before a message is taken back: it cannot be undone. */
export function RemovePanel<M>({
  message,
  remove,
  files,
  onRemoved,
  onClose,
}: {
  message: Pick<EditableMessage, "id">;
  remove: MessageIO<M>["remove"];
  /** It carries files, which go with it. */
  files: boolean;
  onRemoved: (row: M) => void;
  onClose: () => void;
}) {
  const id = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div
      role="group"
      aria-labelledby={id}
      className="bg-card mt-1 w-full rounded-lg border p-2 text-xs"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        onClose();
      }}
    >
      <p id={id}>
        Remove this message{files ? " and its files" : ""}? Everyone sees
        “Message removed” in its place. This cannot be undone.
      </p>
      {error ? (
        <p role="alert" className="text-status-critical mt-1 font-medium">
          {error}
        </p>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1.5">
        <button
          type="button"
          autoFocus
          disabled={busy}
          className={cn(BUTTON, "border")}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              onRemoved(await remove(message.id));
            } catch (e) {
              setError(e instanceof ThreadsError ? e.message : FAILED);
              setBusy(false);
            }
          }}
        >
          {busy ? "Removing…" : "Remove message"}
        </button>
        <button
          type="button"
          className={cn(BUTTON, "hover:bg-[var(--s3)]")}
          onClick={onClose}
        >
          Keep it
        </button>
      </div>
    </div>
  );
}

/** Why the wording stays, or what to do before it can go. */
export function ReasonPanel({
  why,
  onClose,
}: {
  why: string;
  onClose: () => void;
}) {
  return (
    <div
      role="status"
      className="bg-card mt-1 w-full rounded-lg border p-2 text-xs"
    >
      <p>{why}</p>
      <button
        type="button"
        autoFocus
        className={cn(BUTTON, "mt-1 border")}
        onClick={onClose}
      >
        Close
      </button>
    </div>
  );
}

const ICON =
  "text-tertiary hover:text-foreground inline-flex size-6 items-center justify-center rounded";

/** The two small buttons under one's own message. */
export function OwnTools({
  canEdit,
  canRemove,
  onPick,
  editRef,
  removeRef,
}: {
  canEdit: boolean;
  canRemove: boolean;
  onPick: (kind: "edit" | "remove") => void;
  /** The focus comes back to the one that was pressed. */
  editRef: RefObject<HTMLButtonElement | null>;
  removeRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <>
      {canEdit ? (
        <button
          ref={editRef}
          type="button"
          title="Edit"
          className={ICON}
          onClick={() => onPick("edit")}
        >
          <Pencil aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Edit your message</span>
        </button>
      ) : null}
      {canRemove ? (
        <button
          ref={removeRef}
          type="button"
          title="Remove"
          className={ICON}
          onClick={() => onPick("remove")}
        >
          <Trash2 aria-hidden="true" className="size-3.5" />
          <span className="sr-only">Remove your message</span>
        </button>
      ) : null}
    </>
  );
}

const ICONS: Record<Reaction, typeof Check> = {
  ack: Check,
  thumbs_up: ThumbsUp,
  eyes: Eye,
};

/** "You, Karan M. and 3 others": all of them up to four. */
function shownNames(names: readonly string[]): string {
  return names.length <= 4
    ? joinNames(names)
    : `${names.slice(0, 3).join(", ")} and ${names.length - 3} others`;
}

/**
 * Who reacted, with names: the raiser sees by them that a message was seen.
 * On somebody else's message each one is a button to join it or take it back.
 */
export function Reactions({
  groups,
  onReact,
}: {
  groups: readonly ReactionGroup[];
  /** Absent on one's own message. */
  onReact?: (reaction: Reaction | null) => void;
}) {
  if (groups.length === 0) return null;
  return (
    <ul
      aria-label="Reactions"
      className="mt-1 flex max-w-full flex-wrap gap-1 text-[11px]"
    >
      {groups.map((g) => {
        const Icon = ICONS[g.id];
        const inside = (
          <>
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            <span className="sr-only">{g.label}: </span>
            <span className="truncate" title={joinNames(g.names)}>
              {shownNames(g.names)}
            </span>
          </>
        );
        const look = cn(
          "inline-flex h-6 max-w-full items-center gap-1 rounded-full border px-2",
          g.mine ? "bg-selected text-link" : "bg-card text-muted-foreground",
        );
        return (
          <li key={g.id} className="max-w-full min-w-0">
            {onReact ? (
              <button
                type="button"
                aria-pressed={g.mine}
                className={look}
                onClick={() => onReact(g.mine ? null : g.id)}
              >
                {inside}
              </button>
            ) : (
              <span className={look}>{inside}</span>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** "React" under somebody else's message, and the three it offers. */
export function ReactPicker({
  authorLabel,
  mine,
  onReact,
}: {
  authorLabel: string;
  mine: Reaction | null;
  onReact: (reaction: Reaction | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    requestAnimationFrame(() => button.current?.focus({ preventScroll: true }));
  };
  if (!open)
    return (
      <button
        ref={button}
        type="button"
        title="React"
        aria-expanded={false}
        className={ICON}
        onClick={() => setOpen(true)}
      >
        <SmilePlus aria-hidden="true" className="size-3.5" />
        <span className="sr-only">React to {authorLabel} message</span>
      </button>
    );
  return (
    <span
      role="group"
      aria-label={`React to ${authorLabel} message`}
      className="flex basis-full flex-wrap gap-1"
      onKeyDown={(event) => {
        if (event.key !== "Escape") return;
        event.stopPropagation();
        close();
      }}
    >
      {REACTIONS.map(({ id, label }, i) => {
        const Icon = ICONS[id];
        return (
          <button
            key={id}
            type="button"
            autoFocus={i === 0}
            aria-pressed={mine === id}
            className={cn(
              "inline-flex h-7 items-center gap-1 rounded-full border px-2 text-[11px] font-medium",
              mine === id ? "bg-selected text-link" : "bg-card",
            )}
            onClick={() => {
              onReact(mine === id ? null : id);
              close();
            }}
          >
            <Icon aria-hidden="true" className="size-3 shrink-0" />
            {label}
          </button>
        );
      })}
    </span>
  );
}
