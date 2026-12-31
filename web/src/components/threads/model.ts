/**
 * Threads UI: types and pure rules (P1-T10, docs/03 §1 to §3, docs/09 §1 and
 * §5). Nothing here talks to the database or the DOM, so all of it is unit
 * tested (model.test.ts). The database decides every right (G-04): what is
 * computed here only picks which buttons to show and what to say.
 */
import type { Database } from "@/types/database";
import { formatDate, formatTime, istDateKey } from "@/lib/format";

type Enums = Database["public"]["Enums"];
export type ThreadType = Enums["thread_type"];
export type ThreadStatus = Enums["thread_status"];
export type ParticipantRole = Enums["participant_role"];
export type AppRole = Enums["app_role"];

/** The remark types in the order of the composer's chips (Note first, preselected). */
export const THREAD_TYPES: readonly ThreadType[] = [
  "note",
  "instruction",
  "question",
  "feedback",
  "decision",
  "escalation",
];

/** Roles that may start a remark with an owner and a reply-by (threads.raiser_roles(), docs/03 §2). */
export const RAISER_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "team_lead",
  "account_manager",
  "hr",
];

export function canRaiseTyped(role: AppRole): boolean {
  return RAISER_ROLES.includes(role);
}

/** Statuses in which a remark still counts as open (badges, "Open" filter). */
export const OPEN_STATUSES: readonly ThreadStatus[] = [
  "open",
  "answered",
  "done_check",
  "reopened",
];

/**
 * Which conversation a chat shows (docs/03 §2 "One conversation"):
 * - a record: every remark on it (anchor null) or on one element (anchor set);
 * - a KPI tile: record_type 'kpi', the scorecard owner and `kpi:<code>`;
 * - a page: record_type 'page', no record id, the page key.
 */
export interface ConversationKey {
  recordType: string;
  recordId: string | null;
  pageKey: string | null;
  anchor: string | null;
}

/** One string per conversation: map keys, draft keys and `data-remark-anchor` values. */
export function keyId(key: ConversationKey): string {
  return [
    key.recordType,
    key.recordId ?? "",
    key.recordType === "page" ? (key.pageKey ?? "") : "",
    key.anchor ?? "",
  ].join("|");
}

export function sameKey(a: ConversationKey, b: ConversationKey): boolean {
  return keyId(a) === keyId(b);
}

/** The JSON key public.thread_badges_for expects. */
export function badgeKey(key: ConversationKey): {
  record_type: string;
  record_id: string | null;
  anchor: string | null;
  page_key: string | null;
} {
  return {
    record_type: key.recordType,
    record_id: key.recordType === "page" ? null : key.recordId,
    anchor: key.anchor,
    page_key: key.recordType === "page" ? key.pageKey : null,
  };
}

/** The badge row back from thread_badges_for, as a key. */
export function keyOfBadgeRow(row: {
  record_type: string;
  record_id: string | null;
  anchor: string | null;
  page_key: string | null;
}): ConversationKey {
  return {
    recordType: row.record_type,
    recordId: row.record_type === "page" ? null : row.record_id,
    pageKey: row.record_type === "page" ? row.page_key : null,
    anchor: row.anchor,
  };
}

export interface ThreadRow {
  id: string;
  record_type: string;
  record_id: string | null;
  page_key: string;
  anchor: string | null;
  record_label: string;
  type: ThreadType;
  status: ThreadStatus;
  assignee_id: string | null;
  due_at: string | null;
  priority: Enums["priority"] | null;
  created_at: string;
  last_message_at: string | null;
}

export const THREAD_COLUMNS =
  "id, record_type, record_id, page_key, anchor, record_label, type, status, assignee_id, due_at, priority, created_at, last_message_at";

export interface Attachment {
  name: string;
  path?: string;
  url?: string;
}

export interface MessageRow {
  id: string;
  thread_id: string;
  author_id: string;
  body: string;
  kind: Enums["message_kind"];
  mentions: string[] | null;
  attachments: unknown;
  created_at: string;
  removed_at: string | null;
  /** Tells which of the messages on the screen were edited or removed since. */
  updated_at?: string;
  /** When it was corrected last, and what it said first (docs/03 §1). */
  edited_at?: string | null;
  original_body?: string | null;
}

export const MESSAGE_COLUMNS =
  "id, thread_id, author_id, body, kind, mentions, attachments, created_at, removed_at, updated_at, edited_at, original_body";

/**
 * Participants as the chat needs them: who and in what role. Read receipts
 * (`last_read_at`) and `muted` of other people are never selected or shown
 * (P1-T09 security I-5).
 */
