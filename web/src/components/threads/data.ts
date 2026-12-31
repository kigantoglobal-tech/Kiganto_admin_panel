"use client";

import { roleLabel } from "@/lib/enums";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { createClient } from "@/lib/supabase/browser";
import { API_ROWS, inParts, readAll } from "@/lib/supabase/read-all";
import type { Json } from "@/types/database";
import { checkUpload, uploadPath } from "./mime";
import {
  type Attachment,
  badgeKey,
  type BadgeCounts,
  type ConversationKey,
  type DbRights,
  keyId,
  keyOfBadgeRow,
  MESSAGE_COLUMNS,
  type MessageRow,
  type AppRole,
  PARTICIPANT_COLUMNS,
  type ParticipantRow,
  type PersonInfo,
  type Reaction,
  type ReactionRow,
  type RecordRef,
  THREAD_COLUMNS,
  type ThreadRow,
  type ThreadType,
} from "./model";

/**
 * Every read and write of the threads UI, in the browser, as the signed-in
 * person (publishable key and the session cookie, G-05). RLS decides every
 * row (G-04): a remark the person cannot read simply never comes back, so its
 * text never reaches the browser (N3). Errors carry no database text (G-06).
 */

export class ThreadsError extends Error {
  override name = "ThreadsError";
  constructor(
    message: string,
    readonly code: string | null = null,
  ) {
    super(message);
  }
}

function db() {
  return createClient();
}

/** The reason the database gave for a refused write, when it is one of ours ("… can't see this record"). */
function reasonOf(
  error: { code?: string; message?: string } | null,
): string | null {
  if (!error?.message) return null;
  // Our own guard messages end with the doc they come from; others are not shown.
  const ours = /^(.{1,200}?)\s*\(docs\/0\d [^)]*\)$/.exec(error.message);
  return ours ? ours[1] : null;
}

function fail(
  error: { code?: string; message?: string } | null,
  fallback: string,
): never {
  if (unanswered(error))
    throw new ThreadsError(
      "The server did not answer, so this may or may not have been saved. Try again when the connection is back.",
    );
  throw new ThreadsError(reasonOf(error) ?? fallback, error?.code ?? null);
}

/** The call broke on its way: these are the words of the browsers for it. */
function unanswered(
  error: { code?: string; message?: string } | null,
): boolean {
  return (
    !error?.code &&
    /failed to fetch|networkerror|load failed|fetch failed/i.test(
      error?.message ?? "",
    )
  );
}

const FALLBACK = "That did not work. Nothing was changed. Try again.";

export interface ConversationData {
  /** Every remark of the conversation, the newest activity first. */
  threads: ThreadRow[];
  /** The newest messages, oldest first, without a gap up to the last one. */
  messages: MessageRow[];
  participants: ParticipantRow[];
  people: Map<string, PersonInfo>;
  /** Reactions on any message of the conversation, but those taken back. */
  reactions?: ReactionRow[];
  /** The remarks the person themselves muted. Of others it is never asked. */
  muted?: ReadonlySet<string>;
  /** There are messages before the first one here. */
  older: boolean;
  /**
   * The message a link leads to: the one it names, or the first of its remark
   * when that is not among the newest. Null: the end of the chat.
   */
  linked: string | null;
  /** The link's message lies further back than a chat is read: it opens at its end. */
  tooFar: boolean;
  /** Unread messages before the first one here. Only when `unreadFor` asks. */
  unread: UnreadAbove | null;
}

export interface UnreadAbove {
  count: number;
  /** There are even more than were counted. */
  more: boolean;
  /** The oldest of them. */
  first: { threadId: string; messageId: string };
}

/** Messages shown at first, and added by each "Show older messages". */
export const MESSAGE_PAGE = 200;
/** How far back a link to an old message, or reading again, goes at most. */
const MOST_MESSAGES = 5 * API_ROWS;

async function peopleById(
  ids: Iterable<string>,
): Promise<Map<string, PersonInfo>> {
  const list = [...new Set(ids)];
  const map = new Map<string, PersonInfo>();
  if (list.length === 0) return map;
  const answers = await Promise.all(
    inParts(list).map((ids) =>
      db()
        .from("people")
        .select("id, display_name, full_name, role")
        .in("id", ids),
    ),
  );
  for (const { data, error } of answers) {
    if (error) fail(null, "Names could not be loaded.");
    for (const p of data ?? []) {
      map.set(p.id, {
        id: p.id,
        name: p.display_name || p.full_name,
        roleLabel: roleLabel(p.role as AppRole),
      });
    }
  }
  return map;
}

const NOT_LOADED = "The conversation could not be loaded.";

