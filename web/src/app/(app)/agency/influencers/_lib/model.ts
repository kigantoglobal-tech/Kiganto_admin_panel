import type { Option } from "@/app/(app)/tasks/_components/BlockerForms";
import type { AppRole, EnumValue } from "@/lib/enums";
import { isTop } from "@/lib/top";

/**
 * The influencer rules as the pages show them (docs/02 F13). The database
 * decides: private.guard_creator_stage and its neighbours
 * (20261225170000_30_influencer.sql) hold the same pipeline.
 */
export type CreatorStatus = EnumValue<"creator_status">;
export type SocialPlatform = EnumValue<"social_platform">;

const NEXT: Readonly<Record<CreatorStatus, readonly CreatorStatus[]>> = {
  shortlisted: ["submitted", "cancelled"],
  submitted: ["accepted", "rejected", "shortlisted", "cancelled"],
  accepted: ["contracted", "submitted", "cancelled"],
  rejected: ["submitted", "shortlisted"],
  contracted: ["content_due", "cancelled"],
  content_due: ["content_received", "cancelled"],
  content_received: ["approved", "content_due", "cancelled"],
  approved: ["live", "content_received", "cancelled"],
  live: ["paid"],
  paid: ["live"],
  cancelled: ["shortlisted"],
};

/** What this person may do to a creator in a campaign, as the database answers it. */
export interface EntryRights {
  /** The campaign's writers (docs/04 §3 W, in scope). */
  write: boolean;
  /** The brand's Account Manager: only the client's answer. */
  client: boolean;
  /** A Team Lead among the writers: the fee, the approval and the disclosure (spec @tl). */
  teamLead: boolean;
  /** Every writer but the Employee: corrects the days content came and was due. */
  lead: boolean;
}

export const NO_RIGHTS: EntryRights = {
  write: false,
  client: false,
  teamLead: false,
  lead: false,
};

export interface PoolRights {
  /** Reads the outreach log. */
  outreach: boolean;
  /** Adds and edits creators, logs outreach. */
  edit: boolean;
  /** Sees contact details. */
  contacts: boolean;
  /** Reads the Creators page's remarks, where a creator's remarks live. */
  remarks: boolean;
}

/** What is shown while the rights are not known: nothing may be done. */
export const NO_POOL: PoolRights = {
  outreach: false,
  edit: false,
  contacts: false,
  remarks: false,
};

export interface Move {
  to: CreatorStatus;
  label: string;
}

const MOVE_LABELS: Readonly<Record<CreatorStatus, string>> = {
  shortlisted: "Back to the shortlist",
  submitted: "Submit to the client",
  accepted: "Client accepted",
  rejected: "Client rejected",
  contracted: "Mark contracted",
  content_due: "Wait for content",
  content_received: "Content received",
  approved: "Approve content",
  live: "Mark live",
  paid: "Mark paid",
  cancelled: "Cancel",
};

const BACK_LABELS: Partial<
  Record<`${CreatorStatus}>${CreatorStatus}`, string>
> = {
  "accepted>submitted": "Take the client's answer back",
  "rejected>submitted": "Take the client's answer back",
  "content_received>content_due": "Send back for changes",
  "approved>content_received": "Withdraw the approval",
  "paid>live": "Not paid yet",
  "cancelled>shortlisted": "Put back on the shortlist",
};

export interface EntryState {
  status: CreatorStatus;
  fee: number | null;
  due_on: string | null;
  /** The campaign is planned or live. */
  open: boolean;
  /** The creator is marked do not use. */
  blocked: boolean;
}

/** The moves that put a creator forward: not in a campaign that is over, nor of one marked do not use. */
const FORWARD: readonly CreatorStatus[] = [
  "shortlisted",
  "submitted",
  "accepted",
];

