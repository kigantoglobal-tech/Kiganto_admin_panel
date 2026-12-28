import { type AppRole, enumLabel } from "@/lib/enums";
import { formatRupees, formatRupeesCompact } from "@/lib/format";
import { BRANCHES } from "@/lib/units";

/**
 * The numbers of the home pages (P4-T10, docs/04 §2): their words, and which
 * section of which home shows them. What each one counts, and which role gets
 * it, is decided in the database (private.home_facts and private.home_tiles,
 * 20261226100000_33_home.sql): a tile the database does not answer is not
 * shown. No database and no React here.
 */

export type TileTone = "neutral" | "attention" | "critical";

export interface TileWords {
  /** The heading of its list, and its name when it has no keys. */
  title: string;
  /** Its name in a line of "More for you", where the line already says whose. */
  short?: string;
  /** Its colour there above 0, when it has no parts. Without one, "attention". */
  tone?: TileTone;
  /** What exactly is counted, on the list page. */
  counts: string;
  /** What the day of a row is, e.g. "Due". */
  at?: string;
  /** What the person of a row is, e.g. "With". */
  who?: string;
  /** What the amount is: money in paise, or percent. */
  amount?: "inr" | "pct";
  /** What a row without its amount or reading says (G-10). */
  missing?: string;
  /** What a row says that has no amount and needs none. */
  none?: string;
  /** Its parts, in order. Each is a tile of its own, with its own list. */
  keys?: Readonly<Record<string, readonly [label: string, tone?: TileTone]>>;
}

const DUE_WORK =
  "Not approved, closed or cancelled, with a due time that has passed.";
const IN_SCOPE =
  "Tasks of your departments, and those you have, gave or review. For the Founder and the Business Head: every task.";
const IN_REVIEW = "Submitted or under review: nobody has decided yet.";
const SEVERITY_KEYS = {
  critical: ["Critical", "critical"],
  high: ["High", "critical"],
  medium: ["Medium", "attention"],
  low: ["Low"],
} as const;

