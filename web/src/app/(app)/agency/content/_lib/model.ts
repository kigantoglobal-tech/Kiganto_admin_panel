import type { AppRole, EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * Rules of the content calendar with no reads in them (docs/02 F11). The database decides
 * (20261226180000_33_content.sql); this only chooses what is offered (G-04).
 */

export type ContentStatus = EnumValue<"content_status">;
export type ContentFormat = EnumValue<"content_format">;
export type SocialPlatform = EnumValue<"social_platform">;

export const HTTPS_LINK = /^https:\/\/[^\s/@]+(\/\S*)?$/i;

/** docs/04 §3 "Content, ads, SEO, influencer, studio": the roles with any reach there. */
const READERS: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "account_manager",
  "team_lead",
  "employee",
];
export const contentAccess = (role: AppRole) => READERS.includes(role);
/** Who may write posts at all; which brands, the database says (can_edit_brand_work). */
export const writesContent = (role: AppRole) =>
  isLead(role) || role === "employee";
/** The lead side: accounts, cancelling, opening again. An employee is not. */
export const isLead = (role: AppRole) =>
  isTop(role) || role === "digital_marketing_head" || role === "team_lead";
/** The Team Lead's part: QC and its checklists, whose post it is, and marking one wrong. */
export const isTeamLead = (role: AppRole) =>
  isTop(role) || role === "team_lead";

/** Every status in the order of the work. */
export const STATUSES: readonly ContentStatus[] = [
  "idea",
  "brief",
  "in_production",
  "internal_review",
  "changes_requested",
  "client_review",
  "approved",
  "scheduled",
  "published",
  "cancelled",
];

/** The same list as private.content_next_statuses; changes_requested comes from a review. */
const NEXT: Readonly<Record<ContentStatus, readonly ContentStatus[]>> = {
  idea: ["brief", "cancelled"],
  brief: ["in_production", "idea", "cancelled"],
  in_production: ["internal_review", "brief", "cancelled"],
  internal_review: ["client_review", "approved", "in_production", "cancelled"],
  changes_requested: ["in_production", "internal_review", "cancelled"],
  client_review: ["approved", "internal_review", "cancelled"],
  approved: ["scheduled", "client_review", "internal_review", "cancelled"],
  scheduled: ["published", "approved", "internal_review", "cancelled"],
  published: ["internal_review"],
  cancelled: ["idea"],
};

export interface PostState {
  status: ContentStatus;
  qc_passed_at: string | null;
  client_approved_at: string | null;
  published_at: string | null;
}

/** A blog post, a page and a newsletter go out on no social account; everything else needs one before it is scheduled. */
export const needsAccount = (post: {
  format: ContentFormat;
  social_account_id: string | null;
}) =>
  post.social_account_id === null &&
  !["blog", "page", "newsletter"].includes(post.format);

/** The moves this person can make now; the database refuses any other. */
export function nextStatuses(
  post: PostState,
  {
    lead,
    internal,
    account = true,
  }: { lead: boolean; internal: boolean; account?: boolean },
): ContentStatus[] {
  // Live without QC: first the check, or the link taken back.
  if (post.published_at !== null && post.status !== "published") return [];
  return NEXT[post.status].filter((to) => {
    if (
      !lead &&
      (to === "cancelled" ||
        post.status === "published" ||
        post.status === "cancelled")
    )
      return false;
    if ((to === "client_review" || to === "approved") && !post.qc_passed_at)
      return false;
    if (to === "client_review" && internal) return false;
    if (to === "scheduled" && !account) return false;
    if (
      to === "approved" &&
      post.status !== "scheduled" &&
      !post.client_approved_at &&
      !internal &&
      !lead
    )
      return false;
    return true;
  });
}

/** A post past the gate, or live, without a passed QC (alert rule qc_skipped). */
export const qcSkipped = (post: PostState) =>
  post.qc_passed_at === null &&
  post.status !== "cancelled" &&
  (post.published_at !== null ||
    post.status === "scheduled" ||
    post.status === "published");

/** Where a post can still be changed: not once it is live. */
export const editable = (post: Pick<PostState, "published_at">) =>
  post.published_at === null;
/** A change of what goes out now also takes an approval away. */
export const changeClearsQc = (post: PostState) =>
  post.qc_passed_at !== null && post.published_at === null;

/** The planned time is over and the post did not go out. */
export const isOverdue = (
  post: PostState & { planned_publish_at: string },
  now: Date,
) =>
  post.published_at === null &&
  post.status !== "cancelled" &&
  new Date(post.planned_publish_at).getTime() < now.getTime();

