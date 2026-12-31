"use client";

import {
  CHANGED,
  type MentionAnswer,
  ThreadsError,
} from "@/components/threads/data";
import { type Attachment, type PersonInfo } from "@/components/threads/model";
import { type AppRole, roleLabel, roleWithDepartment } from "@/lib/enums";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { createClient } from "@/lib/supabase/browser";
import { inParts, readAll } from "@/lib/supabase/read-all";
import type { Database, Json } from "@/types/database";
import {
  CHAT_MESSAGE_COLUMNS,
  type ChatMessage,
  type ChatPerson,
  type ChatSummary,
  type ChatSummaryRow,
  type Colleague,
  summaryOf,
} from "./model";

/**
 * Every read and write of the chats between people, in the browser, as the
 * signed-in person (G-05). RLS lets only who is in a chat now read it, so a
 * chat of others and one that is not there give the same answer: nothing.
 */

/** The forms shared with remarks (MessageTools) show its words as theirs. */
export class ChatsError extends ThreadsError {
  override name = "ChatsError";
}

function db() {
  return createClient();
}

type DbError = { code?: string; message?: string } | null;

/** Our own refusals (20261231020000_58_chats) say why in plain words; other texts of the database are not shown (G-06). */
function fail(error: DbError, fallback: string): never {
  const text = error?.message ?? "";
  if (
    !error?.code &&
    /failed to fetch|networkerror|load failed|fetch failed/i.test(text)
  )
    throw new ChatsError(
      "The server did not answer, so this may or may not have been saved. Try again when the connection is back.",
    );
  const ours =
    ["42501", "22023", "54000"].includes(error?.code ?? "") &&
    !/row-level security|permission denied|invalid input|function /i.test(text);
  throw new ChatsError(ours ? `${text.replace(/\.$/, "")}.` : fallback);
}

/** Chats in the list of the Inbox, the newest first. */
export const CHAT_LIST = 300;

/** `cut`: there are older ones, which are not here. */
export async function loadChats(): Promise<{
  chats: ChatSummary[];
  cut: boolean;
}> {
  const { data, error } = await db().rpc("my_chats", {
    p_limit: CHAT_LIST + 1,
  });
  if (error) fail(null, "Your chats could not be loaded.");
  const rows = (data ?? []) as ChatSummaryRow[];
  return {
    chats: rows.slice(0, CHAT_LIST).map(summaryOf),
    cut: rows.length > CHAT_LIST,
  };
}

/** One chat; null when it is not there or the person is not in it. */
export async function loadChat(chatId: string): Promise<ChatSummary | null> {
  const { data, error } = await db().rpc("my_chats", { p_chat_id: chatId });
  if (error) fail(null, "This chat could not be loaded.");
  const row = ((data ?? []) as ChatSummaryRow[])[0];
  return row ? summaryOf(row) : null;
}

export async function loadChatPeople(chatId: string): Promise<ChatPerson[]> {
  const { data, error } = await db().rpc("chat_people", { p_chat_id: chatId });
  if (error) fail(null, "The people in this chat could not be loaded.");
  return (
    (data ?? []) as Database["public"]["Functions"]["chat_people"]["Returns"]
  ).map((p) => ({
    id: p.person_id,
    name: p.name,
    about: roleWithDepartment(p.role, p.department),
    isOwner: p.is_owner,
    here: p.here,
  }));
}

export const CHAT_PAGE = 50;
/** As far as a link reads back, and what one read brings after a long time away. */
const MOST = 500;
const NOT_LOADED = "The messages could not be loaded.";

export interface ChatPage {
  /** Oldest first. */
  messages: ChatMessage[];
  /** There are messages before the first one here. */
  older: boolean;
}

/** The newest messages, or those before one; `upTo` reads back to that message. */
export async function loadMessages(
  chatId: string,
  at: { before?: ChatMessage; upTo?: string | null } = {},
): Promise<ChatPage> {
  let count = CHAT_PAGE;
  let from: string | null = null;
  if (at.upTo) {
    const { data } = await db()
      .from("chat_messages")
      .select("created_at")
      .eq("chat_id", chatId)
      .eq("id", at.upTo)
      .maybeSingle();
    from = data?.created_at ?? null;
    if (from) count = MOST;
  }
  let query = db()
    .from("chat_messages")
    .select(CHAT_MESSAGE_COLUMNS)
    .eq("chat_id", chatId);
  if (at.before)
    query = query.or(
      `created_at.lt."${at.before.created_at}",and(created_at.eq."${at.before.created_at}",id.lt.${at.before.id})`,
    );
  const { data, error } = await query
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(count + 1);
  if (error) fail(null, NOT_LOADED);
  const rows = (data ?? []) as ChatMessage[];
  let keep = Math.min(rows.length, count);
  if (from) {
    // As many whole pages as reach the message: the rest comes on scroll.
    const place = rows.findIndex((m) => m.id === at.upTo);
    keep = Math.min(
      rows.length,
      count,
      place < 0 ? CHAT_PAGE : Math.max(CHAT_PAGE, place + 10),
    );
  }
  return {
    messages: rows.slice(0, keep).reverse(),
    older: rows.length > keep,
  };
}