export const TILES = {
  "my-open": {
    title: "My open tasks",
    short: "Open",
    tone: "neutral",
    counts: "Tasks assigned to you that are not approved, closed or cancelled.",
    at: "Due",
    who: "From",
  },
  "my-overdue": {
    title: "My overdue tasks",
    short: "Overdue",
    tone: "critical",
    counts: `Tasks assigned to you. ${DUE_WORK}`,
    at: "Was due",
    who: "From",
  },
  "my-due-today": {
    title: "My tasks due later today",
    short: "Due later today",
    counts:
      "Open tasks assigned to you, due from now to midnight. Overdue ones are counted on their own.",
    at: "Due",
    who: "From",
  },
  "my-due-week": {
    title: "My tasks due later this week",
    short: "Due later this week",
    tone: "neutral",
    counts: "Open tasks assigned to you, due from tomorrow to Sunday.",
    at: "Due",
    who: "From",
  },
  "my-waiting-approval": {
    title: "My tasks waiting for approval",
    short: "Waiting for approval",
    tone: "neutral",
    counts: "Tasks assigned to you that are submitted or under review.",
    at: "Due",
    who: "From",
  },
  "my-alerts": {
    title: "My open alerts",
    counts: "Alerts you own that are open, acknowledged or snoozed.",
    at: "Raised",
    keys: SEVERITY_KEYS,
  },
  "my-remarks": {
    title: "Remarks waiting for my answer",
    counts: "Remarks assigned to you that are open or were reopened.",
    at: "Reply by",
    who: "From",
    keys: {
      late: ["Past the reply-by time", "critical"],
      waiting: ["Waiting for me", "attention"],
    },
  },
  "my-meetings": {
    title: "My meetings",
    counts:
      "Meetings of the next 7 days that you organise or are invited to and did not decline. Cancelled ones are left out.",
    at: "Starts",
    who: "Organised by",
    keys: { today: ["Today"], later: ["In the next 7 days"] },
  },
  approvals: {
    title: "Waiting for my decision",
    counts:
      "What you can decide now, for yourself or for someone you cover for. What waits longest comes first. A task that names another reviewer waits for them: it is under Reviews waiting.",
    at: "Waiting since",
    who: "From",
    keys: {
      decision: ["Decisions", "attention"],
      decision_other: ["Decisions asked of somebody else"],
      sow: ["SOWs to approve", "attention"],
      project: ["Project proposals", "attention"],
      budget_plan: ["Budget plans", "attention"],
      requisition: ["Hiring requests", "attention"],
      joiner_setup: ["New joiners to approve", "attention"],
      setup_request: ["Joiner set-up requests", "attention"],
      access_request: ["Access requests", "attention"],
      leave_request: ["Leave requests", "attention"],
      hr_request: ["Requests only you read", "attention"],
      milestone: ["Milestones to accept", "attention"],
      task_review: ["Work to review", "attention"],
      handoff: ["Handoffs to accept", "attention"],
    },
  },

  "team-overdue": {
    title: "Overdue tasks of the team",
    short: "Overdue tasks",
    tone: "critical",
    counts: `Tasks of other people that you can see. ${DUE_WORK}`,
    at: "Was due",
    who: "With",
  },
  "team-review": {
    title: "Work waiting for review",
    short: "Waiting for review",
    counts: `Tasks of other people that you can see. ${IN_REVIEW}`,
    at: "Submitted",
    who: "By",
  },
  "blockers-age": {
    title: "Open blockers by age",
    counts: "Open blockers you can see, by the days since they were raised.",
    at: "Raised",
    who: "Owner",
    keys: {
      days_8_more: ["8 days or more", "critical"],
      days_3_7: ["3 to 7 days", "attention"],
      days_0_2: ["Up to 2 days"],
    },
  },
  "handoffs-requested": {
    title: "Handoffs waiting for acceptance",
    counts: "Handoffs you can see that were asked for and not answered yet.",
    at: "Agreed for",
    who: "From",
  },
  "handoffs-overdue": {
    title: "Handoffs past the agreed date",
    counts:
      "Handoffs you can see that are asked for or accepted, with an agreed date before today.",
    at: "Agreed for",
    who: "From",
  },
  "decisions-decider-overdue": {
    title: "My decisions past the needed-by date",
    counts:
      "Open decisions that wait for you, with a needed-by date before today.",
    at: "Needed by",
    who: "Raised by",
  },
  "decisions-others-overdue": {
    title: "Decisions of others past the needed-by date",
    counts:
      "Open decisions that wait for somebody else, with a needed-by date before today.",
    at: "Needed by",
    who: "Decided by",
  },
  "decisions-owner-overdue": {
    title: "Decisions I raised, past the needed-by date",
    counts:
      "Open decisions you raised, with a needed-by date before today. The decider has them.",
    at: "Needed by",
    who: "Decided by",
  },
  board: {
    title: "Daily updates today",
    counts:
      "People whose update you may follow and who must submit one today. Holidays, weekly offs and approved leave are not counted.",
    at: "Day",
    keys: {
      submitted: ["Submitted"],
      late: ["Submitted late", "attention"],
      due: ["Due today, not yet in"],
      missing: ["Update not submitted", "critical"],
    },
  },
  "board-missing-7d": {
    title: "Update not submitted, last 7 days",
    counts:
      "One line for every person and day without an update, today included.",
    at: "Day",
  },
  "weekly-summaries": {
    title: "Weekly summaries",
    counts:
      "The summary due this week, one for each department with a Team Lead that you can see.",
    at: "Due or sent",
    who: "Team Lead",
    keys: {
      missing: ["Summary not submitted", "critical"],
      late: ["Submitted late", "attention"],
      due: ["Due this week, not yet in"],
      submitted: ["Submitted"],
    },
  },
  capacity: {
    title: "Capacity of the team",
    counts:
      "Open effort points of each person in your line against their points for a week. Tasks without an effort count nothing.",
    amount: "pct",
    missing: "No weekly capacity set",
    keys: {
      over: ["Overloaded, above the limit", "critical"],
      near: ["Above 100%", "attention"],
      room: ["Up to 100%"],
      not_set: ["Capacity not set"],
    },
  },
  "qc-waiting": {
    title: "Waiting for quality control",
    counts:
      "Studio items in internal review and posts that have not passed QC, of the brands you can see.",
    at: "Due",
    who: "Owner",
    keys: {
      studio: ["Studio items", "attention"],
      content: ["Posts", "attention"],
    },
  },

  "unit-overdue": {
    title: "Overdue tasks by unit",
    counts: `Tasks by the unit they belong to. ${DUE_WORK}`,
    at: "Was due",
    who: "With",
  },
  "unit-alerts": {
    title: "Open alerts by unit",
    counts:
      "Alerts that are open, acknowledged or snoozed, by the unit of their department.",
    at: "Raised",
    who: "Owner",
  },
  "unit-brands": {
    title: "Client brands by unit",
    counts:
      "Client brands that are active or on notice, by the units with a contract line that runs today. A brand two units work for is in both. A health older than 8 days counts as not reviewed.",
    at: "Since",
    who: "Account Manager",
  },
  "unit-pipeline": {
    title: "Pipeline by unit",
    counts:
      "Deals that are neither won nor lost, by the services they ask for. A deal that needs two units is in both with its whole expected value, so the units do not add up to one total.",
    at: "In this stage since",
    who: "Owner",
    amount: "inr",
    missing: "No expected value",
  },
  "unit-revenue": {
    title: "Monthly fees booked by unit",
    counts:
      "Monthly fees of the client contracts that run today, by the unit of each line. What a contract costs above its lines is a row of its own: with the unit when all its lines are of that unit, else outside the units, not split by service. One-time fees are not added.",
    at: "Since",
    who: "Account Manager",
    amount: "inr",
    missing: "No fee recorded",
    none: "No monthly fee of its own",
  },
  changes: {
    title: "What changed in the last 7 days",
    counts: "Today and the 6 days before it, newest first.",
    at: "On",
    amount: "inr",
    missing: "No amount recorded",
    keys: {
      brand_health: ["Health changed to amber or red", "attention"],
      deal_lost: ["Deals lost", "attention"],
      contract_ended: ["Contracts ended", "attention"],
      milestone_missed: ["Milestones missed", "critical"],
      incident: ["Serious incidents", "critical"],
      person_left: ["People who left", "attention"],
      deal_won: ["Deals won"],
      contract_signed: ["Contracts signed"],
      decision_made: ["Decisions made"],
      person_joined: ["People who joined"],
    },
  },
  "dept-overdue": {
    title: "Overdue tasks by department",
    counts: `Tasks of the departments you oversee. ${DUE_WORK}`,
    at: "Was due",
    who: "With",
  },
  "dept-review": {
    title: "Work waiting for review by department",
    counts: `Tasks of the departments you oversee. ${IN_REVIEW}`,
    at: "Submitted",
    who: "By",
  },
  "dept-handoffs": {
    title: "Handoffs waiting by department",
    counts:
      "Handoffs asked of the departments you oversee and not answered yet.",
    at: "Agreed for",
    who: "From",
  },
  "dept-alerts": {
    title: "Open alerts by department",
    counts:
      "Alerts of the departments you oversee that are open, acknowledged or snoozed.",
    at: "Raised",
    who: "Owner",
  },

  "brands-health": {
    title: "Client brands by health",
    counts:
      "Client brands you work with that are being onboarded, active or on notice. A health older than 8 days counts as not reviewed.",
    at: "Since",
    who: "Account Manager",
    keys: {
      red: ["Red", "critical"],
      amber: ["Amber", "attention"],
      not_reviewed: ["Not reviewed", "attention"],
      green: ["Green"],
    },
  },
  deliverables: {
    title: "This month's deliverables",
    counts:
      "The lines of the signed SOWs of your brands for this month. Behind: more than the alert's share below what was due by yesterday, after the 15th.",
    who: "Account Manager",
    missing: "Not counted yet",
    keys: {
      behind: ["Behind", "critical"],
      open: ["In progress"],
      done: ["Done"],
      not_counted: ["Not counted yet", "attention"],
    },
  },
  "client-issues": {
    title: "Client issues",
    counts: "Client issues of your brands that are not solved.",
    at: "Answer by",
    who: "Owner",
    keys: {
      late: ["Past the time to answer", "critical"],
      open: ["Waiting for an answer", "attention"],
      answered: ["Answered, not solved"],
    },
  },
  "ad-spend": {
    title: "Ad spend today against the daily cap",
    counts:
      "Ad accounts of Agency brands, by the last reading of today. An account that was not read for 3 hours is said, not judged on an old number.",
    at: "Read",
    who: "Owner",
    amount: "pct",
    missing: "Not read in the last 3 hours",
    keys: {
      over: ["Cap reached", "critical"],
      near: ["Near the cap", "attention"],
      within: ["Within the cap"],
      not_read: ["Not read in the last 3 hours", "attention"],
      no_cap: ["No daily cap set", "attention"],
      not_connected: ["Not connected", "critical"],
    },
  },
  "reports-due": {
    title: "Client reports due",
    counts:
      "Reports that were not sent and are late or due in the next 7 days.",
    at: "Due",
    who: "Account Manager",
    keys: {
      late: ["Late", "critical"],
      soon: ["Due in the next 7 days", "attention"],
    },
  },
  renewals: {
    title: "Contract renewals",
    counts:
      "Active client contracts whose renewal day comes within the days of the renewal alert, or went by.",
    at: "Renews",
    who: "Account Manager",
    keys: {
      past: ["Renewal day has passed", "critical"],
      soon: ["Renews soon", "attention"],
    },
  },

  pipeline: {
    title: "Pipeline by stage",
    counts:
      "Deals from lead to onboarding, without duplicates, by the stage they are in. What waits longest in its stage comes first.",
    at: "In this stage since",
    who: "Owner",
    amount: "inr",
    missing: "No expected value",
    keys: Object.fromEntries(
      (
        [
          "lead",
          "contacted",
          "c1",
          "c2",
          "growth_plan",
          "proposal",
          "negotiation",
          "pro_forma",
          "payment",
          "sow",
          "onboarding",
        ] as const
      ).map((stage) => [stage, [enumLabel("opp_stage", stage)] as const]),
    ),
  },
  "calls-unowned": {
    title: "Calls without an owner",
    counts:
      "Planned calls of the next 7 days that nobody claimed, and earlier ones nobody recorded.",
    at: "Planned for",
  },
  "my-calls": {
    title: "My calls",
    counts:
      "Planned calls you own in the next 7 days, and earlier ones that were not recorded.",
    at: "Planned for",
    keys: {
      today: ["Today or not recorded", "attention"],
      later: ["In the next 7 days"],
    },
  },
  "proposals-waiting": {
    title: "Proposals waiting for the client",
    counts: "Proposals that were sent and not answered, of deals still open.",
    at: "Sent",
    who: "Prepared by",
    keys: {
      follow_up_late: ["Follow-up is late", "critical"],
      waiting: ["Waiting for the client"],
    },
  },
  "sows-unsigned": {
    title: "SOWs not signed",
    counts:
      "SOWs that are not signed yet, and deals that were paid and have none.",
    at: "Last change",
    who: "Written by",
    keys: {
      not_written: ["Paid, no SOW written", "critical"],
      draft: ["Being written"],
      in_review: ["Waiting for approval", "attention"],
      approved: ["Approved, not sent", "attention"],
      sent: ["Sent, not signed", "attention"],
    },
  },
  "my-leads": {
    title: "My leads and deals",
    counts: "Leads and deals you own, from lead to onboarding.",
    at: "Yours since",
    keys: {
      not_contacted: ["Not contacted yet", "critical"],
      in_work: ["In work"],
    },
  },
  "follow-ups": {
    title: "Follow-ups due",
    counts:
      "Open deals whose next follow-up or next action is due today or earlier.",
    at: "Due",
    who: "Owner",
    keys: { late: ["Late", "critical"], today: ["Today", "attention"] },
  },
  "leads-unrouted": {
    title: "Leads without an owner",
    counts:
      "Leads that wait for someone to be named, without duplicates and disqualified ones.",
    at: "Came in",
  },
  "invoices-to-send": {
    title: "Invoices to send this month",
    counts:
      "Active client contracts whose invoice for this month is not marked sent.",
    at: "Send by",
    who: "Account Manager",
    keys: {
      late: ["Past the day to send", "critical"],
      due: ["Still to send", "attention"],
    },
  },
  "invoices-unpaid": {
    title: "Unpaid invoices",
    counts:
      "Invoices sent and not fully paid. The amount is what is still open: the total less payments and TDS.",
    at: "Due",
    who: "Account Manager",
    amount: "inr",
    missing: "No total recorded",
    keys: {
      overdue: ["Past the due date", "critical"],
      not_due: ["Not due yet"],
    },
  },
  "payments-month": {
    title: "Payments received this month",
    tone: "neutral",
    counts: "Payments of client brands this month, without cancelled ones.",
    at: "Received",
    amount: "inr",
    missing: "No amount recorded",
  },

  joiners: {
    title: "Joiners",
    counts:
      "Joiner sheets that are not finished, and people who are being onboarded.",
    at: "Joins",
    who: "Manager",
    keys: {
      submitted: ["Waiting for approval", "attention"],
      draft: ["Sheet not finished", "attention"],
      onboarding: ["Being onboarded"],
    },
  },
  "joiner-items": {
    title: "Joiner checklist",
    counts: "Checklist items of joiners that are not done.",
    at: "Due",
    who: "Owner",
    keys: { late: ["Late", "critical"], open: ["Still to do"] },
  },
  "people-changes": {
    title: "People changes",
    counts:
      "People on notice or on leave, whose last day or end of probation comes in the next 30 days.",
    at: "On",
    who: "Manager",
    keys: {
      on_notice: ["On notice", "attention"],
      leaving: ["Leaving in the next 30 days", "attention"],
      probation: ["Probation ends in the next 30 days", "attention"],
      on_leave: ["On long leave"],
    },
  },
  "leave-waiting": {
    title: "Leave waiting for an answer",
    counts:
      "Leave requests nobody has decided. The person's manager decides; while a Team Lead is away, the Business Head or HR.",
    at: "Asked",
    who: "From",
    keys: {
      started: ["The leave begins today or earlier", "critical"],
      waiting: ["Waiting", "attention"],
    },
  },
  "hr-requests": {
    title: "HR requests",
    counts: "Requests to HR that are open or being worked on.",
    at: "Answer by",
    who: "From",
    keys: {
      late: ["Past the time to answer", "critical"],
      open: ["Open", "attention"],
    },
  },
  appraisals: {
    title: "Appraisals",
    counts: "The performance reviews of the current cycle.",
    at: "Due",
    who: "Reviewer",
    keys: {
      late: ["Not written, late", "critical"],
      draft: ["Being written", "attention"],
      submitted: ["Waiting for the person"],
      acknowledged: ["Done"],
    },
  },
  requisitions: {
    title: "Hiring requests",
    counts: "Requisitions that are not filled or cancelled.",
    at: "Raised",
    who: "From",
    keys: {
      open: ["Open"],
      approved: ["Approved, not open yet", "attention"],
      draft: ["Waiting for approval"],
      on_hold: ["On hold"],
    },
  },
  candidates: {
    title: "Candidates by stage",
    counts: "Candidates still in the running for a requisition that runs.",
    at: "In this stage since",
    who: "Owner",
    keys: {
      sourced: ["Sourced"],
      screened: ["Screened"],
      shortlisted: ["Shortlisted"],
      submitted: ["Submitted"],
      interview: ["Interview"],
      offer: ["Offer"],
      accepted: ["Accepted"],
    },
  },
  interviews: {
    title: "Interviews",
    counts:
      "Interviews that were asked for and not booked, and those of the next 7 days.",
    at: "By or on",
    who: "Booked by",
    keys: {
      to_book: ["To book", "attention"],
      booked: ["In the next 7 days"],
    },
  },
  "people-setup": {
    title: "People to set up",
    counts:
      "People who work here and never signed in, or whose role needs a department and has none.",
    at: "Joined",
    keys: {
      not_signed_in: ["Never signed in", "attention"],
      no_department: ["No department", "attention"],
    },
  },

  // The figures at the top of a home (P5 L3, 20261228030000_50_home_figures).
  "my-blocked": {
    title: "My blocked tasks",
    short: "Blocked",
    tone: "critical",
    counts: "Tasks assigned to you that are blocked.",
    at: "Due",
    who: "Needed from",
  },
  "my-review": {
    title: "Waiting for my review",
    counts:
      "Submitted work you can approve now: it names you, someone you cover for, or nobody.",
    at: "Submitted",
    who: "By",
  },
  "scope-open": {
    title: "Open tasks in scope",
    counts: `${IN_SCOPE} Not approved, closed or cancelled.`,
    at: "Due",
    who: "With",
  },
  "scope-overdue": {
    title: "Overdue tasks in scope",
    counts: `${IN_SCOPE} ${DUE_WORK}`,
    at: "Was due",
    who: "With",
  },
  "scope-blocked": {
    title: "Blocked tasks in scope",
    counts: `${IN_SCOPE} Only blocked ones.`,
    at: "Due",
    who: "With",
  },
  "scope-brands": {
    title: "Brands in scope",
    counts: "Brands you can open that have not left.",
    who: "Account Manager",
  },
  "scope-alerts": {
    title: "Open alerts in scope",
    counts:
      "Alerts you can open, not only your own, that are open, acknowledged or snoozed.",
    at: "Raised",
    who: "Owner",
    keys: SEVERITY_KEYS,
  },
  "decisions-open": {
    title: "Open decisions",
    counts: "Decisions you raised or can decide that are still open.",
    at: "Needed by",
    who: "Raised by",
    keys: {
      late: ["Past the needed-by date", "critical"],
      open: ["Not past it"],
    },
  },
  "brands-active": {
    title: "Active client brands",
    counts:
      "Client brands that are active or on notice, each counted once, whatever number of branches works for it.",
    who: "Account Manager",
  },
  "spend-today": {
    title: "Ad spend today",
    counts:
      "What the ad accounts spent today, by their last reading. An account that was not read for 3 hours, is not connected or does not run in rupees is not in the sum and says so.",
    at: "Read",
    who: "Owner",
    amount: "inr",
    missing: "Not in the sum",
    keys: {
      read: ["Read in the last 3 hours"],
      not_read: ["Not read in the last 3 hours", "attention"],
      not_connected: ["Not connected", "critical"],
      other_currency: ["Not in rupees", "attention"],
    },
  },
  "unit-people": {
    title: "People by branch",
    counts:
      "People who work here, by the branch of their department. Management, Shared functions and people without a department are outside the branches.",
    who: "Manager",
  },
  "people-mapped": {
    title: "People and their sign-in",
    counts:
      "People who work here, by whether an account that can sign in belongs to them.",
    at: "Joined",
    keys: {
      mapped: ["With a sign-in"],
      not_mapped: ["Without a sign-in yet", "attention"],
    },
  },
} as const satisfies Readonly<Record<string, TileWords>>;