type Place = Pick<MessageRow, "created_at" | "id">;
/** Newest first, as the database orders them: by time, then by id. */
const newestFirst = (a: Place, b: Place) =>
  a.created_at === b.created_at
    ? a.id < b.id
      ? 1
      : -1
    : a.created_at < b.created_at
      ? 1
      : -1;

/** The `count` newest messages of these remarks (before a message, when given), newest first. */
async function newestMessages(
  threadIds: readonly string[],
  count: number,
  before: Place | null = null,
): Promise<MessageRow[]> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) => {
      let query = db()
        .from("thread_messages")
        .select(MESSAGE_COLUMNS)
        .in("thread_id", ids);
      // Two messages can have the same time (a remark and its system line).
      if (before)
        query = query.or(
          `created_at.lt."${before.created_at}",and(created_at.eq."${before.created_at}",id.lt.${before.id})`,
        );
      return query
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })
        .limit(count);
    }),
  );
  const rows: MessageRow[] = [];
  for (const { data, error } of answers) {
    if (error) fail(null, NOT_LOADED);
    rows.push(...((data ?? []) as MessageRow[]));
  }
  return rows.sort(newestFirst).slice(0, count);
}

/** Every message of these remarks since a moment, newest first; `cut` when that was too many. */
async function messagesSince(
  threadIds: readonly string[],
  since: string,
): Promise<{ messages: MessageRow[]; cut: boolean }> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      readAll<MessageRow>(
        (from, to) =>
          db()
            .from("thread_messages")
            .select(MESSAGE_COLUMNS)
            .in("thread_id", ids)
            .gte("created_at", since)
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to),
        MOST_MESSAGES,
      ),
    ),
  );
  // A message sent between two parts moves the rest down by one: no row twice.
  const rows = new Map<string, MessageRow>();
  // Where one part was cut: before that moment the others would stand there with a gap.
  let end = "";
  for (const answer of answers) {
    if (!answer) fail(null, NOT_LOADED);
    for (const m of answer.rows) rows.set(m.id, m);
    const last = answer.cut ? answer.rows[answer.rows.length - 1] : null;
    if (last && last.created_at > end) end = last.created_at;
  }
  return {
    messages: [...rows.values()]
      .filter((m) => m.created_at >= end)
      .sort(newestFirst),
    cut: end !== "",
  };
}

/**
 * What is on the screen, read again: the last page and all that is newer, and
 * of the rest only what was edited or removed. So a new message in a chat that
 * was read far back does not read everything again.
 */
async function messagesAgain(
  threads: readonly ThreadRow[],
  shown: Pick<ConversationData, "threads" | "messages">,
): Promise<{ messages: MessageRow[]; cut: boolean }> {
  const ids = threads.map((t) => t.id);
  const known = shown.messages;
  const first = known[0].created_at;
  const from = known[Math.max(0, known.length - MESSAGE_PAGE)].created_at;
  const before = new Set(shown.threads.map((t) => t.id));
  // The messages of a remark that was not here before may lie in the middle.
  if (threads.some((t) => !before.has(t.id) && t.created_at < from))
    return messagesSince(ids, first);
  const last = await messagesSince(ids, from);
  const readable = new Set(ids);
  const rest = known.filter(
    (m) => m.created_at < from && readable.has(m.thread_id),
  );
  // Cut: more came in than one read gives, so the rest no longer joins on.
  if (last.cut || rest.length === 0) return last;
  const stamps = known.map((m) => Date.parse(m.updated_at ?? m.created_at));
  // A minute earlier: a change can arrive after one that was made later.
  const since = new Date(
    stamps.reduce((a, b) => Math.max(a, b)) - 60_000,
  ).toISOString();
  const changed = new Map<string, MessageRow>();
  const answers = await Promise.all(
    inParts(ids).map((part) =>
      readAll<MessageRow>((a, b) =>
        db()
          .from("thread_messages")
          .select(MESSAGE_COLUMNS)
          .in("thread_id", part)
          .gte("created_at", first)
          .lt("created_at", from)
          .gte("updated_at", since)
          .order("id")
          .range(a, b),
      ),
    ),
  );
  for (const answer of answers) {
    if (!answer) fail(null, NOT_LOADED);
    for (const m of answer.rows) changed.set(m.id, m);
  }
  return {
    messages: [
      ...last.messages,
      ...rest.reverse().map((m) => changed.get(m.id) ?? m),
    ],
    cut: false,
  };
}

/** How many messages the chat has since a moment. */
async function countSince(
  threadIds: readonly string[],
  since: string,
): Promise<number> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      db()
        .from("thread_messages")
        .select("id", { count: "exact", head: true })
        .in("thread_id", ids)
        .gte("created_at", since),
    ),
  );
  return answers.reduce((sum, { count, error }) => {
    if (error) fail(null, NOT_LOADED);
    return sum + (count ?? 0);
  }, 0);
}