export interface ParticipantRow {
  thread_id: string;
  person_id: string;
  role: ParticipantRole;
}

export const PARTICIPANT_COLUMNS = "thread_id, person_id, role";

export interface PersonInfo {
  id: string;
  name: string;
  roleLabel: string;
}

/** The conversation a remark belongs to (deep links, the Remarks list). */
export function conversationOf(thread: {
  record_type: string;
  record_id: string | null;
  page_key: string;
  anchor: string | null;
}): ConversationKey {
  if (thread.record_type === "page") {
    return {
      recordType: "page",
      recordId: null,
      pageKey: thread.page_key,
      anchor: null,
    };
  }
  if (thread.record_type === "kpi") {
    return {
      recordType: "kpi",
      recordId: thread.record_id,
      pageKey: null,
      anchor: thread.anchor,
    };
  }
  return {
    recordType: thread.record_type,
    recordId: thread.record_id,
    pageKey: null,
    anchor: null,
  };
}

/** Does this remark belong to this conversation? */
export function inConversation(
  thread: Pick<ThreadRow, "record_type" | "record_id" | "page_key" | "anchor">,
  key: ConversationKey,
): boolean {
  if (thread.record_type !== key.recordType) return false;
  if (key.recordType === "page") {
    return thread.record_id === null && thread.page_key === key.pageKey;
  }
  if (thread.record_id !== key.recordId) return false;
  return key.anchor === null || thread.anchor === key.anchor;
}

/** Pages that hold page remarks (threads.pages()): label and where Go to page leads. */
export const PAGES: Readonly<Record<string, { label: string; href: string }>> =
  {
    ads: { label: "Ads", href: "/agency/ads" },
    content: { label: "Content calendar", href: "/agency/content" },
    seo: { label: "SEO", href: "/agency/seo" },
    creators: { label: "Creators", href: "/agency/influencers" },
    studio: { label: "Kiganto Studio", href: "/studio" },
    ai: { label: "Kiganto AI", href: "/ai" },
    tech: { label: "Kiganto Tech", href: "/tech" },
    sales: { label: "Sales pipeline", href: "/sales" },
    people: { label: "People", href: "/people" },
    performance: { label: "Performance", href: "/kpis" },
    hiring: { label: "Hiring", href: "/hiring" },
    tasks: { label: "Tasks", href: "/tasks" },
    updates: { label: "Updates", href: "/updates" },
    calendar: { label: "Calendar", href: "/calendar" },
    brands: { label: "Brands", href: "/brands" },
    // The home of the Founder and the Business Head, and only theirs.
    reviews: { label: "Overview", href: "/" },
    decisions: { label: "Reviews and decisions", href: "/decisions" },
    depts: { label: "Departments", href: "/departments" },
    projects: { label: "Projects", href: "/projects" },
  };

const RECORD_NOUNS: Readonly<Record<string, string>> = {
  brand: "brand",
  task: "task",
  opportunity: "lead",
  invoice: "invoice",
  ad_account: "ad account",
  content_item: "content item",
  studio_item: "studio item",
  project: "project",
  meeting: "meeting",
  client_report: "client report",
  person: "person",
  kpi: "KPI",
  alert: "alert",
  page: "page",
  daily_update: "daily update",
  department_summary: "weekly summary",
};

/** "Go to brand", "Go to KPI", "Go to page" (docs/03 §2 Go to). */
export function goToLabel(recordType: string): string {
  return `Go to ${RECORD_NOUNS[recordType] ?? "record"}`;
}

/** The person's name in a KPI label "<KPI name> · <person>". */
export function kpiOwnerName(label: string): string | null {
  const at = label.lastIndexOf(" · ");
  return at === -1 ? null : label.slice(at + 3);
}

/** Where a conversation lives, e.g. "KPI on Jai T.'s scorecard · Performance". */
export function placeOf(key: ConversationKey, label: string): string {
  switch (key.recordType) {
    case "kpi": {
      const owner = kpiOwnerName(label);
      return owner
        ? `KPI on ${owner}'s scorecard · Performance`
        : "KPI · Performance";
    }
    case "page":
      return `Page · ${PAGES[key.pageKey ?? ""]?.label ?? "Page"}`;
    case "brand":
      return "Brand · Brands";
    case "task":
      return "Task · Tasks";
    case "opportunity":
      return "Lead · Sales";
    case "person":
      return "Person · People";
    case "daily_update":
      return "Daily update · Updates";
    case "department_summary":
      return "Weekly summary · Updates";
    default: {
      const noun = RECORD_NOUNS[key.recordType] ?? "Record";
      return noun.charAt(0).toUpperCase() + noun.slice(1);
    }
  }
}