export type TileId = keyof typeof TILES;

export function isTile(value: string): value is TileId {
  return Object.hasOwn(TILES, value);
}

export const wordsOf = (tile: TileId): TileWords => TILES[tile];

/** A key comes from the address too: only what the list itself names, never what every object has. */
function pick<T>(
  list: Readonly<Record<string, T>> | undefined,
  key: string,
): T | undefined {
  return list && Object.hasOwn(list, key) ? list[key] : undefined;
}

/** The words and tone of a part of a tile. Units, severities and departments are put together from their parts. */
export function keyWords(
  tile: TileId,
  key: string,
  names: Readonly<Record<string, string>> = {},
): { label: string; tone: TileTone } {
  const own = pick(wordsOf(tile).keys, key);
  if (own) return { label: own[0], tone: own[1] ?? "neutral" };
  const [first, second] = key.split(":");
  const place =
    pick(names, first) ?? pick(UNIT_NAMES, first) ?? first.replaceAll("_", " ");
  if (!second) return { label: place, tone: "neutral" };
  const part = pick<readonly [label: string, tone?: TileTone]>(
    tile === "unit-brands" ? wordsOf("brands-health").keys : SEVERITY_KEYS,
    second,
  );
  return {
    label: `${place}, ${(part?.[0] ?? second).toLowerCase()}`,
    tone: part?.[1] ?? "neutral",
  };
}