// ---------------------------------------------------------------- the checklist

export interface CheckPoint {
  code: string;
  question: string;
  required: boolean;
}
export type CheckAnswer = "yes" | "no" | "na";
export interface AnsweredPoint extends CheckPoint {
  answer: CheckAnswer;
}

const isPoint = (value: unknown): value is CheckPoint =>
  typeof value === "object" &&
  value !== null &&
  typeof (value as CheckPoint).code === "string" &&
  typeof (value as CheckPoint).question === "string";

/** The points of a stored checklist; anything else in it is left out. */
export function checkPoints(items: unknown): CheckPoint[] {
  return Array.isArray(items)
    ? items
        .filter(isPoint)
        .map((p) => ({ ...p, required: p.required === true }))
    : [];
}

/** The answers kept with a passed QC (content_items.qc_checklist). */
export function answeredPoints(checklist: unknown): AnsweredPoint[] {
  const items = (checklist as { items?: unknown } | null)?.items;
  return Array.isArray(items) ? (items.filter(isPoint) as AnsweredPoint[]) : [];
}

export const ANSWER_TEXT: Readonly<Record<string, string>> = {
  yes: "Yes",
  no: "No",
  na: "Does not apply",
};

/** One point per line in the editor; a line that starts with ? may be left out. */
export function pointsToText(items: unknown): string {
  return checkPoints(items)
    .map((p) => (p.required ? p.question : `? ${p.question}`))
    .join("\n");
}
/** A code that belongs to these words and no others: an answer to a point is never read as an answer to another one. */
function codeOf(question: string): string {
  let hash = 0x811c9dc5;
  for (const char of question)
    hash = Math.imul(hash ^ char.codePointAt(0)!, 0x01000193) >>> 0;
  const words = question
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .slice(0, 28)
    .replace(/^_+|_+$/g, "");
  return `${words || "point"}_${hash.toString(36).padStart(7, "0")}`;
}
export function textToPoints(text: string, before: unknown = []): CheckPoint[] {
  // A point keeps the code it has while its words stay the same.
  const known = new Map(checkPoints(before).map((p) => [p.question, p.code]));
  const points = new Map<string, CheckPoint>();
  for (const line of text.split("\n").map((l) => l.trim())) {
    const question = line.replace(/^\?\s*/, "");
    // The same words twice are one point.
    if (question === "" || points.has(question)) continue;
    points.set(question, {
      code: known.get(question) ?? codeOf(question),
      question,
      required: !line.startsWith("?"),
    });
  }
  return [...points.values()];
}

// ---------------------------------------------------------------- days and times, in India

const DAY_MS = 86_400_000;
const IST_MS = 5.5 * 3_600_000;
const key = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const utc = (day: string) => Date.parse(`${day}T00:00:00Z`);

export const isDay = (value: string | undefined): value is string =>
  value !== undefined &&
  /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(utc(value)) &&
  key(utc(value)) === value;
export const addDays = (day: string, n: number) => key(utc(day) + n * DAY_MS);
/** When a day begins in India, as an instant. */
export const dayStart = (day: string) =>
  new Date(utc(day) - IST_MS).toISOString();

export type CalendarView = "month" | "week" | "list";
export interface CalendarRange {
  view: CalendarView;
  /** The first and the last day shown. */
  from: string;
  to: string;
  /** The month the grid is about; days outside it are greyed. */
  month: string;
  previous: string;
  next: string;
}

/** The days to show: whole weeks from Monday to Sunday; the list has the month itself. */
export function calendarRange(view: CalendarView, day: string): CalendarRange {
  const monday = (d: string) =>
    addDays(d, -((new Date(utc(d)).getUTCDay() + 6) % 7));
  if (view === "week") {
    const from = monday(day);
    return {
      view,
      from,
      to: addDays(from, 6),
      month: day.slice(0, 7),
      previous: addDays(from, -7),
      next: addDays(from, 7),
    };
  }
  const first = `${day.slice(0, 7)}-01`;
  const next = `${addDays(first, 31).slice(0, 7)}-01`;
  const last = addDays(next, -1);
  return {
    view,
    from: view === "list" ? first : monday(first),
    to: view === "list" ? last : addDays(monday(last), 6),
    month: day.slice(0, 7),
    previous: `${addDays(first, -1).slice(0, 7)}-01`,
    next,
  };
}
export function daysOf({ from, to }: Pick<CalendarRange, "from" | "to">) {
  const days: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) days.push(day);
  return days;
}