/** What the address of a record needs besides its id (data.ts recordRef). */
export interface RecordRef {
  /** A brand's slug. */
  slug?: string | null;
  /** A deal's or a project's code. */
  code?: string | null;
  /** The campaign of a creator in a campaign. */
  campaign?: string | null;
}

/** Rows that are no remark record type but have a page of their own: by the kind in the anchor. */
const ROW_PAGES: Readonly<Record<string, (id: string) => string>> = {
  handoff: (id) => `/handoffs/${id}`,
  blocker: (id) => `/blockers/${id}`,
  decision: (id) => `/decisions/${id}`,
  seo_site: (id) => `/agency/seo/sites/${id}`,
  seo_issue: (id) => `/agency/seo/issues/${id}`,
  seo_keyword: (id) => `/agency/seo/keywords/${id}`,
  influencer_campaign: (id) => `/agency/influencers/campaigns/${id}`,
  creator: (id) => `/agency/influencers/creators/${id}`,
};

/** An anchor "<kind>:<id>" in its two parts. */
function rowOf(anchor: string | null): { kind: string; id: string } | null {
  const row = /^([a-z_]+):([0-9a-f-]{36})$/i.exec(anchor ?? "");
  return row ? { kind: row[1], id: row[2] } : null;
}

/**
 * Where Go to leads, from what the remark row holds: the page of the row the
 * remark is anchored to, else of its record. A task's key is the first part of
 * its label ("KG-1001 · Title"); brands, deals and projects are addressed by
 * what `ref` holds.
 */
export function goToHref(
  key: ConversationKey,
  label: string,
  ref: RecordRef = {},
): string {
  const at = rowOf(key.anchor);
  const page = at && ROW_PAGES[at.kind];
  if (page) return page(at.id);
  switch (key.recordType) {
    case "brand": {
      if (at?.kind === "campaign_creator" && ref.campaign)
        return `/agency/influencers/campaigns/${ref.campaign}/creators/${at.id}`;
      const slug = ref.slug;
      if (slug && at?.kind === "sow_item")
        return `/brands/${encodeURIComponent(slug)}?line=${at.id}`;
      if (slug && at?.kind === "client_issue")
        return `/brands/${encodeURIComponent(slug)}?issue=${at.id}`;
      // P3-T10: rows of a brand that are on a tab of their own.
      const row = /^(competitor|recommendation|budget_plan):/.exec(
        key.anchor ?? "",
      );
      const tab = row
        ? `?tab=${row[1] === "budget_plan" ? "budget" : "competitors"}`
        : "";
      return slug ? `/brands/${encodeURIComponent(slug)}${tab}` : "/brands";
    }
    case "task": {
      const taskKey = label.split(" · ")[0];
      return /^[A-Z]+-\d+$/.test(taskKey) ? `/tasks/${taskKey}` : "/tasks";
    }
    case "kpi":
      return key.recordId ? `/kpis?person=${key.recordId}` : "/kpis";
    case "page":
      return PAGES[key.pageKey ?? ""]?.href ?? "/";
    case "person":
      return key.recordId ? `/people/${key.recordId}` : "/people";
    case "opportunity": {
      if (!ref.code) return "/sales";
      const part =
        at?.kind === "sow_item"
          ? "#sow"
          : at?.kind === "onboarding_item"
            ? "#onboarding"
            : "";
      return `/sales/${encodeURIComponent(ref.code)}${part}`;
    }
    case "invoice":
      return key.recordId ? `/billing/${key.recordId}` : "/billing";
    // P3-T04: its page also has its campaigns and change log entries (row:<id>).
    case "ad_account":
      return key.recordId ? `/agency/ads/${key.recordId}` : "/agency/ads";
    case "content_item":
      return key.recordId
        ? `/agency/content/${key.recordId}`
        : "/agency/content";
    case "studio_item":
      return key.recordId ? `/studio/${key.recordId}` : "/studio";
    case "client_report":
      return key.recordId ? `/reports/${key.recordId}` : "/reports";
    case "project": {
      // P4-T08: a remark on a project's defect, release, incident or
      // evaluation is anchored to that row, which has its own page.
      const row =
        /^(defect|release|incident|evaluation):([0-9a-f-]{36})$/i.exec(
          key.anchor ?? "",
        );
      if (row) return `/tech/${row[1]}s/${row[2]}`;
      return ref.code
        ? `/projects/${encodeURIComponent(ref.code)}`
        : "/projects";
    }
    case "meeting":
      return key.recordId ? `/calendar/${key.recordId}` : "/calendar";
    // An alert opens over the page the person is on; from a remark on it, over the Inbox.
    case "alert":
      return key.recordId ? `/inbox?alert=${key.recordId}` : "/inbox";
    // P1-T15: an update's own remark leads to that update on /updates.
    case "daily_update":
      return key.recordId ? `/updates?update=${key.recordId}` : "/updates";
    case "department_summary":
      return key.recordId
        ? `/updates/weekly?summary=${key.recordId}`
        : "/updates/weekly";
    default:
      return "/";
  }
}