/** The buttons for this person now, and what the next step still needs. "live" has its own form (it takes the link). */
export function movesFor(
  entry: EntryState,
  rights: EntryRights,
): { moves: Move[]; needs: string[] } {
  const label = (to: CreatorStatus): Move => ({
    to,
    label: BACK_LABELS[`${entry.status}>${to}`] ?? MOVE_LABELS[to],
  });
  if (!rights.write && !rights.client) return { moves: [], needs: [] };
  const needs: string[] = [];
  const next = NEXT[entry.status].filter((to) => {
    if (!entry.open && (FORWARD.includes(to) || to === "rejected")) {
      needs[0] = "This campaign is over. Open it again to go on.";
      return false;
    }
    if (entry.blocked && FORWARD.includes(to)) {
      needs[0] =
        "This creator is marked do not use, so they cannot be put forward.";
      return false;
    }
    return true;
  });
  if (!rights.write) {
    const answers = next.filter(
      (to) =>
        (entry.status === "submitted" &&
          (to === "accepted" || to === "rejected")) ||
        ((entry.status === "accepted" || entry.status === "rejected") &&
          to === "submitted"),
    );
    const answering = ["submitted", "accepted", "rejected"].includes(
      entry.status,
    );
    return { moves: answers.map(label), needs: answering ? needs : [] };
  }
  const moves = next.filter((to) => {
    if (to === "live") return false;
    if (to === "contracted" && entry.fee === null) {
      needs.push("The Team Lead agrees the fee before the contract.");
      return false;
    }
    if (to === "content_due" && entry.due_on === null) {
      needs.push("Say when the content is due.");
      return false;
    }
    if (to === "approved" && !rights.teamLead) {
      needs.push("The Team Lead approves the content.");
      return false;
    }
    return true;
  });
  return { moves: moves.map(label), needs };
}

export function contentIsIn(status: CreatorStatus): boolean {
  return ["content_received", "approved", "live", "paid"].includes(status);
}
export function isLive(status: CreatorStatus): boolean {
  return status === "live" || status === "paid";
}
/** From the contract on, an agreement and an end date are expected (KPI INF-06). */
export const RIGHTS_STATUSES = [
  "contracted",
  "content_due",
  "content_received",
  "approved",
  "live",
  "paid",
] as const satisfies readonly CreatorStatus[];
export function needsRights(status: CreatorStatus): boolean {
  return (RIGHTS_STATUSES as readonly CreatorStatus[]).includes(status);
}

// ---------------------------------------------------------------- usage rights

export const RIGHTS_SOON_DAYS = 30;
export type RightsState = "missing" | "ended" | "soon" | "running";

/** Both days are YYYY-MM-DD (IST calendar days). The last day counts as covered. */
export function rightsState(until: string | null, today: string): RightsState {
  if (!until) return "missing";
  const left = (Date.parse(until) - Date.parse(today)) / 86_400_000;
  if (left < 0) return "ended";
  return left <= RIGHTS_SOON_DAYS ? "soon" : "running";
}

export const RIGHTS_FILTERS = [
  { id: "all", label: "All" },
  { id: "ended", label: "Ended" },
  { id: "soon", label: `Ending within ${RIGHTS_SOON_DAYS} days` },
  { id: "missing", label: "End date not recorded" },
] as const;
export type RightsFilter = (typeof RIGHTS_FILTERS)[number]["id"];

// ---------------------------------------------------------------- reach

/** Reach is the followers count of the main platform. `min` is included, `below` is not. */
export const REACH_BANDS = [
  { id: "under-10k", label: "Under 10,000", min: 0, below: 10_000 },
  {
    id: "10k-1l",
    label: "10,000 to 1 lakh",
    min: 10_000,
    below: 100_000,
  },
  {
    id: "1l-10l",
    label: "1 lakh to 10 lakh",
    min: 100_000,
    below: 1_000_000,
  },
  { id: "10l-plus", label: "10 lakh or more", min: 1_000_000, below: null },
  { id: "unknown", label: "Not recorded", min: null, below: null },
] as const;
export type ReachBand = (typeof REACH_BANDS)[number]["id"];

// ---------------------------------------------------------------- outreach

export type OutreachStage = "waiting" | "replied" | "closed";