/**
 * Messages of others that the person has not read and that are not on the
 * screen. Asked before the chat is marked read, by the rule of the badge
 * (thread_badges_for): in remarks they are part of, later than they last read.
 */
async function unreadBefore(
  threadIds: readonly string[],
  shown: readonly MessageRow[],
  meId: string,
): Promise<UnreadAbove | null> {
  const first = shown[0].created_at;
  // Only the person's own rows: what others have read is never asked for.
  const own = await Promise.all(
    inParts(threadIds).map((ids) =>
      db()
        .from("thread_participants")
        .select("thread_id, last_read_at")
        .eq("person_id", meId)
        .in("thread_id", ids),
    ),
  );
  const readUpTo = new Map<string, string>();
  for (const { data, error } of own) {
    if (error) fail(null, NOT_LOADED);
    for (const p of data ?? []) {
      const at = p.last_read_at ?? "";
      if (at < first) readUpTo.set(p.thread_id, at);
    }
  }
  if (readUpTo.size === 0) return null;
  const answers = await Promise.all(
    inParts([...readUpTo.keys()]).map((ids) => {
      const since = ids.map((id) => readUpTo.get(id)!).sort()[0];
      return readAll<Pick<MessageRow, "id" | "thread_id" | "created_at">>(
        (from, to) => {
          let query = db()
            .from("thread_messages")
            .select("id, thread_id, created_at")
            .in("thread_id", ids)
            .eq("kind", "message")
            .neq("author_id", meId)
            .is("removed_at", null)
            .lte("created_at", first);
          if (since) query = query.gte("created_at", since);
          return query
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to);
        },
        MOST_MESSAGES,
      );
    }),
  );
  const here = new Set(shown.map((m) => m.id));
  const unread = answers
    .flatMap((answer) => {
      if (!answer) fail(null, NOT_LOADED);
      return answer.rows;
    })
    .filter((m) => m.created_at > readUpTo.get(m.thread_id)! && !here.has(m.id))
    .sort(newestFirst);
  const oldest = unread.at(-1);
  if (!oldest) return null;
  return {
    count: unread.length,
    more: answers.some((answer) => answer?.cut),
    first: { threadId: oldest.thread_id, messageId: oldest.id },
  };
}

/** Every remark of one conversation the person can read, the newest activity first. */
async function threadsOf(key: ConversationKey): Promise<ThreadRow[]> {
  const found = await readAll<ThreadRow>((from, to) => {
    let query = db()
      .from("threads")
      .select(THREAD_COLUMNS)
      .eq("record_type", key.recordType);
    if (key.recordType === "page") {
      query = query.is("record_id", null).eq("page_key", key.pageKey ?? "");
    } else {
      query = query.eq("record_id", key.recordId ?? "");
      if (key.anchor !== null) query = query.eq("anchor", key.anchor);
    }
    return query
      .order("last_message_at", { ascending: false, nullsFirst: false })
      .order("id")
      .range(from, to);
  });
  if (!found) fail(null, NOT_LOADED);
  return found.rows;
}

/**
 * One conversation the person can read: every remark and the newest messages
 * (docs/03 §2). A long chat is never cut without a word: `older` says that
 * there is more, and loadOlder reads it.
 *
 * - `shown`: what is on the screen when it is read again. All of it comes
 *   back, so what was asked for with "Show older messages" stays.
 * - `link`: a remark or a message a link names. The chat is read back to it,
 *   unless that is over MOST_MESSAGES: then `tooFar`, and nothing more is read.
 * - `unreadFor`: the person, when the chat opens: what they have not read of
 *   the part that is not loaded.
 */