export const UNIT_NAMES: Readonly<Record<string, string>> = {
  ...Object.fromEntries(BRANCHES.map(({ code, name }) => [code, name])),
  other: "Outside the four units",
};

/** A key as it may stand in an address: lower case words, with at most one ":". */
export function readKey(value: string | undefined): string | null {
  return value && /^[a-z0-9_]{1,40}(:[a-z0-9_]{1,40})?$/.test(value)
    ? value
    : null;
}

/** The list behind a number. */
export function tileHref(tile: TileId, key?: string | null, from = 0): string {
  const query = new URLSearchParams();
  if (key) query.set("key", key);
  if (from > 0) query.set("from", String(from));
  return `/home/${tile}${query.size > 0 ? `?${query}` : ""}`;
}

/** An amount of a tile, whole on the list and short on the tile. Paise are never lost on a list (G-08). */
export function amountText(
  amount: number,
  kind: "inr" | "pct",
  short = false,
): string {
  if (kind === "pct") return `${amount.toLocaleString("en-IN")}%`;
  return short ? formatRupeesCompact(amount) : formatRupees(amount);
}

// ------------------------------------------------------------------ records

/**
 * Pages other tasks still bring. A row's link to one is left out until then.
 */
export const PAGES_TO_COME: readonly string[] = [];