/** The element Go to and deep links outline: the anchor's own element first, then the record's. */
export function outlineTargets(thread: {
  record_type: string;
  record_id: string | null;
  page_key: string;
  anchor: string | null;
}): string[] {
  const own = keyId({
    recordType: thread.record_type,
    recordId: thread.record_type === "page" ? null : thread.record_id,
    pageKey: thread.record_type === "page" ? thread.page_key : null,
    anchor: thread.anchor,
  });
  const record = keyId(conversationOf({ ...thread, anchor: null }));
  return own === record ? [own] : [own, record];
}

// ---------------------------------------------------------------------------
// Badges
// ---------------------------------------------------------------------------

export interface BadgeCounts {
  open: number;
  unread: number;
  overdue: boolean;
  escalation: boolean;
}

export const NO_BADGE: BadgeCounts = {
  open: 0,
  unread: 0,
  overdue: false,
  escalation: false,
};

export type BadgeTone = "hidden" | "plain" | "unread" | "alert";

/** docs/03 §2 badge states: hidden, a count, red when unread, "!" when overdue or an escalation. */
export function badgeTone(counts: BadgeCounts): BadgeTone {
  if (counts.overdue || counts.escalation) return "alert";
  if (counts.unread > 0) return "unread";
  if (counts.open > 0) return "plain";
  return "hidden";
}

/** "3 open remarks, 1 unread, 1 overdue, on Demo Foods": starts with the visible count (WCAG 2.5.3). */
export function badgeName(counts: BadgeCounts, label: string): string {
  if (counts.open === 0 && counts.unread === 0) return `Remarks on ${label}`;
  const parts = [`${counts.open} open remark${counts.open === 1 ? "" : "s"}`];
  if (counts.unread > 0) parts.push(`${counts.unread} unread`);
  if (counts.overdue) parts.push("overdue");
  if (counts.escalation) parts.push("escalation");
  return `${parts.join(", ")}, on ${label}`;
}

// ---------------------------------------------------------------------------
// The chat timeline
// ---------------------------------------------------------------------------

export type TimelineItem =
  | { kind: "day"; id: string; label: string }
  | {
      kind: "system";
      id: string;
      text: string;
      time: string;
      /** P1-T16: a promoted_task or promoted_decision line links the record it made. */
      link?: { name: string; url: string };
    }
  | {
      kind: "message";
      id: string;
      message: MessageRow;
      thread: ThreadRow;
      own: boolean;
      /** First bubble of a run by the same author: shows the avatar, name and role. */
      startsRun: boolean;
      /** The remark's first message: shows its status, type, owner and reply-by. */
      opening: boolean;
      /** A reply to an older remark than the one just above: a one-line quote of its first message. */
      quote: string | null;
    };

/** "Today", "Yesterday" or "Wed 24 Dec" (IST). */
export function dayLabel(iso: string, now: Date = new Date()): string {
  const day = istDateKey(iso);
  if (day === istDateKey(now)) return "Today";
  if (day === istDateKey(new Date(now.getTime() - 86_400_000))) {
    return "Yesterday";
  }
  return formatDate(iso, { now });
}