/** Contacted and waiting, replied, or closed with an outcome (creator_outreach). */
export function outreachStage(row: {
  responded: boolean | null;
  outcome: string | null;
}): OutreachStage {
  if (row.outcome) return "closed";
  return row.responded ? "replied" : "waiting";
}
export const OUTREACH_LABELS: Readonly<Record<OutreachStage, string>> = {
  waiting: "Waiting for a reply",
  replied: "Replied",
  closed: "Closed",
};
export function followUpDue(
  row: { follow_up_on: string | null; outcome: string | null },
  today: string,
): boolean {
  return !row.outcome && row.follow_up_on !== null && row.follow_up_on <= today;
}
export const OUTREACH_FILTERS = [
  { id: "all", label: "All" },
  { id: "due", label: "Follow-up due" },
  { id: "waiting", label: OUTREACH_LABELS.waiting },
  { id: "replied", label: OUTREACH_LABELS.replied },
  { id: "closed", label: OUTREACH_LABELS.closed },
] as const;
export type OutreachFilter = (typeof OUTREACH_FILTERS)[number]["id"];

// ---------------------------------------------------------------- campaigns

/** influencer_campaigns.status (spec: planning, live, done, cancelled). */
export const CAMPAIGN_STATUSES = [
  { id: "planning", label: "Planning" },
  { id: "live", label: "Live" },
  { id: "done", label: "Done" },
  { id: "cancelled", label: "Cancelled" },
] as const;
export type CampaignStatus = (typeof CAMPAIGN_STATUSES)[number]["id"];
export function campaignStatusLabel(status: string | null): string {
  return (
    CAMPAIGN_STATUSES.find((s) => s.id === status)?.label ?? "Status not set"
  );
}
export function campaignIsOpen(status: string | null): boolean {
  return status === "planning" || status === "live";
}

/** Fees agreed so far (paise, G-08) and how many creators still have none (G-10). */
export function feeTotal(
  entries: readonly { status: CreatorStatus; fee: number | null }[],
): { total: number; without: number; counted: number } {
  const active = entries.filter(
    (e) => e.status !== "cancelled" && e.status !== "rejected",
  );
  const known = active.filter((e) => e.fee !== null);
  return {
    total: known.reduce((sum, e) => sum + (e.fee ?? 0), 0),
    without: active.length - known.length,
    counted: known.length,
  };
}

// ---------------------------------------------------------------- rate card

/** The formats the form offers; creators.rate_card is {"reel": paise, ...} and keeps any other key. */
export const RATE_FORMATS = [
  { id: "reel", label: "Reel" },
  { id: "story", label: "Story" },
  { id: "post", label: "Post" },
  { id: "video", label: "Video" },
] as const;

export function rateCard(value: unknown): Record<string, number> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(
      (pair): pair is [string, number] =>
        typeof pair[1] === "number" && Number.isSafeInteger(pair[1]),
    ),
  );
}

// ---------------------------------------------------------------- text

/** The database's https rule: a host, no user name or password, no spaces (G-07). */
export const HTTPS_LINK = /^https:\/\/[^/?#@\s\\]+([/?#]\S*)?$/i;

/** An email address or a phone number, which belong in the contact fields only. */
export function holdsContact(text: string): boolean {
  return (
    /[^\s@]+@[^\s@]+\.[^\s@]+/.test(text) ||
    /(?:\d[\s().-]{0,2}){10,}/.test(text)
  );
}

export function countText(value: number | null | undefined): string {
  if (value === null || value === undefined) return "Not recorded";
  return new Intl.NumberFormat("en-IN").format(value);
}

// ---------------------------------------------------------------- access and remarks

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

/** Who opens /agency/influencers (docs/04 §3). UI only: RLS decides (G-04). */
export function influencerAccess(role: AppRole): boolean {
  return READERS.includes(role);
}
export function filesCampaigns(role: AppRole): boolean {
  return (
    isTop(role) ||
    role === "digital_marketing_head" ||
    role === "team_lead" ||
    role === "employee"
  );
}

/** A choice kept in the list even when the reader's list no longer offers it. */
export function withCurrent(
  options: readonly Option[],
  current: Option | null,
): Option[] {
  if (!current || options.some((o) => o.id === current.id)) return [...options];
  return [...options, current];
}