export async function loadConversation(
  key: ConversationKey,
  options: {
    shown?: Pick<ConversationData, "threads" | "messages" | "older"> | null;
    link?: { threadId: string | null; messageId: string | null };
    unreadFor?: string;
    /** The person, for which remarks they muted. */
    me?: string;
  } = {},
): Promise<ConversationData> {
  const threads = await threadsOf(key);
  if (threads.length === 0) {
    return {
      threads: [],
      messages: [],
      participants: [],
      people: new Map(),
      older: false,
      linked: null,
      tooFar: false,
      unread: null,
    };
  }
  const ids = threads.map((t) => t.id);

  // Newest first until the end of this block.
  let messages: MessageRow[];
  let older: boolean;
  let linked: string | null = null;
  let tooFar = false;
  if (options.shown && options.shown.messages.length > 0) {
    const again = await messagesAgain(threads, options.shown);
    messages = again.messages;
    // Nothing is ever written into the past, so the answer still holds.
    older = options.shown.older || again.cut;
  } else {
    // One more than is shown: it only tells that there is more.
    messages = await newestMessages(ids, MESSAGE_PAGE + 1);
    older = messages.length > MESSAGE_PAGE;
    messages = messages.slice(0, MESSAGE_PAGE);
  }
  const link = options.link;
  if (link && older) {
    const back = await linkedMessage(ids, messages, link);
    if (back && !messages.some((m) => m.id === back.id)) {
      // Counted first: thousands of messages are not read to find out that it was in vain.
      tooFar = (await countSince(ids, back.created_at)) > MOST_MESSAGES;
      if (!tooFar) {
        messages = (await messagesSince(ids, back.created_at)).messages;
        const first = messages[messages.length - 1];
        older = (await newestMessages(ids, 1, first)).length > 0;
      }
    }
    if (back && messages.some((m) => m.id === back.id)) linked = back.id;
  } else if (link?.messageId) {
    linked = link.messageId;
  }
  messages.reverse();
  const unread =
    options.unreadFor && older && messages.length > 0
      ? await unreadBefore(ids, messages, options.unreadFor)
      : null;

  const [participants, reactions, muted] = await Promise.all([
    participantsOf(ids),
    reactionsOf(ids),
    options.me ? mutedBy(options.me, ids) : new Set<string>(),
  ]);
  const people = await peopleById([
    ...messages.map((m) => m.author_id),
    ...participants.map((p) => p.person_id),
    ...threads.flatMap((t) => (t.assignee_id ? [t.assignee_id] : [])),
    ...reactions.map((r) => r.person_id),
  ]);
  return {
    threads,
    messages,
    participants,
    people,
    reactions,
    muted,
    older,
    linked,
    tooFar,
    unread,
  };
}

/** Where a link leads: its message, or the first message of a remark that is not on the screen. */
async function linkedMessage(
  threadIds: readonly string[],
  shown: readonly MessageRow[],
  link: { threadId: string | null; messageId: string | null },
): Promise<Place | null> {
  if (link.messageId) {
    const known = shown.find((m) => m.id === link.messageId);
    if (known) return known;
    const { data } = await db()
      .from("thread_messages")
      .select("id, created_at, thread_id")
      .eq("id", link.messageId)
      .maybeSingle();
    // Of another conversation: a link that does not fit is no link.
    if (data && threadIds.includes(data.thread_id)) return data;
  }
  if (
    !link.threadId ||
    !threadIds.includes(link.threadId) ||
    shown.some((m) => m.thread_id === link.threadId)
  )
    return null;
  const { data } = await db()
    .from("thread_messages")
    .select("id, created_at")
    .eq("thread_id", link.threadId)
    // Its opening, not the system line of the same moment.
    .eq("kind", "message")
    .order("created_at")
    .order("id")
    .limit(1);
  return data?.[0] ?? null;
}

async function participantsOf(
  threadIds: readonly string[],
): Promise<ParticipantRow[]> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      readAll<ParticipantRow>((from, to) =>
        db()
          .from("thread_participants")
          .select(PARTICIPANT_COLUMNS)
          .in("thread_id", ids)
          .order("thread_id")
          .order("person_id")
          .range(from, to),
      ),
    ),
  );
  return answers.flatMap((answer) => {
    if (!answer) fail(null, NOT_LOADED);
    return answer.rows;
  });
}

async function reactionsOf(
  threadIds: readonly string[],
): Promise<ReactionRow[]> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      readAll<ReactionRow>((from, to) =>
        db()
          .from("message_reactions")
          .select("message_id, person_id, emoji")
          .filter("thread_id", "in", `(${ids.join(",")})`)
          .neq("emoji", "none")
          .order("message_id")
          .order("person_id")
          .range(from, to),
      ),
    ),
  );
  return answers.flatMap((answer) => {
    if (!answer) fail(null, NOT_LOADED);
    return answer.rows;
  });
}

async function mutedBy(
  meId: string,
  threadIds: readonly string[],
): Promise<Set<string>> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      db()
        .from("thread_participants")
        .select("thread_id")
        .eq("person_id", meId)
        .eq("muted", true)
        .in("thread_id", ids),
    ),
  );
  if (answers.some((answer) => answer.error)) fail(null, NOT_LOADED);
  return new Set(
    answers.flatMap((answer) => (answer.data ?? []).map((p) => p.thread_id)),
  );
}

/** The messages before the first one on the screen, oldest first, and the names of who wrote them. */
export async function loadOlder(
  threadIds: readonly string[],
  first: Place,
): Promise<Pick<ConversationData, "messages" | "people" | "older">> {
  const found = await newestMessages(threadIds, MESSAGE_PAGE + 1, first);
  const messages = found.slice(0, MESSAGE_PAGE).reverse();
  return {
    messages,
    people: await peopleById(messages.map((m) => m.author_id)),
    older: found.length > MESSAGE_PAGE,
  };
}