/** An app path from the database, or null for anything else, and for a page that is not there yet. */
export function recordHref(path: string | null): string | null {
  if (!path || !/^\/(?![/\\])[^\\\s]*$/.test(path) || path.includes("//"))
    return null;
  return PAGES_TO_COME.some(
    (page) => path === page || path.startsWith(`${page}/`),
  )
    ? null
    : path;
}

/** Records whose remarks hang on the record itself, so a row can show their badge (G-15). */
const WITH_REMARKS: ReadonlySet<string> = new Set([
  "task",
  "alert",
  "brand",
  "project",
  "opportunity",
  "invoice",
  "ad_account",
  "studio_item",
  "content_item",
  "meeting",
]);
export const hasRemarks = (type: string): boolean => WITH_REMARKS.has(type);

// ------------------------------------------------------------------ sections

export interface SectionWords {
  title: string;
  description?: string;
  tiles: readonly TileId[];
  /** The heading of its first records, in a section that stands in full (DECIDES). */
  listTitle?: string;
  /** Said when nothing is counted at all. */
  empty: string;
  /** Left out when nothing is counted: for people who seldom have any. */
  onlyWhenSome?: boolean;
}

export const SECTIONS = {
  approvals: {
    title: "Waiting for my decision",
    description:
      "What you can decide now, oldest first. Each opens where you decide it.",
    tiles: ["approvals"],
    listTitle: "Waiting longest",
    empty: "Nothing waits for your decision.",
  },
  /** For those who decide only now and then: cover for a colleague, a request of their own team. */
  "approvals-some": {
    title: "Waiting for my decision",
    tiles: ["approvals"],
    listTitle: "Waiting longest",
    empty: "",
    onlyWhenSome: true,
  },
  "decisions-late": {
    title: "Decisions past their date",
    tiles: ["decisions-decider-overdue", "decisions-others-overdue"],
    empty: "No open decision is past its needed-by date.",
  },
  changes: {
    title: "What changed in the last 7 days",
    tiles: ["changes"],
    empty: "Nothing of note changed in the last 7 days.",
  },
  company: {
    title: "Work across the company",
    tiles: [
      "team-overdue",
      "team-review",
      "blockers-age",
      "handoffs-requested",
      "handoffs-overdue",
    ],
    empty: "Nothing is overdue, blocked or waiting.",
  },
  weekly: {
    title: "Weekly summaries",
    tiles: ["weekly-summaries"],
    empty: "No department with a Team Lead owes you a summary this week.",
  },
  "blockers-age": {
    title: "Blockers by age",
    tiles: ["blockers-age"],
    empty: "No open blockers.",
  },
  "brands-health": {
    title: "Client brands by health",
    tiles: ["brands-health"],
    empty: "No client brands yet. Brands you work with show here.",
  },
  deliverables: {
    title: "This month's deliverables",
    tiles: ["deliverables"],
    empty:
      "No deliverables this month. They come from the signed SOWs of your brands.",
  },
  "client-issues": {
    title: "Client issues",
    tiles: ["client-issues"],
    empty: "No open client issues.",
  },
  "ad-spend": {
    title: "Ad spend today against the cap",
    tiles: ["ad-spend"],
    empty: "No ad accounts are entered yet.",
  },
  reports: {
    title: "Client reports due",
    tiles: ["reports-due"],
    empty: "No client report is late or due in the next 7 days.",
  },
  renewals: {
    title: "Renewals",
    tiles: ["renewals"],
    empty: "No contract renews soon.",
  },
  pipeline: {
    title: "Pipeline by stage",
    tiles: ["pipeline"],
    empty: "No open deals.",
  },
  "sales-waiting": {
    title: "Waiting in sales",
    tiles: [
      "leads-unrouted",
      "calls-unowned",
      "proposals-waiting",
      "sows-unsigned",
      "invoices-to-send",
    ],
    empty: "Nothing waits in sales.",
  },
  leads: {
    title: "My leads and follow-ups",
    tiles: ["my-leads", "follow-ups", "my-calls", "proposals-waiting"],
    empty: "No leads or calls of yours yet.",
  },
  routing: {
    title: "Routing and follow-ups",
    tiles: ["leads-unrouted", "follow-ups", "calls-unowned", "my-calls"],
    empty: "No lead waits for an owner and no follow-up is due.",
  },
  client: {
    title: "Contracts and calls",
    tiles: [
      "my-calls",
      "proposals-waiting",
      "sows-unsigned",
      "invoices-to-send",
    ],
    empty: "No calls, proposals, SOWs or invoices wait.",
  },
  quality: {
    title: "Waiting for quality control",
    tiles: ["qc-waiting"],
    empty: "Nothing waits for quality control.",
  },
  capacity: {
    title: "Capacity",
    tiles: ["capacity"],
    empty: "Nobody reports to you yet.",
  },
  people: {
    title: "People and joiners",
    tiles: ["people-changes", "joiners", "joiner-items"],
    empty: "No joiners and no changes in the next 30 days.",
  },
  requests: {
    title: "Leave and HR requests",
    tiles: ["leave-waiting", "hr-requests"],
    empty: "No request waits.",
  },
  appraisals: {
    title: "Appraisals",
    tiles: ["appraisals"],
    empty: "No performance reviews yet.",
  },
  hiring: {
    title: "Hiring",
    tiles: ["requisitions", "candidates", "interviews"],
    empty: "No requisitions or candidates yet.",
  },
  billing: {
    title: "Billing",
    tiles: ["invoices-to-send", "invoices-unpaid", "payments-month"],
    empty: "No invoices to send, none unpaid and no payments this month.",
  },
  "people-setup": {
    title: "People to set up",
    tiles: ["people-setup"],
    empty: "Everyone has signed in and has a department.",
  },
  mine: {
    title: "Remarks and meetings",
    tiles: ["my-remarks", "my-meetings"],
    empty:
      "No remark waits for your answer and no meetings in the next 7 days.",
  },
  "team-work": {
    title: "Team work",
    tiles: ["team-overdue", "team-review"],
    empty: "Nothing is overdue or waiting for review.",
  },
  updates: {
    title: "Daily updates",
    tiles: ["board", "board-missing-7d"],
    empty: "Nobody whose updates you follow must submit one.",
  },
  handoffs: {
    title: "Handoffs",
    tiles: ["handoffs-requested", "handoffs-overdue"],
    empty: "No handoffs are waiting.",
  },
  "decisions-raised": {
    title: "Decisions I raised",
    tiles: ["decisions-owner-overdue"],
    empty: "None is past its needed-by date.",
  },
  "my-tasks": {
    title: "My tasks",
    tiles: [
      "my-open",
      "my-overdue",
      "my-blocked",
      "my-due-today",
      "my-due-week",
      "my-waiting-approval",
    ],
    empty: "No open tasks for you.",
  },
  /** For those whose figures at the top are already their own tasks. */
  "my-week": {
    title: "My tasks",
    tiles: ["my-due-today", "my-due-week", "my-waiting-approval"],
    empty: "Nothing more is due this week.",
  },
  "my-alerts": {
    title: "My open alerts",
    tiles: ["my-alerts"],
    empty: "No open alerts for you.",
  },
} as const satisfies Readonly<Record<string, SectionWords>>;