export function clip(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max - 1)}…`;
}

/**
 * Every message of every remark in the conversation, in time order, with day
 * separators (docs/03 §2, N18). Own messages are marked for the right side.
 */
export function buildTimeline(
  threads: readonly ThreadRow[],
  messages: readonly MessageRow[],
  meId: string,
  now: Date = new Date(),
  /** thread id -> raiser: the opening message is the raiser's (P1-T09 round 2). */
  raiserOf?: ReadonlyMap<string, string>,
  /**
   * The time of the first message that was loaded, when there are older ones:
   * the opening message of a remark from before it is not here, so none of its
   * later messages may pass for it.
   */
  loadedFrom: string | null = null,
): TimelineItem[] {
  const byId = new Map(threads.map((t) => [t.id, t]));
  const sorted = [...messages]
    .filter((m) => byId.has(m.thread_id))
    .sort(
      (a, b) =>
        a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id),
    );
  const firstOf = new Map<string, MessageRow>();
  for (const m of sorted) {
    if (loadedFrom && byId.get(m.thread_id)!.created_at < loadedFrom) continue;
    const raiser = raiserOf?.get(m.thread_id);
    if (
      m.kind === "message" &&
      !firstOf.has(m.thread_id) &&
      (!raiser || m.author_id === raiser)
    ) {
      firstOf.set(m.thread_id, m);
    }
  }
  const items: TimelineItem[] = [];
  let lastDay = "";
  let lastAuthor: string | null = null;
  let lastThread: string | null = null;
  for (const m of sorted) {
    const day = istDateKey(m.created_at);
    if (day !== lastDay) {
      items.push({
        kind: "day",
        id: `day-${day}`,
        label: dayLabel(m.created_at, now),
      });
      lastDay = day;
      lastAuthor = null;
    }
    const thread = byId.get(m.thread_id)!;
    if (m.kind === "system") {
      const link = systemLinkOf(m.attachments);
      items.push({
        kind: "system",
        id: m.id,
        text: m.body,
        time: formatTime(m.created_at),
        ...(link ? { link } : {}),
      });
      lastAuthor = null;
      continue;
    }
    const opening = firstOf.get(m.thread_id)?.id === m.id;
    const first = firstOf.get(m.thread_id);
    const quote =
      !opening && lastThread !== null && lastThread !== m.thread_id
        ? first
          ? clip(first.removed_at ? "Message removed" : first.body)
          : loadedFrom
            ? `A remark from ${dayLabel(thread.created_at, now)}`
            : null
        : null;
    items.push({
      kind: "message",
      id: m.id,
      message: m,
      thread,
      own: m.author_id === meId,
      startsRun: m.author_id !== lastAuthor || opening || quote !== null,
      opening,
      quote,
    });
    lastAuthor = m.author_id;
    lastThread = m.thread_id;
  }
  return items;
}

/**
 * The remark the composer replies to: the newest open one the person is in,
 * else the newest open one, else the newest (docs/03 §2 Replying).
 */
export function defaultReplyTarget(
  threads: readonly ThreadRow[],
  participants: readonly ParticipantRow[],
  meId: string,
): ThreadRow | null {
  const newest = [...threads].sort((a, b) =>
    (b.last_message_at ?? b.created_at).localeCompare(
      a.last_message_at ?? a.created_at,
    ),
  );
  const mine = new Set(
    participants.filter((p) => p.person_id === meId).map((p) => p.thread_id),
  );
  const open = newest.filter((t) => OPEN_STATUSES.includes(t.status));
  return open.find((t) => mine.has(t.id)) ?? open[0] ?? newest[0] ?? null;
}

/**
 * Who a reply tells (threads.after_message_insert): on a typed remark the
 * raiser, the owner and watchers; on a note nobody but mentions. Mute state is
 * not known here on purpose (it is not shown to others), so this names
 * everyone who would be told unless they muted the remark.
 */
export function replyRecipients(
  thread: Pick<ThreadRow, "id" | "type">,
  participants: readonly ParticipantRow[],
  meId: string,
  mentions: readonly string[] = [],
): string[] {
  const told = new Set<string>(mentions.filter((id) => id !== meId));
  if (thread.type !== "note") {
    for (const p of participants) {
      if (p.thread_id === thread.id && p.person_id !== meId) {
        if (p.role !== "mentioned") told.add(p.person_id);
      }
    }
  }
  return [...told];
}

/** "Isha T. and Jai T. are told when you send." */
export function toldLine(names: readonly string[]): string {
  if (names.length === 0)
    return "Nobody is told: notes tell only the people you mention.";
  return `${joinNames(names)} ${names.length === 1 ? "is" : "are"} told when you send.`;
}

export function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

const TYPE_PHRASE: Readonly<Record<ThreadType, string>> = {
  instruction: "an instruction",
  question: "a question",
  feedback: "feedback",
  decision: "a decision",
  escalation: "an escalation",
  note: "a note",
};

/**
 * The notification line the owner will get (threads.after_message_insert),
 * shown live in the new-remark composer (docs/03 §2 Page remarks, N21).
 */
export function notificationPreview(
  type: ThreadType,
  actorName: string,
  recordLabel: string,
): string | null {
  if (type === "note") return null;
  if (type === "escalation") {
    return `${actorName} raised an escalation to you on ${recordLabel}`;
  }
  return `${actorName} assigned you ${TYPE_PHRASE[type]} on ${recordLabel}`;
}

/** "to Jai T. · reply by Wed 24 Dec, 7:30 pm" on a remark's first bubble. */
export function remarkHeadline(
  thread: Pick<ThreadRow, "type" | "due_at">,
  ownerName: string | null,
): string | null {
  if (thread.type === "note") return null;
  const to = ownerName ? `to ${ownerName}` : "no owner";
  return thread.due_at
    ? `${to} · reply by ${formatDate(thread.due_at)}, ${formatTime(thread.due_at)}`
    : to;
}

/** Is the remark past its reply-by while open or reopened (docs/03 §1 Overdue)? */
export function isOverdue(
  thread: Pick<ThreadRow, "type" | "status" | "due_at">,
  now: Date = new Date(),
): boolean {
  return (
    thread.type !== "note" &&
    (thread.status === "open" || thread.status === "reopened") &&
    thread.due_at !== null &&
    new Date(thread.due_at).getTime() < now.getTime()
  );
}

// ---------------------------------------------------------------------------
// Rights shown as buttons (thread_rights from the database, narrowed to the
// P1-T09 round 2 rules so nothing needs rework when they land)
// ---------------------------------------------------------------------------

export interface DbRights {
  is_raiser: boolean;
  is_assignee: boolean;
  is_participant: boolean;
  can_reply: boolean;
  can_mark_done: boolean;
  can_resolve: boolean;
  can_reopen: boolean;
  can_cancel: boolean;
  can_reassign: boolean;
  can_watch: boolean;
}

export interface Actions {
  reply: boolean;
  markDone: boolean;
  resolve: boolean;
  reopen: boolean;
  notDone: boolean;
  cancel: boolean;
  watch: boolean;
}

/**
 * The buttons for one remark, as the database's thread_rights says
 * (docs/03 §1): anyone in the thread may reopen a resolved remark, and the
 * raiser may resolve a reopened one again (P1-T09 round 2, through
 * can_resolve). "Not done" is the raiser's reopen while a remark waits for
 * their check.
 */
export function actionsFor(
  thread: Pick<ThreadRow, "id" | "status" | "type">,
  rights: DbRights | null,
): Actions {
  const none: Actions = {
    reply: false,
    markDone: false,
    resolve: false,
    reopen: false,
    notDone: false,
    cancel: false,
    watch: false,
  };
  if (!rights) return none;
  const resolvedNow = thread.status === "resolved";
  return {
    reply: rights.can_reply,
    markDone: rights.can_mark_done,
    // reopened -> resolved by the raiser arrives with round 2 through
    // thread_rights itself, so the button follows can_resolve.
    resolve: rights.can_resolve,
    reopen: resolvedNow && rights.can_reopen,
    notDone:
      thread.status === "done_check" && rights.can_reopen && rights.is_raiser,
    cancel: rights.can_cancel,
    watch: rights.can_watch,
  };
}

// ---------------------------------------------------------------------------
// Correcting and removing a message, reactions (docs/03 §1, §2)
// ---------------------------------------------------------------------------

type MessageItem = Extract<TimelineItem, { kind: "message" }>;

/**
 * May the person correct this message of theirs? "yes", "no" (not theirs,
 * removed, or the remark is closed: no button), or the reason why its wording
 * stays. The database decides (private.guard_message_edit).
 */
export function editRule(
  item: Pick<MessageItem, "message" | "thread" | "own" | "opening">,
  messages: readonly MessageRow[],
): "yes" | "no" | { why: string } {
  const { message, thread, own, opening } = item;
  if (!own || message.removed_at || !OPEN_STATUSES.includes(thread.status))
    return "no";
  const others = messages.filter((m) => m.thread_id === thread.id);
  if (
    opening &&
    thread.type !== "note" &&
    (thread.status !== "open" ||
      others.some((m) =>
        m.kind === "message"
          ? m.author_id !== message.author_id && !m.removed_at
          : false,
      ))
  )
    return {
      why: "Somebody has already answered this, so its wording stays. Write a new message instead.",
    };
  if (others.some((m) => m.kind === "system" && madeFrom(m) === message.id))
    return {
      why: "A task or decision was made from this message, so its wording stays. Write a new message instead.",
    };
  return "yes";
}

/** The message a "made task KG-12 from a message" line is about. */
function madeFrom(line: MessageRow): string | null {
  const first: unknown = Array.isArray(line.attachments)
    ? line.attachments[0]
    : null;
  if (!first || typeof first !== "object") return null;
  const { message_id } = first as Record<string, unknown>;
  return typeof message_id === "string" ? message_id : null;
}

/** What an open remark asks for is not taken away: the remark is cancelled or resolved first. */
export function removeRule(
  item: Pick<MessageItem, "message" | "thread" | "own" | "opening">,
): "yes" | "no" | { why: string } {
  const { message, thread, own, opening } = item;
  if (!own || message.removed_at) return "no";
  if (
    opening &&
    thread.type !== "note" &&
    OPEN_STATUSES.includes(thread.status)
  )
    return {
      why: "This message is what the remark asks for. Cancel or resolve the remark first, then remove it.",
    };
  return "yes";
}

export type Reaction = "ack" | "thumbs_up" | "eyes";

/** The fixed set (spec message_reactions.emoji), in the order it is offered. */
export const REACTIONS: readonly { id: Reaction; label: string }[] = [
  { id: "ack", label: "Acknowledged" },
  { id: "thumbs_up", label: "Thumbs up" },
  { id: "eyes", label: "Looking" },
];

export interface ReactionRow {
  message_id: string;
  person_id: string;
  emoji: string;
}

export interface ReactionGroup {
  id: Reaction;
  label: string;
  mine: boolean;
  /** Who reacted so, "You" first. */
  names: string[];
}

/** The reactions on each message, by kind, with the names of the people. */
export function reactionsByMessage(
  rows: readonly ReactionRow[],
  people: ReadonlyMap<string, PersonInfo>,
  meId: string,
): Map<string, ReactionGroup[]> {
  const out = new Map<string, ReactionGroup[]>();
  for (const { id, label } of REACTIONS) {
    for (const row of rows) {
      if (row.emoji !== id) continue;
      const groups = out.get(row.message_id) ?? [];
      if (groups.length === 0) out.set(row.message_id, groups);
      let group = groups.find((g) => g.id === id);
      if (!group) groups.push((group = { id, label, mine: false, names: [] }));
      if (row.person_id === meId) {
        group.mine = true;
        group.names.unshift("You");
      } else group.names.push(people.get(row.person_id)?.name ?? "Someone");
    }
  }
  return out;
}

/** The same rows after the person's own choice; null takes it back. One reaction for each person. */
export function withReaction(
  rows: readonly ReactionRow[],
  messageId: string,
  personId: string,
  reaction: Reaction | null,
): ReactionRow[] {
  const rest = rows.filter(
    (r) => r.message_id !== messageId || r.person_id !== personId,
  );
  return reaction
    ? [...rest, { message_id: messageId, person_id: personId, emoji: reaction }]
    : rest;
}

/** Is Mute offered? Notes tell nobody, and who is not in the remark hears nothing. */
export function canMute(
  thread: Pick<ThreadRow, "type" | "status">,
  rights: DbRights | null,
): boolean {
  return (
    thread.type !== "note" &&
    OPEN_STATUSES.includes(thread.status) &&
    rights?.is_participant === true
  );
}

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------

/** The "@word" being typed at the caret, for the mention popover, or null. */
export function mentionQueryAt(
  text: string,
  caret: number,
): {
  query: string;
  start: number;
} | null {
  const before = text.slice(0, caret);
  const match = /(^|\s)@([^\s@]{0,30})$/.exec(before);
  if (!match) return null;
  return { query: match[2], start: before.length - match[2].length - 1 };
}

/** Keeps only the mentions whose "@Name" is still in the text. */
export function mentionsInBody(
  body: string,
  picked: ReadonlyMap<string, string>,
): string[] {
  const ids: string[] = [];
  for (const [id, name] of picked) {
    if (body.includes(`@${name}`)) ids.push(id);
  }
  return ids;
}

/** "Kavya T. can't see this record", the composer's reason for a refused mention (N13). */
export function cannotSeeLine(name: string): string {
  return `${name} can't see this record`;
}