/** For a datetime-local field: the time in India, "2026-12-24T18:00". */
export const localTime = (iso: string | null) =>
  iso ? new Date(Date.parse(iso) + IST_MS).toISOString().slice(0, 16) : "";
/** What such a field sends, as an instant; null when it is no time. */
export function fromLocalTime(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return null;
  const ms = Date.parse(`${value}:00+05:30`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

// ---------------------------------------------------------------- the sync

/** Platforms the nightly sync reads (sync-social). */
export const SYNCED: readonly SocialPlatform[] = [
  "instagram",
  "facebook",
  "youtube",
  "linkedin",
];

/** What an account's last sync says, in plain words (docs/08). */
export function syncText(account: {
  platform: SocialPlatform;
  connection_status: string | null;
  last_synced_at: string | null;
  last_error: string | null;
}): { text: string; tone: "ok" | "attention" | "neutral" } {
  if (!SYNCED.includes(account.platform))
    return { text: "Not read automatically", tone: "neutral" };
  if (account.last_error === "http_404")
    return {
      text: "Not found. Check the handle, or that we were given access",
      tone: "attention",
    };
  switch (account.connection_status) {
    case "access_removed":
      return { text: "Access was taken away", tone: "attention" };
    case "token_expired":
      return {
        text: "The connection has to be renewed by the Portal Admin",
        tone: "attention",
      };
    case "disconnected":
    case "payment_issue":
      return { text: "Disconnected", tone: "attention" };
  }
  if (account.last_error === "unusable_rows")
    return {
      text: "Read, but the platform no longer gives one of the figures. Tell the Portal Admin",
      tone: "attention",
    };
  if (account.last_error)
    return { text: "The last sync failed", tone: "attention" };
  return account.last_synced_at
    ? { text: "Read every night", tone: "ok" }
    : { text: "Not read yet", tone: "neutral" };
}

// ---------------------------------------------------------------- the first view: ten days

export const DAYS_AHEAD = 10;
/** Today and the nine days after it. */
export const nextDays = (today: string) => ({
  from: today,
  to: addDays(today, DAYS_AHEAD - 1),
});

/** The one thing to do next: a status to press, or a form on the post's own page. */
export type NextStep =
  { move: ContentStatus } | { open: string; hash: string } | null;

/**
 * The step offered on a day card. A step that needs a form (QC, the client's answer, the link of the live post) opens
 * the post. The rules are those of nextStatuses; the database refuses anything else.
 */
export function nextStep(
  post: PostState & {
    format: ContentFormat;
    social_account_id: string | null;
  },
  who: {
    /** Works on posts of this brand. */
    write: boolean;
    teamLead: boolean;
    /** May record what the client said. */
    answers: boolean;
    internal: boolean;
    /** Owns the post and may not check it. */
    mine: boolean;
  },
): NextStep {
  const check: NextStep =
    who.write && who.teamLead && !who.mine
      ? { open: "Do the QC", hash: "post-qc" }
      : null;
  if (qcSkipped(post)) return check;
  if (post.status === "client_review" && who.answers)
    return { open: "Record the answer", hash: "post-reviews" };
  if (!who.write) return null;
  switch (post.status) {
    case "idea":
      return { move: "brief" };
    case "brief":
      return { move: "in_production" };
    case "in_production":
    case "changes_requested":
      return post.published_at === null ? { move: "internal_review" } : null;
    case "internal_review":
      if (!post.qc_passed_at) return check;
      return who.internal
        ? { open: "Approve", hash: "post-next" }
        : { move: "client_review" };
    case "approved":
      return needsAccount(post)
        ? { open: "Choose the account", hash: "post-out" }
        : { move: "scheduled" };
    case "scheduled":
      return { open: "Mark as published", hash: "post-next" };
    default:
      return null;
  }
}

// ---------------------------------------------------------------- this month, planned against published

const POST_WORDS =
  /\b(posts?|reels?|stor(y|ies)|carousels?|shorts?|videos?|statics?|blogs?|newsletters?)\b/i;
/** Units that do not say what is counted. */
const VAGUE =
  /^(nos?\.?|numbers?|pieces?|items?|units?|creatives?|assets?|contents?)$/i;

/** A line of the SOW that is counted in posts. A report or an hour of replies is not a post. */
export function isPostLine(line: {
  unit: string | null;
  deliverable: string;
}): boolean {
  const unit = line.unit?.trim() ?? "";
  if (unit === "" || VAGUE.test(unit)) return POST_WORDS.test(line.deliverable);
  return POST_WORDS.test(unit);
}

/** One row of public.department_deliverables, as far as it is used here. */
export interface PlanLine {
  brand_id: string;
  brand_slug: string;
  brand_name: string;
  deliverable: string;
  unit: string | null;
  planned_qty: number | null;
  /** null: nothing is counted yet, which is not 0. */
  total_qty: number | null;
  behind: boolean;
  /** A newer version of the scope has the plan of this month too. */
  replaced: boolean;
}
export interface PlanAccount {
  brand_id: string;
  posts_per_month_target: number | null;
  brand: { slug: string; name: string } | null;
}
export interface PlanPost {
  brand_id: string;
  status: ContentStatus;
  published_at: string | null;
  sow_item_id: string | null;
  brand: { slug: string; name: string } | null;
}

export interface MonthPlan {
  brand_id: string;
  /** null: a brand whose name is hidden from the reader. */
  brand: { slug: string; name: string } | null;
  /** Where the plan comes from; null: no plan is recorded. */
  from: "sow" | "accounts" | null;
  planned: number | null;
  /** null: nothing is counted yet. */
  published: number | null;
  scheduled: number;
  /** On the calendar, not scheduled and not out. */
  inWork: number;
  /** Planned posts with no place on the calendar; null without a plan. */
  toPlan: number | null;
  /** Out, but on no SOW line, so the SOW does not count them. */
  unlinked: number;
  /** Accounts of the brand without a monthly plan, when the plan comes from the accounts. */
  accountsWithout: number;
  behind: boolean;
}

const sum = (numbers: readonly number[]) => numbers.reduce((a, b) => a + b, 0);

/**
 * Each brand's month: the plan of its SOW and what was delivered on it; without such lines, the monthly plan of its
 * social accounts and the posts of the month that went out. Neither: said, never 0 (G-10). Behind first, then A to Z.
 */
export function monthPlans(
  lines: readonly PlanLine[],
  accounts: readonly PlanAccount[],
  posts: readonly PlanPost[],
): MonthPlan[] {
  const postLines = lines.filter(isPostLine);
  const brands = new Map<string, MonthPlan["brand"]>();
  for (const line of postLines)
    brands.set(line.brand_id, { slug: line.brand_slug, name: line.brand_name });
  for (const row of [...accounts, ...posts])
    brands.set(row.brand_id, brands.get(row.brand_id) ?? row.brand);

  return [...brands]
    .map(([brand_id, brand]): MonthPlan => {
      const own = postLines.filter((l) => l.brand_id === brand_id);
      const mine = accounts.filter((a) => a.brand_id === brand_id);
      const month = posts.filter((p) => p.brand_id === brand_id);
      const out = month.filter((p) => p.published_at !== null);
      const scheduled = month.filter(
        (p) => p.published_at === null && p.status === "scheduled",
      ).length;
      const inWork = month.length - out.length - scheduled;
      const targets = mine.flatMap((a) => a.posts_per_month_target ?? []);
      const quantities = own.flatMap((l) =>
        l.replaced ? [] : (l.planned_qty ?? []),
      );
      const from =
        quantities.length > 0 ? "sow" : targets.length > 0 ? "accounts" : null;
      const counted = own.flatMap((l) => l.total_qty ?? []);
      const planned =
        from === "sow"
          ? sum(quantities)
          : from === "accounts"
            ? sum(targets)
            : null;
      const published =
        from === "sow"
          ? counted.length > 0
            ? sum(counted)
            : null
          : out.length;
      return {
        brand_id,
        brand,
        from,
        planned,
        published,
        scheduled,
        inWork,
        toPlan:
          planned === null
            ? null
            : Math.max(
                0,
                planned -
                  Math.max(published ?? 0, out.length) -
                  scheduled -
                  inWork,
              ),
        unlinked:
          from === "sow" ? out.filter((p) => p.sow_item_id === null).length : 0,
        accountsWithout: from === "accounts" ? mine.length - targets.length : 0,
        behind: from === "sow" && own.some((l) => l.behind),
      };
    })
    .sort(
      (a, b) =>
        Number(b.behind) - Number(a.behind) ||
        Number(!a.brand) - Number(!b.brand) ||
        (a.brand?.name ?? "").localeCompare(b.brand?.name ?? ""),
    );
}