export type SectionId = keyof typeof SECTIONS;
export const sectionOf = (id: SectionId): SectionWords => SECTIONS[id];

/** Stands high on a home, with its list: often the only way to a decision. Every other section is a line of "More for you". */
export const DECIDES: ReadonlySet<SectionId> = new Set([
  "approvals",
  "approvals-some",
]);

/**
 * The sections of each role's home (docs/04 §2), in order: what the prototype
 * does not have. Each asks only for numbers the database gives the role
 * (tiles.test.ts compares them).
 */
export const ROLE_SECTIONS: Readonly<Record<AppRole, readonly SectionId[]>> = {
  founder: [
    "approvals",
    "changes",
    "company",
    "decisions-late",
    "weekly",
    "updates",
    "mine",
    "my-alerts",
    "my-tasks",
  ],
  business_head: [
    "approvals",
    "changes",
    "company",
    "decisions-late",
    "weekly",
    "updates",
    "mine",
    "my-alerts",
    "my-tasks",
  ],
  digital_marketing_head: [
    "approvals",
    "brands-health",
    "ad-spend",
    "reports",
    "client-issues",
    "deliverables",
    "team-work",
    "blockers-age",
    "handoffs",
    "updates",
    "weekly",
    "decisions-raised",
    "mine",
    "my-alerts",
    "my-tasks",
  ],
  operations_head: [
    "approvals",
    "blockers-age",
    "handoffs",
    "team-work",
    "deliverables",
    "client-issues",
    "quality",
    "updates",
    "weekly",
    "decisions-raised",
    "mine",
    "my-alerts",
    "my-tasks",
  ],
  sales_head: [
    "approvals",
    "pipeline",
    "sales-waiting",
    "renewals",
    "updates",
    "blockers-age",
    "handoffs",
    "decisions-raised",
    "mine",
    "my-alerts",
    "my-week",
  ],
  team_lead: [
    "approvals",
    "quality",
    "capacity",
    "deliverables",
    "client-issues",
    "team-work",
    "updates",
    "blockers-age",
    "handoffs",
    "weekly",
    "decisions-raised",
    "mine",
    "my-alerts",
    "my-tasks",
  ],
  sales_exec: [
    "approvals-some",
    "leads",
    "my-week",
    "mine",
    "my-alerts",
    "blockers-age",
    "handoffs",
  ],
  sales_ops: [
    "approvals-some",
    "routing",
    "my-week",
    "mine",
    "my-alerts",
    "blockers-age",
    "handoffs",
  ],
  account_manager: [
    "approvals",
    "brands-health",
    "deliverables",
    "client-issues",
    "reports",
    "renewals",
    "client",
    "decisions-raised",
    "my-week",
    "mine",
    "my-alerts",
    "blockers-age",
    "handoffs",
  ],
  employee: [
    "approvals-some",
    "my-week",
    "mine",
    "my-alerts",
    "blockers-age",
    "handoffs",
  ],
  hr: [
    "approvals-some",
    "people",
    "requests",
    "appraisals",
    "updates",
    "my-week",
    "mine",
    "my-alerts",
  ],
  talent: ["approvals-some", "hiring", "my-week", "mine", "my-alerts"],
  finance: ["approvals-some", "billing", "my-week", "mine", "my-alerts"],
  portal_admin: ["people-setup", "my-tasks", "mine", "my-alerts"],
};

