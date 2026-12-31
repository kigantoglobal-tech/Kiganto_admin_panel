/**
 * The Inbox's pure rules (docs/03 §4 Inbox page): rows, filters, counts,
 * search and the keys. Unit tested in inbox-model.test.ts.
 */
import type { PersonChatRow } from "@/components/chats/model";
import {
  type Conversation,
  type ConversationKey,
  conversationStatus,
  groupConversations,
  isOverdue,
  keyId,
  type MessageRow,
  OPEN_STATUSES,
  type ThreadRow,
  type ThreadStatus,
} from "@/components/threads/model";
import type { NotificationRow } from "./model";

export type InboxFilter =
  "all" | "unread" | "people" | "waiting" | "raised" | "overdue" | "kpis";

export const INBOX_FILTERS: readonly { id: InboxFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "unread", label: "Unread" },
  { id: "people", label: "People" },
  { id: "waiting", label: "Waiting for me" },
  { id: "raised", label: "I raised" },
  { id: "overdue", label: "Overdue" },
  { id: "kpis", label: "KPIs" },
];

export interface InboxRow {
  id: string;
  key: ConversationKey;
  label: string;
  conversation: Conversation;
  status: ThreadStatus;
  open: boolean;
  overdue: boolean;
  waiting: boolean;
  raised: boolean;
  unread: number;
  /** Unread notifications of this conversation (marking read, U). */
  unreadIds: string[];
  latest: MessageRow | null;
  lastAt: string;
}

/** One line of the list: the remarks on a record, or a chat between people (Q-51). */
export type ListRow = InboxRow | PersonChatRow;

export function isPersonChat(row: ListRow): row is PersonChatRow {
  return "chat" in row;
}

/**
 * One row per conversation (record), from the remarks the person can read and
 * their unread remark notifications.
 */
export function buildInboxRows(input: {
  threads: readonly ThreadRow[];
  raised: ReadonlySet<string>;
  latest: ReadonlyMap<string, MessageRow>;
  unreadByThread: ReadonlyMap<string, readonly NotificationRow[]>;
  meId: string;
  now?: Date;
}): InboxRow[] {
  const now = input.now ?? new Date();
  return groupConversations(input.threads).map((conversation) => {
    const threads = conversation.threads;
    const unreadRows = threads.flatMap((t) => [
      ...(input.unreadByThread.get(t.id) ?? []),
    ]);
    let latest: MessageRow | null = null;
    for (const t of threads) {
      const m = input.latest.get(t.id);
      if (m && (!latest || m.created_at > latest.created_at)) latest = m;
    }
    const raised = threads.some((t) => input.raised.has(t.id));
    return {
      id: keyId(conversation.key),
      key: conversation.key,
      label: conversation.label,
      conversation,
      status: conversationStatus(conversation),
      open: threads.some((t) => OPEN_STATUSES.includes(t.status)),
      overdue: threads.some((t) => isOverdue(t, now)),
      waiting: threads.some(
        (t) =>
          (t.assignee_id === input.meId &&
            (t.status === "open" || t.status === "reopened")) ||
          (input.raised.has(t.id) && t.status === "done_check"),
      ),
      raised,
      unread: unreadRows.length,
      unreadIds: unreadRows.map((r) => r.id),
      latest,
      lastAt:
        latest && latest.created_at > conversation.lastAt
          ? latest.created_at
          : conversation.lastAt,
    };
  });
}

/**
 * Unread first, then open before resolved (All keeps resolved below the open
 * ones), then newest. A chat between people is never resolved.
 */
export function sortInboxRows<R extends ListRow>(rows: readonly R[]): R[] {
  const open = (row: ListRow) => isPersonChat(row) || row.open;
  return [...rows].sort((a, b) => {
    if (a.unread > 0 !== b.unread > 0) return a.unread > 0 ? -1 : 1;
    if (open(a) !== open(b)) return open(a) ? -1 : 1;
    return b.lastAt.localeCompare(a.lastAt);
  });
}

export function passesInboxFilter(row: ListRow, filter: InboxFilter): boolean {
  // Nobody owes an answer in a chat between people: the other filters are the remarks'.
  if (isPersonChat(row))
    return (
      filter === "all" ||
      filter === "people" ||
      (filter === "unread" && row.unread > 0)
    );
  switch (filter) {
    case "all":
      return true;
    case "unread":
      return row.unread > 0;
    case "people":
      return false;
    case "waiting":
      return row.waiting;
    case "raised":
      return row.raised;
    case "overdue":
      return row.overdue;
    case "kpis":
      return row.key.recordType === "kpi";
  }
}

export function filterCounts(
  rows: readonly ListRow[],
): Record<InboxFilter, number> {
  const out = {
    all: 0,
    unread: 0,
    people: 0,
    waiting: 0,
    raised: 0,
    overdue: 0,
    kpis: 0,
  };
  for (const row of rows) {
    for (const f of INBOX_FILTERS)
      if (passesInboxFilter(row, f.id)) out[f.id] += 1;
  }
  return out;
}

/** Lower case, no accents, single spaces. */
export function normalise(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Does the row match the search? Record names, places and people's names are
 * matched here; message text is matched in the database (`messageHits`, the
 * ids of the remarks and chats whose messages contain the text, under RLS).
 */
export function matchesSearch(
  row: ListRow,
  query: string,
  context: {
    place: string;
    names: readonly string[];
    messageHits: ReadonlySet<string>;
  },
): boolean {
  const q = normalise(query);
  if (!q) return true;
  const person = isPersonChat(row);
  const ids = person
    ? [row.chat.id]
    : row.conversation.threads.map((t) => t.id);
  if (ids.some((id) => context.messageHits.has(id))) return true;
  const hay = normalise(
    [
      row.label,
      context.place,
      ...context.names,
      (person ? row.chat.last?.body : row.latest?.body) ?? "",
    ].join(" "),
  );
  return q.split(" ").every((word) => hay.includes(word));
}

/** The text for a PostgREST ilike, with % _ and \ taken literally. */
export function ilikePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/**
 * Should a key press be an Inbox shortcut? Not while typing (inputs, text
 * areas, selects, editable text), not with Ctrl, Alt or Meta, and not while a
 * window (dialog) is open over the page.
 */
export function isShortcutTarget(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  target: EventTarget | null;
  defaultPrevented?: boolean;
}): boolean {
  if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey)
    return false;
  const el = event.target as
    (HTMLElement & { isContentEditable?: boolean }) | null;
  if (!el || typeof el !== "object" || !("tagName" in el)) return true;
  const tag = String(el.tagName).toUpperCase();
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
  if (el.isContentEditable) return false;
  if (typeof el.closest === "function") {
    if (el.closest("[contenteditable=''],[contenteditable='true']"))
      return false;
    if (el.closest("[role='dialog'],[role='alertdialog'],[role='menu']"))
      return false;
  }
  return true;
}

/** The next index for J (+1) or K (-1), staying in the list. */
export function step(index: number, delta: 1 | -1, length: number): number {
  if (length === 0) return -1;
  if (index < 0) return delta === 1 ? 0 : length - 1;
  return Math.min(length - 1, Math.max(0, index + delta));
}