/** One remark by id, or null when it does not exist or the person cannot read it (the same answer). */
export async function loadThread(threadId: string): Promise<ThreadRow | null> {
  const { data, error } = await db()
    .from("threads")
    .select(THREAD_COLUMNS)
    .eq("id", threadId)
    .maybeSingle();
  if (error) return null;
  return (data as ThreadRow | null) ?? null;
}

export async function loadRights(
  threadIds: readonly string[],
): Promise<Map<string, DbRights>> {
  const out = new Map<string, DbRights>();
  await Promise.all(
    threadIds.map(async (id) => {
      const { data } = await db().rpc("thread_rights", { p_thread_id: id });
      const row = Array.isArray(data) ? data[0] : null;
      if (row) out.set(id, row as DbRights);
    }),
  );
  return out;
}

/**
 * The brand or project that the page behind names in its address, when this
 * person cannot open it: the address is what they have already, so it tells
 * them nothing new. Null on any other page, and when they can open it: then it
 * is the remark that is closed, and there is nothing to ask for.
 */
export async function closedRecord(
  path: string,
): Promise<{ scopeType: "brand" | "project"; reference: string } | null> {
  const found = /^\/(?:(brands)|(?:tech\/)?projects)\/(?!new$)([\w-]+)$/.exec(
    path,
  );
  if (!found) return null;
  const scopeType = found[1] ? "brand" : "project";
  const { data } = await db().rpc("access_target", {
    p_scope_type: scopeType,
    p_ref: found[2],
  });
  const target = Array.isArray(data) ? data[0] : null;
  return target?.has_access === false
    ? { scopeType, reference: found[2] }
    : null;
}

/** What the address of a remark's record needs besides its id, for goToHref. Empty when it cannot be read. */
export async function recordRef(
  thread: Pick<ThreadRow, "record_type" | "record_id" | "anchor">,
): Promise<RecordRef> {
  const { record_type: type, record_id: id, anchor } = thread;
  if (!id) return {};
  if (type === "opportunity" || type === "project") {
    const { data } = await db()
      .from(type === "project" ? "projects" : "opportunities_public")
      .select("code")
      .eq("id", id)
      .maybeSingle();
    return { code: data?.code ?? null };
  }
  if (type !== "brand") return {};
  const entry = /^campaign_creator:([0-9a-f-]{36})$/i.exec(anchor ?? "");
  const [brand, creator] = await Promise.all([
    db().from("brands").select("slug").eq("id", id).maybeSingle(),
    entry
      ? db()
          .from("campaign_creators")
          .select("campaign_id")
          .eq("id", entry[1])
          .maybeSingle()
      : null,
  ]);
  return {
    slug: brand.data?.slug ?? null,
    campaign: creator?.data?.campaign_id ?? null,
  };
}

/**
 * A reply in the person's own name. The database adds them as a watcher (N22).
 * With an id, sending it again after a lost answer does not post it twice.
 */
export async function sendReply(input: {
  id?: string;
  threadId: string;
  authorId: string;
  body: string;
  mentions: string[];
  attachments: Attachment[];
}): Promise<MessageRow> {
  const { data, error } = await db()
    .from("thread_messages")
    .insert({
      ...(input.id ? { id: input.id } : {}),
      thread_id: input.threadId,
      author_id: input.authorId,
      body: input.body,
      mentions: input.mentions.length > 0 ? input.mentions : null,
      attachments:
        input.attachments.length > 0
          ? (input.attachments as unknown as Json)
          : null,
    })
    .select(MESSAGE_COLUMNS)
    .single();
  if (input.id && SAVED_BEFORE_RULE[0].test(error?.message ?? "")) {
    const { data: sent } = await db()
      .from("thread_messages")
      .select(MESSAGE_COLUMNS)
      .eq("id", input.id)
      .maybeSingle();
    if (sent) return sent as MessageRow;
  }
  if (error || !data) fail(error, "Your message was not sent.");
  return data as MessageRow;
}

/** Somebody (the person, in another window) changed the message since it was opened to be corrected. */
export const CHANGED = "changed";

/**
 * Corrects one's own message (docs/03 §1). `seen` is its edited_at when the
 * form was opened: a form that was open longer than another correction does
 * not write over it. The database keeps the first wording, refuses what may
 * not be changed, and tells the people who are newly mentioned.
 */
export async function editMessage(input: {
  id: string;
  body: string;
  mentions: string[];
  seen: string | null;
}): Promise<MessageRow> {
  const change = db()
    .from("thread_messages")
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
    .select(MESSAGE_COLUMNS)
    .maybeSingle();
  if (error) fail(error, "Your message was not changed.");
  if (data) return data as MessageRow;
  const now = await messageById(input.id);
  // A save whose answer was lost, pressed again.
  if (now && !now.removed_at && now.body === input.body) return now;
  throw new ThreadsError(
    now?.removed_at
      ? "This message was removed meanwhile, so it was not changed."
      : now
        ? "This message was changed in another window since you opened it, so yours was not saved."
        : "Your message was not changed.",
    CHANGED,
  );
}