// ---------------------------------------------------------------------------
// Remarks list
// ---------------------------------------------------------------------------

export type ListFilter = "all" | "waiting" | "raised" | "kpis" | "open";

export const LIST_FILTERS: readonly { id: ListFilter; label: string }[] = [
  { id: "all", label: "All" },
  { id: "waiting", label: "Waiting for me" },
  { id: "raised", label: "I raised" },
  { id: "kpis", label: "KPIs" },
  { id: "open", label: "Open" },
];

export interface Conversation {
  key: ConversationKey;
  label: string;
  threads: ThreadRow[];
  lastAt: string;
}

/** Remarks grouped into conversations, newest first (docs/03 §2 Remarks list). */
export function groupConversations(
  threads: readonly ThreadRow[],
): Conversation[] {
  const map = new Map<string, Conversation>();
  for (const t of threads) {
    const key = conversationOf(t);
    const id = keyId(key);
    const at = t.last_message_at ?? t.created_at;
    const found = map.get(id);
    if (found) {
      found.threads.push(t);
      if (at > found.lastAt) {
        found.lastAt = at;
        found.label = t.record_label;
      }
    } else {
      map.set(id, { key, label: t.record_label, threads: [t], lastAt: at });
    }
  }
  return [...map.values()].sort((a, b) => b.lastAt.localeCompare(a.lastAt));
}