/** What came in or changed since; null when that is more than one read brings. */
export async function loadChanges(
  chatId: string,
  since: string,
): Promise<ChatMessage[] | null> {
  // A little earlier: a message is seen only when its transaction ends.
  const from = new Date(new Date(since).getTime() - 10_000).toISOString();
  const { data, error } = await db()
    .from("chat_messages")
    .select(CHAT_MESSAGE_COLUMNS)
    .eq("chat_id", chatId)
    .gte("updated_at", from)
    .order("updated_at", { ascending: false })
    .limit(MOST);
  if (error) fail(null, NOT_LOADED);
  const rows = (data ?? []) as ChatMessage[];
  return rows.length < MOST ? rows : null;
}

/** Messages that are quoted and lie further back than what is shown. */
export async function loadQuoted(
  chatId: string,
  ids: readonly string[],
): Promise<ChatMessage[]> {
  if (ids.length === 0) return [];
  const { data } = await db()
    .from("chat_messages")
    .select(CHAT_MESSAGE_COLUMNS)
    .eq("chat_id", chatId)
    .in("id", ids.slice(0, 100) as string[]);
  return (data ?? []) as ChatMessage[];
}

/** Who wrote, also when they are not in the chat any more. */
export async function peopleOf(
  ids: Iterable<string>,
): Promise<Map<string, PersonInfo>> {
  const out = new Map<string, PersonInfo>();
  const answers = await Promise.all(
    inParts([...new Set(ids)]).map((part) =>
      db()
        .from("people")
        .select("id, display_name, full_name, role")
        .in("id", part),
    ),
  );
  for (const { data } of answers)
    for (const p of data ?? [])
      out.set(p.id, {
        id: p.id,
        name: p.display_name || p.full_name,
        roleLabel: roleLabel(p.role),
      });
  return out;
}

/** With the same id again after a lost answer, the message is not sent twice. */
export async function sendMessage(input: {
  id: string;
  chatId: string;
  authorId: string;
  body: string;
  mentions: string[];
  attachments: Attachment[];
  replyTo: string | null;
}): Promise<ChatMessage> {
  const { data, error } = await db()
    .from("chat_messages")
    .insert({
      id: input.id,
      chat_id: input.chatId,
      author_id: input.authorId,
      body: input.body,
      mentions: input.mentions.length > 0 ? input.mentions : null,
      attachments:
        input.attachments.length > 0
          ? (input.attachments as unknown as Json)
          : null,
      reply_to_id: input.replyTo,
    })
    .select(CHAT_MESSAGE_COLUMNS)
    .single();
  if (SAVED_BEFORE_RULE[0].test(error?.message ?? "")) {
    const sent = await messageById(input.id);
    if (sent) return sent;
  }
  if (error || !data) fail(error, "Your message was not sent.");
  return data as ChatMessage;
}

async function messageById(id: string): Promise<ChatMessage | null> {
  const { data, error } = await db()
    .from("chat_messages")
    .select(CHAT_MESSAGE_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) fail(error, "That did not work. Try again.");
  return (data as ChatMessage | null) ?? null;
}

/** As on a remark (threads/data.ts editMessage): `seen` is the version the form was opened on. */
export async function editChatMessage(input: {
  id: string;
  body: string;
  mentions: string[];
  seen: string | null;
}): Promise<ChatMessage> {
  const change = db()
    .from("chat_messages")
    .update({
      body: input.body,
      mentions: input.mentions.length > 0 ? input.mentions : null,
    })
    .eq("id", input.id);
  const { data, error } = await (
    input.seen
      ? change.eq("edited_at", input.seen)
      : change.is("edited_at", null)
  )
    .select(CHAT_MESSAGE_COLUMNS)
    .maybeSingle();
  if (error) fail(error, "Your message was not changed.");
  if (data) return data as ChatMessage;
  const now = await messageById(input.id);
  // A save whose answer was lost, pressed again.
  if (now && !now.removed_at && now.body === input.body) return now;
  throw new ChatsError(
    now?.removed_at
      ? "This message was removed meanwhile, so it was not changed."
      : now
        ? "This message was changed in another window since you opened it, so yours was not saved."
        : "Your message was not changed.",
    CHANGED,
  );
}

export async function removeChatMessage(id: string): Promise<ChatMessage> {
  const { data, error } = await db()
    .from("chat_messages")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", id)
    .is("removed_at", null)
    .select(CHAT_MESSAGE_COLUMNS)
    .maybeSingle();
  if (error) fail(error, "Your message was not removed.");
  if (data) return data as ChatMessage;
  const now = await messageById(id);
  if (!now?.removed_at)
    throw new ChatsError("Your message was not removed. Try again.");
  return now;
}