/** Takes one's own message back: "Message removed" stays, the audit log keeps the text (docs/03 §1). */
export async function removeMessage(id: string): Promise<MessageRow> {
  const { data, error } = await db()
    .from("thread_messages")
    .update({ removed_at: new Date().toISOString() })
    .eq("id", id)
    .is("removed_at", null)
    .select(MESSAGE_COLUMNS)
    .maybeSingle();
  if (error) fail(error, "Your message was not removed.");
  if (data) return data as MessageRow;
  const now = await messageById(id);
  if (!now?.removed_at)
    throw new ThreadsError("Your message was not removed. Try again.");
  return now;
}

async function messageById(id: string): Promise<MessageRow | null> {
  const { data, error } = await db()
    .from("thread_messages")
    .select(MESSAGE_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) fail(error, FALLBACK);
  return (data as MessageRow | null) ?? null;
}

/** The person's one reaction on a message; null takes it back. It tells nobody (docs/03 §2). */
export async function setReaction(
  messageId: string,
  personId: string,
  reaction: Reaction | null,
): Promise<void> {
  const change = () =>
    db()
      .from("message_reactions")
      .update({ emoji: reaction ?? "none" })
      .eq("message_id", messageId)
      .eq("person_id", personId)
      .select("message_id");
  const { data, error } = await change();
  if (error) fail(error, "Your reaction was not saved.");
  if (data.length > 0 || !reaction) return;
  const { error: added } = await db().from("message_reactions").insert({
    message_id: messageId,
    person_id: personId,
    emoji: reaction,
  });
  if (!added) return;
  // Another window of the person was first.
  const again = added.code === "23505" ? await change() : { error: added };
  if (again.error) fail(again.error, "Your reaction was not saved.");
}

/** Mutes replies on a remark for the person alone (docs/03 §6 Muting). */
export async function muteThread(
  threadId: string,
  personId: string,
  muted: boolean,
): Promise<void> {
  const { data, error } = await db()
    .from("thread_participants")
    .update({ muted })
    .eq("thread_id", threadId)
    .eq("person_id", personId)
    .select("thread_id");
  if (error || !data || data.length === 0) fail(error, FALLBACK);
}

/** A new remark and its first message in one transaction (public.start_thread, as the person). */
export async function startRemark(input: {
  key: ConversationKey;
  pageKey: string;
  type: ThreadType;
  body: string;
  assigneeId: string | null;
  dueAt: string | null;
  mentions: string[];
  high?: boolean;
}): Promise<string> {
  const { data, error } = await db().rpc("start_thread", {
    p_record_type: input.key.recordType,
    p_record_id: (input.key.recordType === "page"
      ? null
      : input.key.recordId) as string,
    p_page_key:
      input.key.recordType === "page"
        ? (input.key.pageKey ?? input.pageKey)
        : input.pageKey,
    p_anchor: input.key.anchor as string,
    p_type: input.type,
    p_body: input.body,
    p_assignee_id: input.assigneeId ?? undefined,
    p_due_at: input.dueAt ?? undefined,
    p_mentions: input.mentions.length > 0 ? input.mentions : undefined,
    p_priority: input.high ? "high" : undefined,
  });
  if (unanswered(error))
    throw new ThreadsError(
      "The server did not answer, so your remark may or may not have been started. Your text is still here. Before you send it again, close this window, open it again and look: sending it again could start a second one.",
    );
  if (error || typeof data !== "string")
    fail(error, "Your remark was not started.");
  return data;
}

export type StatusMove = "done_check" | "resolved" | "reopened" | "cancelled";

export async function moveThread(
  threadId: string,
  status: StatusMove,
): Promise<void> {
  const { data, error } = await db()
    .from("threads")
    .update({ status })
    .eq("id", threadId)
    .select("id");
  if (error || !data || data.length === 0) fail(error, FALLBACK);
}

export async function watchThread(
  threadId: string,
  personId: string,
): Promise<void> {
  const { error } = await db()
    .from("thread_participants")
    .insert({ thread_id: threadId, person_id: personId, role: "watcher" });
  if (error && error.code !== "23505") fail(error, FALLBACK);
}

/** Opening a chat marks it read: the person's own participant rows and notifications (mark_threads_read). */
export async function markRead(threadIds: readonly string[]): Promise<void> {
  if (threadIds.length === 0) return;
  // The database takes 200 at a time.
  for (const ids of inParts(threadIds, 200))
    await db().rpc("mark_threads_read", { p_thread_ids: ids });
}