/** Does a conversation pass a filter? `raised` holds the remarks the person raised. */
export function passesFilter(
  conversation: Conversation,
  filter: ListFilter,
  meId: string,
  raised: ReadonlySet<string>,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "kpis":
      return conversation.key.recordType === "kpi";
    case "open":
      return conversation.threads.some((t) => OPEN_STATUSES.includes(t.status));
    case "raised":
      return conversation.threads.some((t) => raised.has(t.id));
    case "waiting":
      return conversation.threads.some(
        (t) =>
          (t.assignee_id === meId &&
            (t.status === "open" || t.status === "reopened")) ||
          (raised.has(t.id) && t.status === "done_check"),
      );
  }
}

/** The status shown on a list row: the most pressing open one, else the newest. */
export function conversationStatus(conversation: Conversation): ThreadStatus {
  const order: ThreadStatus[] = [
    "reopened",
    "open",
    "done_check",
    "answered",
    "resolved",
    "cancelled",
  ];
  for (const status of order) {
    if (conversation.threads.some((t) => t.status === status)) return status;
  }
  return "open";
}

// ---------------------------------------------------------------------------
// Dock
// ---------------------------------------------------------------------------

/** Up to 3 chats fit in the dock (docs/03 §2 Pin, N15). */
export const DOCK_LIMIT = 3;