// ------------------------------------------------------------------ figures

export interface Figure {
  /** Its words on the strip; the list behind it has its own (TILES). */
  label: string;
  tile: TileId;
  /** Only this part of the tile. */
  key?: string;
  /** The sum in paise instead of how many. */
  money?: boolean;
  /** Red when it is above 0. */
  hot?: boolean;
}

const COMPANY_FIGURES: readonly Figure[] = [
  { label: "Active brands", tile: "brands-active" },
  { label: "Monthly billing", tile: "unit-revenue", money: true },
  { label: "Ad spend today", tile: "spend-today", money: true },
  { label: "Overdue", tile: "unit-overdue", hot: true },
  { label: "Blocked", tile: "scope-blocked", hot: true },
  { label: "Alerts", tile: "scope-alerts", hot: true },
  { label: "Decisions open", tile: "decisions-open" },
];
const LEAD_FIGURES: readonly Figure[] = [
  { label: "Open tasks in scope", tile: "scope-open" },
  { label: "Brands in scope", tile: "scope-brands" },
  { label: "Overdue", tile: "scope-overdue", hot: true },
  { label: "Blocked", tile: "scope-blocked", hot: true },
  { label: "Alerts", tile: "scope-alerts", hot: true },
  { label: "Waiting for my review", tile: "my-review" },
];
const own = (brands?: string, reviews = false): readonly Figure[] => [
  { label: "My open tasks", tile: "my-open" },
  ...(brands ? [{ label: brands, tile: "scope-brands" } as const] : []),
  { label: "Overdue", tile: "my-overdue", hot: true },
  { label: "Blocked", tile: "my-blocked", hot: true },
  { label: "Alerts", tile: "scope-alerts", hot: true },
  ...(reviews
    ? [{ label: "Waiting for my review", tile: "my-review" } as const]
    : []),
];

/**
 * The strip at the top of each home (P5 L3), in the order of the prototype.
 * "Waiting for my review" is left out for roles that can approve no task
 * (Sales, Talent, Finance): the database has no such number for them. The Head
 * of Sales and HR check the work of Sales and of Talent (Q-48).
 */
export const ROLE_FIGURES: Readonly<Record<AppRole, readonly Figure[]>> = {
  founder: COMPANY_FIGURES,
  business_head: COMPANY_FIGURES,
  digital_marketing_head: LEAD_FIGURES,
  operations_head: LEAD_FIGURES,
  team_lead: LEAD_FIGURES,
  sales_head: own("Brands in scope", true),
  sales_ops: own("Brands in scope"),
  sales_exec: own(),
  account_manager: own("My brands", true),
  employee: own("My brands", true),
  hr: own(undefined, true),
  talent: own(),
  finance: own(),
  portal_admin: [
    { label: "Mapped employees", tile: "people-mapped", key: "mapped" },
    {
      label: "Never signed in",
      tile: "people-setup",
      key: "not_signed_in",
      hot: true,
    },
  ],
};
