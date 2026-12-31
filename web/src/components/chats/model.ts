/**
 * Chats between people (docs/03 §4 "Chats between people", Q-51): types and
 * pure rules. Nothing here talks to the database or the page, so all of it is
 * unit tested (model.test.ts). The database decides who reads a chat (G-04).
 */
import { clip, dayLabel, type MessageRow } from "@/components/threads/model";
import { roleWithDepartment } from "@/lib/enums";
import { formatTime, istDateKey } from "@/lib/format";
import type { Database } from "@/types/database";

type Enums = Database["public"]["Enums"];

/** One chat in the list, as public.my_chats gives it to the person. */
export interface ChatSummary {
  id: string;
  kind: Enums["chat_kind"];
  /** The group's name, or the other person's. */
  name: string;
  muted: boolean;
  /** The person owns this group. */
  isOwner: boolean;
  members: number;
  /** Up to 100. */
  unread: number;
  /** A notice of this chat is unread, also when no message is: a correction that names the person. */
  called: boolean;
  lastAt: string;
  last: { authorId: string; author: string; body: string } | null;
  /** The other person of a chat of two; `here` is false once they have left the company. */
  person: { id: string; about: string; here: boolean } | null;
}

export type ChatSummaryRow =
  Database["public"]["Functions"]["my_chats"]["Returns"][number];

export function summaryOf(row: ChatSummaryRow): ChatSummary {
  return {
    id: row.id,
    kind: row.kind,
    name: row.name,
    muted: row.muted,
    isOwner: row.is_owner,
    members: row.member_count,
    unread: row.unread,
    called: row.called,
    lastAt: row.last_at,
    last: row.last_author_id
      ? {
          authorId: row.last_author_id,
          author: row.last_author ?? "Someone",
          body: row.last_removed ? "Message removed" : (row.last_body ?? ""),
        }
      : null,
    person:
      row.kind === "direct" && row.person_id
        ? {
            id: row.person_id,
            about: roleWithDepartment(row.person_role, row.person_department),
            here: row.person_here !== false,
          }
        : null,
  };
}

/** A chat in the list of the Inbox, beside the remarks (inbox-model.ts). */
export interface PersonChatRow {
  /** chat:<id>, so it is never taken for a record. */
  id: string;
  chat: ChatSummary;
  label: string;
  /** In a muted chat 0, or 1 when somebody called the person: it is not counted and does not come first. */
  unread: number;
  lastAt: string;
}

export const chatRowId = (chatId: string): string => `chat:${chatId}`;

export function chatRow(chat: ChatSummary): PersonChatRow {
  return {
    id: chatRowId(chat.id),
    chat,
    label: chat.name,
    unread: Math.max(chat.muted ? 0 : chat.unread, chat.called ? 1 : 0),
    lastAt: chat.lastAt,
  };
}

/** "Ravi: See you at 4", "You: Done", or that nobody wrote yet. */
export function chatPreview(chat: ChatSummary, meId: string): string {
  if (!chat.last) return "No messages yet";
  const who =
    chat.last.authorId === meId ? "You" : chat.last.author.split(" ")[0];
  return `${who}: ${clip(chat.last.body, 90)}`;
}

/** Under the name: the role of the person, or how many people are in the group. */
export function chatAbout(chat: ChatSummary): string {
  if (chat.kind === "group")
    return `Group · ${chat.members} ${chat.members === 1 ? "person" : "people"}`;
  if (chat.person && !chat.person.here) return "Has left the company";
  return chat.person?.about ?? "";
}

export interface ChatMessage extends Omit<MessageRow, "thread_id"> {
  chat_id: string;
  reply_to_id: string | null;
}

export const CHAT_MESSAGE_COLUMNS =
  "id, chat_id, author_id, body, kind, mentions, attachments, reply_to_id, created_at, removed_at, updated_at, edited_at, original_body";

/** Somebody who is in the chat now. */
export interface ChatPerson {
  id: string;
  name: string;
  about: string;
  isOwner: boolean;
  here: boolean;
}

export type ChatItem =
  | { kind: "day"; id: string; label: string }
  | { kind: "system"; id: string; text: string; time: string }
  | {
      kind: "message";
      id: string;
      message: ChatMessage;
      own: boolean;
      /** The first of a run by the same person: with their name. */
      startsRun: boolean;
    };

const oldestFirst = (a: ChatMessage, b: ChatMessage): number =>
  a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);

/** The messages in time order, with a line for each day. */
export function chatTimeline(
  messages: readonly ChatMessage[],
  meId: string,
  now: Date = new Date(),
): ChatItem[] {
  const items: ChatItem[] = [];
  let day = "";
  let author: string | null = null;
  for (const m of [...messages].sort(oldestFirst)) {
    const key = istDateKey(m.created_at);
    if (key !== day) {
      day = key;
      author = null;
      items.push({
        kind: "day",
        id: `day-${key}`,
        label: dayLabel(m.created_at, now),
      });
    }
    if (m.kind === "system") {
      author = null;
      items.push({
        kind: "system",
        id: m.id,
        text: m.body,
        time: formatTime(m.created_at),
      });
      continue;
    }
    items.push({
      kind: "message",
      id: m.id,
      message: m,
      own: m.author_id === meId,
      startsRun: m.author_id !== author,
    });
    author = m.author_id;
  }
  return items;
}

/**
 * What came in or changed since, over what is on the screen. A changed message
 * from further back than the first one here is left out, or the chat would
 * have a gap.
 */
export function mergeMessages(
  shown: readonly ChatMessage[],
  changed: readonly ChatMessage[],
): ChatMessage[] {
  const all = new Map(shown.map((m) => [m.id, m]));
  const first = [...shown].sort(oldestFirst)[0];
  for (const m of changed)
    if (all.has(m.id) || !first || oldestFirst(first, m) < 0) all.set(m.id, m);
  return [...all.values()].sort(oldestFirst);
}

/** The latest change among them: from there the chat is read again. */
export function lastChange(messages: readonly ChatMessage[]): string | null {
  let last: string | null = null;
  for (const m of messages) {
    const at = m.updated_at ?? m.created_at;
    if (!last || at > last) last = at;
  }
  return last;
}

/** "Isha T.: Can you look at the reel?", above the answer to it. */
export function quoteOf(
  message: Pick<ChatMessage, "body" | "removed_at"> | undefined,
  author: string,
): string {
  if (!message) return "An earlier message";
  return `${author}: ${message.removed_at ? "Message removed" : clip(message.body)}`;
}

/** Everybody who may be written to; what is typed is in the name, the role or the department. */
export interface Colleague {
  id: string;
  name: string;
  about: string;
  /** Lower case, for the search. */
  words: string;
}

export function findColleagues(
  people: readonly Colleague[],
  query: string,
): Colleague[] {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...people];
  const hit = people.filter((p) => words.every((w) => p.words.includes(w)));
  // Whose name starts with it first.
  const starts = (p: Colleague) =>
    p.name.toLowerCase().startsWith(words[0]) ? 0 : 1;
  return hit.sort((a, b) => starts(a) - starts(b));
}

export const GROUP_NAME_MAX = 80;
export const GROUP_MAX = 100;

/** Why a group cannot be made yet, or null. */
export function groupProblem(name: string, others: number): string | null {
  if (others < 1) return "Pick who is in the group.";
  if (others > GROUP_MAX - 1)
    return `A group has up to ${GROUP_MAX} people, with you.`;
  const length = name.trim().length;
  if (length === 0) return "Give the group a name.";
  if (length > GROUP_NAME_MAX)
    return `Keep the name under ${GROUP_NAME_MAX + 1} characters.`;
  return null;
}