export type DockResult<T> =
  { ok: true; items: T[] } | { ok: false; reason: "full"; items: T[] };

/** Adds a chat to the dock; a 4th asks the person to close one first. */
export function addToDock<T extends { key: ConversationKey }>(
  items: readonly T[],
  item: T,
): DockResult<T> {
  if (items.some((i) => sameKey(i.key, item.key))) {
    return { ok: true, items: [...items] };
  }
  if (items.length >= DOCK_LIMIT) {
    return { ok: false, reason: "full", items: [...items] };
  }
  return { ok: true, items: [...items, item] };
}

// ---------------------------------------------------------------------------
// Attachments
// ---------------------------------------------------------------------------

/** Message attachments as the database stores them ({name, path} or {name, url}), anything else dropped. */
export function attachmentsOf(value: unknown): Attachment[] {
  if (!Array.isArray(value)) return [];
  const out: Attachment[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const { name, path, url } = item as Record<string, unknown>;
    if (typeof name !== "string") continue;
    if (typeof path === "string") out.push({ name, path });
    else if (typeof url === "string" && /^https:\/\//i.test(url)) {
      out.push({ name, url });
    }
  }
  return out.slice(0, 3);
}

/**
 * The record a system line links to (P1-T16 promote_thread writes
 * [{name, url}] with an in-app path): only paths inside the app, never a
 * full URL, so a system line can never send anyone off-site.
 */
export function systemLinkOf(
  value: unknown,
): { name: string; url: string } | null {
  if (!Array.isArray(value)) return null;
  const first: unknown = value[0];
  if (!first || typeof first !== "object") return null;
  const { name, url } = first as Record<string, unknown>;
  if (typeof name !== "string" || typeof url !== "string") return null;
  if (!/^\/(tasks|decisions)\/[A-Za-z0-9-]{1,64}$/.test(url)) return null;
  return { name: name.slice(0, 40), url };
}

/** Soft limit and counter (docs/03 §2 Short messages). */
export const COUNTER_FROM = 500;
export const SOFT_LIMIT = 1000;
export const HARD_LIMIT = 4000;

/** Initials for an avatar. */
export function initials(name: string): string {
  const words = name.replace(/\./g, "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
}