/** Badge counts for many conversations in one call (thread_badges_for, N14). */
export async function fetchBadges(
  keys: readonly ConversationKey[],
): Promise<Map<string, BadgeCounts>> {
  const out = new Map<string, BadgeCounts>();
  if (keys.length === 0) return out;
  const { data, error } = await db().rpc("thread_badges_for", {
    p_keys: keys.slice(0, 500).map(badgeKey) as unknown as Json,
  });
  if (error)
    throw new ThreadsError(
      "Remark counts could not be loaded.",
      error.code ?? null,
    );
  for (const row of data ?? []) {
    out.set(keyId(keyOfBadgeRow(row)), {
      open: row.open_count,
      unread: row.unread_for_me,
      overdue: row.overdue,
      escalation: row.escalation,
    });
  }
  return out;
}

export interface Defaults {
  assigneeId: string | null;
  assigneeName: string | null;
  dueAt: string | null;
  canStart: boolean;
}

/** New remark defaults: owner, reply-by, and whether the person may start that type (thread_defaults). */
export async function loadDefaults(
  key: ConversationKey,
  pageKey: string,
  type: ThreadType,
): Promise<Defaults | null> {
  const { data, error } = await db().rpc("thread_defaults", {
    p_record_type: key.recordType,
    p_record_id: (key.recordType === "page" ? null : key.recordId) as string,
    p_page_key: key.recordType === "page" ? (key.pageKey ?? pageKey) : pageKey,
    p_anchor: key.anchor as string,
    p_type: type,
  });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) return null;
  return {
    assigneeId: row.assignee_id,
    assigneeName: row.assignee_name,
    dueAt: row.due_at,
    canStart: row.can_start,
  };
}

export interface MentionAnswer {
  id: string;
  name: string;
  canSee: boolean;
}

/** Which of these people can see the record (thread_mention_check, N13); at most 50. */
export async function mentionCheck(
  key: ConversationKey,
  pageKey: string,
  people: readonly string[],
): Promise<MentionAnswer[]> {
  if (people.length === 0) return [];
  const { data, error } = await db().rpc("thread_mention_check", {
    p_record_type: key.recordType,
    p_record_id: (key.recordType === "page" ? null : key.recordId) as string,
    // On a scorecard the KPI decides, not the page: HR reads none made of money (docs/04 §3 note 9).
    p_page_key:
      key.recordType === "page"
        ? (key.pageKey ?? pageKey)
        : key.recordType === "kpi"
          ? (key.anchor ?? pageKey)
          : pageKey,
    p_people: people.slice(0, 50) as string[],
  });
  if (error) throw new ThreadsError("Could not check who can see this record.");
  return (
    (data ?? []) as {
      person_id: string;
      display_name: string;
      can_see: boolean;
    }[]
  ).map((r) => ({ id: r.person_id, name: r.display_name, canSee: r.can_see }));
}