/** Up to the newest message on the screen, so one that comes meanwhile stays unread. No id: every chat. */
export async function markChatRead(
  chatId: string | null,
  upTo: string | null,
): Promise<void> {
  const { error } = await db().rpc("mark_chats_read", {
    ...(chatId ? { p_chat_ids: [chatId] } : {}),
    ...(upTo ? { p_upto: upTo } : {}),
  });
  if (error) fail(null, "That did not work. Nothing was changed.");
}

/** False: nobody else wrote in it yet. */
export async function markChatUnread(chatId: string): Promise<boolean> {
  const { data, error } = await db().rpc("mark_chat_unread", {
    p_chat_id: chatId,
  });
  if (error) fail(null, "That did not work. Nothing was changed.");
  return data === true;
}

interface ColleagueRow {
  id: string;
  display_name: string | null;
  full_name: string;
  role: AppRole;
  designation: string | null;
  departments: { name: string } | null;
}

/** Everybody the person may write to, by name. */
export async function loadColleagues(meId: string): Promise<Colleague[]> {
  const read = await readAll<ColleagueRow>(
    (from, to) =>
      db()
        .from("people")
        .select(
          "id, display_name, full_name, role, designation, departments!people_department_id_fkey(name)",
        )
        .neq("employment_status", "exited")
        .neq("id", meId)
        .order("full_name")
        .order("id")
        .range(from, to)
        .returns<ColleagueRow[]>(),
    2000,
  );
  if (!read) fail(null, "Your colleagues could not be loaded.");
  return read.rows.map((p) => {
    const name = p.display_name || p.full_name;
    const about = roleWithDepartment(p.role, p.departments?.name);
    return {
      id: p.id,
      name,
      about,
      words: [
        name,
        p.full_name,
        about,
        p.designation ?? "",
        p.departments?.name ?? "",
      ]
        .join(" ")
        .toLowerCase(),
    };
  });
}

/** The chat with a colleague: the one there is, or a new one. */
export async function startDirectChat(personId: string): Promise<string> {
  const { data, error } = await db().rpc("start_direct_chat", {
    p_person_id: personId,
  });
  if (error || !data) fail(error, "The chat could not be started. Try again.");
  return data;
}

export async function startGroupChat(
  name: string,
  people: readonly string[],
): Promise<string> {
  const { data, error } = await db().rpc("start_group_chat", {
    p_name: name,
    p_people: people as string[],
  });
  if (error || !data) fail(error, "The group was not made. Try again.");
  return data;
}

/** `seen`: the name the form was opened on. A newer one is not written over. */
export async function renameChat(
  chatId: string,
  name: string,
  seen: string,
): Promise<void> {
  const { error } = await db().rpc("rename_chat", {
    p_chat_id: chatId,
    p_name: name,
    p_seen: seen,
  });
  if (error) fail(error, "The name was not changed. Try again.");
}

export async function addToChat(
  chatId: string,
  people: readonly string[],
): Promise<void> {
  const { error } = await db().rpc("add_to_chat", {
    p_chat_id: chatId,
    p_people: people as string[],
  });
  if (error) fail(error, "Nobody was added. Try again.");
}

export async function removeFromChat(
  chatId: string,
  personId: string,
): Promise<void> {
  const { error } = await db().rpc("remove_from_chat", {
    p_chat_id: chatId,
    p_person_id: personId,
  });
  if (error) fail(error, "They were not removed. Try again.");
}

export async function leaveChat(chatId: string): Promise<void> {
  const { error } = await db().rpc("leave_chat", { p_chat_id: chatId });
  if (error) fail(error, "You are still in the group. Try again.");
}

export async function handOverChat(
  chatId: string,
  personId: string,
): Promise<void> {
  const { error } = await db().rpc("hand_over_chat", {
    p_chat_id: chatId,
    p_person_id: personId,
  });
  if (error) fail(error, "The owner was not changed. Try again.");
}

export async function muteChat(
  chatId: string,
  personId: string,
  muted: boolean,
): Promise<void> {
  const { data, error } = await db()
    .from("chat_members")
    .update({ muted })
    .eq("chat_id", chatId)
    .eq("person_id", personId)
    .select("chat_id");
  if (error || data.length === 0)
    fail(error, "That did not work. Nothing was changed.");
}

/** Chats whose messages contain the text: only the person's own ones (RLS). */
export async function searchChatMessages(
  pattern: string,
): Promise<Set<string>> {
  const { data, error } = await db()
    .from("chat_messages")
    .select("chat_id")
    .eq("kind", "message")
    .is("removed_at", null)
    .ilike("body", pattern)
    .order("created_at", { ascending: false })
    .limit(300);
  if (error) fail(null, "Messages could not be searched.");
  return new Set((data ?? []).map((m) => m.chat_id));
}

/** For the forms shared with remarks: a chat names the people who are in it. `names`: also of who was. */
export function answersFor(
  people: readonly ChatPerson[],
  names: ReadonlyMap<string, PersonInfo>,
  asked: readonly string[],
): MentionAnswer[] {
  return asked.map((id) => ({
    id,
    name: names.get(id)?.name ?? "",
    canSee: people.some((p) => p.id === id && p.here),
  }));
}