/** People whose name matches, for the @mention and owner pickers (the directory every signed-in person reads). */
export async function searchPeople(text: string): Promise<PersonInfo[]> {
  const q = text.replace(/[^\p{L}\p{N} .'-]/gu, "").trim();
  let query = db()
    .from("people")
    .select("id, display_name, full_name, role")
    .neq("employment_status", "exited")
    .order("full_name")
    .limit(8);
  if (q) query = query.or(`display_name.ilike.%${q}%,full_name.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) return [];
  return (data ?? []).map((p) => ({
    id: p.id,
    name: p.display_name || p.full_name,
    roleLabel: roleLabel(p.role as AppRole),
  }));
}

/** Uploads one file into the folder of a remark (07_threads Section K) or of a chat between people, and attaches it. */
export async function uploadAttachment(
  id: string,
  file: File,
  to: "thread" | "chat" = "thread",
): Promise<Attachment> {
  const checked = await checkUpload(file);
  if (!checked.ok) throw new ThreadsError(checked.reason);
  const path = uploadPath(id, crypto.randomUUID(), file.name, to);
  const supabase = db();
  const { error: upload } = await supabase.storage
    .from("attachments")
    .upload(path, file, { contentType: checked.mime, upsert: false });
  if (upload) throw new ThreadsError(`${file.name} could not be uploaded.`);
  const { error } = await supabase.from("attachments").insert({
    record_type: to,
    record_id: id,
    storage_path: path,
    name: file.name.slice(0, 200),
    size_bytes: file.size,
  });
  if (error) throw new ThreadsError(`${file.name} could not be attached.`);
  await confirmAttachment(file.name, path);
  return { name: file.name.slice(0, 200), path };
}

/**
 * The server reads the file's first bytes and confirms its type (P1-T07,
 * P1-T10 review L-2: the attachment-check edge function). Until it has, only
 * the uploader can read the file and no message can attach it. A file whose
 * bytes do not match its type is removed and the person is told why.
 */
async function confirmAttachment(fileName: string, path: string) {
  const { error } = await db().functions.invoke("attachment-check", {
    body: { path },
  });
  if (!error) return;
  const answer = await answerOf(error);
  if (answer.status === 422) {
    throw new ThreadsError(
      `${fileName}: ${answer.message ?? "its contents don't match its type, so it was not attached."}`,
      "type_mismatch",
    );
  }
  throw new ThreadsError(
    `${fileName} could not be checked, so it was not attached. Try again.`,
  );
}

/** The function's status and its own plain message (never other text). */
async function answerOf(
  error: unknown,
): Promise<{ status: number | null; message: string | null }> {
  const context = (error as { context?: unknown } | null)?.context;
  if (!(context instanceof Response)) return { status: null, message: null };
  try {
    const body = (await context.clone().json()) as { message?: unknown };
    const message =
      typeof body.message === "string" && body.message.length <= 200
        ? body.message
        : null;
    return { status: context.status, message };
  } catch {
    return { status: context.status, message: null };
  }
}

/** Remarks in the Remarks list and the Inbox, the newest activity first. */
export const LIST_LIMIT = 300;

export interface ListData {
  threads: ThreadRow[];
  /** There are more than LIST_LIMIT: the list says so. */
  cut: boolean;
  raised: Set<string>;
  latest: Map<string, MessageRow>;
  people: Map<string, PersonInfo>;
}

/** Which of these remarks the person raised: asked for exactly these, so none is missing. */
async function raisedBy(
  meId: string,
  threadIds: readonly string[],
): Promise<Set<string>> {
  const answers = await Promise.all(
    inParts(threadIds).map((ids) =>
      db()
        .from("thread_participants")
        .select("thread_id")
        .eq("person_id", meId)
        .eq("role", "raiser")
        .in("thread_id", ids),
    ),
  );
  if (answers.some((answer) => answer.error))
    fail(null, "Your remarks could not be loaded.");
  return new Set(
    answers.flatMap((answer) => (answer.data ?? []).map((p) => p.thread_id)),
  );
}

/** Every remark the person can read (RLS), newest first, for the Remarks list (N20). */
export async function loadRemarksList(meId: string): Promise<ListData> {
  // Each remark with its own newest message: a busy one never pushes out another's.
  const threads = await db()
    .from("threads")
    .select(`${THREAD_COLUMNS}, latest:thread_messages(${MESSAGE_COLUMNS})`)
    .order("last_message_at", { ascending: false, nullsFirst: false })
    .order("id")
    .limit(LIST_LIMIT + 1)
    .eq("latest.kind", "message")
    .order("created_at", { referencedTable: "latest", ascending: false })
    .limit(1, { referencedTable: "latest" });
  if (threads.error) fail(null, "Your remarks could not be loaded.");
  const found = (threads.data ?? []) as unknown as (ThreadRow & {
    latest: MessageRow[];
  })[];
  const latest = new Map<string, MessageRow>();
  const rows = found.slice(0, LIST_LIMIT).map(({ latest: newest, ...row }) => {
    if (newest[0]) latest.set(row.id, newest[0]);
    return row;
  });
  const raised = await raisedBy(
    meId,
    rows.map((t) => t.id),
  );
  const people = await peopleById([...latest.values()].map((m) => m.author_id));
  return {
    threads: rows,
    cut: found.length > LIST_LIMIT,
    raised,
    latest,
    people,
  };
}

/** How many remarks have an unread notification for the person (the top bar's Remarks count). */
export async function unreadRemarkCount(): Promise<number> {
  const found = await readAll<{ thread_id: string | null }>((from, to) =>
    db()
      .from("notifications")
      .select("thread_id")
      .is("read_at", null)
      .not("thread_id", "is", null)
      .order("id")
      .range(from, to),
  );
  return new Set(found?.rows.map((n) => n.thread_id)).size;
}

/** The manager's name, for "an escalation also tells their manager" (docs/03 §2). */
export async function managerName(personId: string): Promise<string | null> {
  const { data } = await db()
    .from("people")
    .select("manager_id")
    .eq("id", personId)
    .maybeSingle();
  if (!data?.manager_id) return null;
  const names = await peopleById([data.manager_id]);
  return names.get(data.manager_id)?.name ?? null;
}

/**
 * May the person see remarks on this page (public.can_see_page: the roles
 * whose docs/04 §3 modules include it)? The rail is hidden when not; the
 * database refuses page remarks either way.
 */
export async function canSeePage(pageKey: string): Promise<boolean> {
  const { data, error } = await db().rpc("can_see_page", {
    p_page_key: pageKey,
  });
  return !error && data === true;
}
