import { daysBetween } from "@/app/(app)/decisions/_lib/days";
import type { AppRole, EnumValue } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { isTop } from "@/lib/top";

/**
 * Hiring (docs/02 F21, docs/04 §3): the shapes the pages share. Nothing here
 * decides access: the database does (G-04).
 */

export type Stage = EnumValue<"candidate_stage">;
export type RequisitionStatus = EnumValue<"requisition_status">;

export interface Place {
  id: string;
  name: string;
}

/** Who opens /hiring, who raises a requisition, and who approves one (UI only). */
export const HIRING_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "team_lead",
  "hr",
  "talent",
];
export const raisesRequisitions = (role: AppRole) =>
  isTop(role) || role === "talent" || role === "team_lead";
export const approvesRequisitions = (role: AppRole) => isTop(role);
/** Talent, the Business Head and the Founder move an approved requisition and edit a candidate's details. */
export const runsHiring = (role: AppRole) => isTop(role) || role === "talent";
/** docs/04 §6: the hiring Team Lead does not read a candidate's email. */
export const readsEmails = (role: AppRole) => role !== "team_lead";

export interface Requisition {
  id: string;
  role_title: string;
  skills: string | null;
  urgency: EnumValue<"priority">;
  reason: string | null;
  status: RequisitionStatus;
  department: Place | null;
  /** Who leads the department now: they get the candidates (docs/02 F21). */
  manager: Place | null;
  requester: Place | null;
  approver: Place | null;
  /** Raised by the reader, who may take a draft back. */
  own: boolean;
  approved_at: string | null;
  first_shortlist_on: string | null;
  decision_note: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
  /** The stage of each candidate on it. */
  stages: Stage[];
}

export interface RequisitionEvent {
  id: string;
  /** changed: the role, department or reason; adjusted: the skills or urgency. */
  kind: "raised" | "changed" | "adjusted" | "moved";
  at: string;
  person: Place | null;
  to_status: RequisitionStatus | null;
  details: string | null;
}

/** Who last changed what was asked for, when that was after it was raised. */
export const lastChange = (events: readonly RequisitionEvent[]) =>
  events
    .filter((e) => e.kind === "changed")
    .reduce<RequisitionEvent | null>(
      (last, e) => (last && last.at > e.at ? last : e),
      null,
    );

export const REQUISITION_MOVES: Readonly<
  Record<RequisitionStatus, readonly RequisitionStatus[]>
> = {
  draft: [],
  approved: ["open", "on_hold", "cancelled"],
  open: ["filled", "on_hold", "cancelled"],
  on_hold: ["open", "cancelled"],
  filled: ["open"],
  cancelled: [],
};
export const isClosed = (status: RequisitionStatus) =>
  status === "filled" || status === "cancelled";
export const takesCandidates = (status: RequisitionStatus) =>
  status === "approved" || status === "open";

export const STEPS: readonly Stage[] = [
  "sourced",
  "screened",
  "shortlisted",
  "submitted",
  "interview",
  "offer",
  "accepted",
  "joined",
];
export const isOut = (stage: Stage) =>
  stage === "rejected" || stage === "withdrawn";

/**
 * The five columns of the page (P:1481): the steps in between count where the
 * prototype has them. Rejected and withdrawn are in none.
 */
export const FUNNEL: readonly { label: string; stages: readonly Stage[] }[] = [
  { label: "Sourced", stages: ["sourced", "screened"] },
  { label: "Shortlisted", stages: ["shortlisted", "submitted"] },
  { label: "Interview", stages: ["interview"] },
  { label: "Offer", stages: ["offer", "accepted"] },
  { label: "Joined", stages: ["joined"] },
];

/** For how long a requisition has been open: from its approval until it was closed, or until now. */
export function openFor(
  r: Pick<Requisition, "status" | "approved_at" | "closed_at">,
  now = new Date(),
): string {
  if (!r.approved_at)
    return r.status === "draft" ? "Not approved yet" : "Never approved";
  const end = isClosed(r.status) ? r.closed_at : now;
  if (end === null) return "Closing day not recorded";
  const days = Math.max(
    0,
    daysBetween(istDateKey(r.approved_at), istDateKey(end)),
  );
  return days === 1 ? "1 day" : `${days} days`;
}

export interface MoveNeeds {
  why: boolean;
  day: { label: string; required: boolean } | null;
}

/** What a move asks for besides the stage; the database checks the same. */
export function moveNeeds(from: Stage, to: Stage): MoveNeeds {
  const back =
    !isOut(from) && !isOut(to) && STEPS.indexOf(to) < STEPS.indexOf(from);
  const day =
    to === "interview" && !back
      ? { label: "Hold the interview by", required: false }
      : to === "offer" && !back
        ? { label: "Offer made on (empty: today)", required: false }
        : to === "accepted" && from === "offer"
          ? { label: "Joins on", required: true }
          : to === "joined"
            ? { label: "Joined on (empty: the agreed day)", required: false }
            : null;
  return { why: isOut(to) || back, day };
}

export interface CandidateRow {
  id: string;
  name: string;
  source: string | null;
  stage: Stage;
  stage_at: string | null;
  joining_on: string | null;
  cleared_at: string | null;
  owner: Place | null;
  requisition: {
    id: string;
    role_title: string;
    status: RequisitionStatus;
  } | null;
}
export interface Candidate extends CandidateRow {
  /** Null when not recorded; undefined when the reader may not see it. */
  email: string | null | undefined;
  consent_on: string | null;
  offer_issued_on: string | null;
  offer_accepted: boolean | null;
  created_at: string;
}

/**
 * The next step of a candidate for the reader, to offer it in a list. It
 * repeats private.next_stages for the way forward only; the database decides
 * again when it is pressed (G-04). `asks`: the step has a day to fill in, so
 * it is done on the candidate's page.
 */
export function nextStep(
  role: AppRole,
  c: Pick<CandidateRow, "stage" | "cleared_at" | "requisition">,
): { to: Stage; asks: boolean } | null {
  const to = isOut(c.stage) ? undefined : STEPS[STEPS.indexOf(c.stage) + 1];
  if (!to || c.cleared_at !== null || !c.requisition) return null;
  const late = to === "offer" || to === "accepted" || to === "joined";
  const may =
    isTop(role) ||
    (role === "talent" && to !== "joined") ||
    (role === "hr" && (to === "accepted" || to === "joined")) ||
    (role === "team_lead" && !late);
  const open =
    to === "joined" ||
    (to === "accepted"
      ? c.requisition.status !== "cancelled"
      : takesCandidates(c.requisition.status));
  return may && open ? { to, asks: moveNeeds(c.stage, to).day !== null } : null;
}

/** How long at the stage, in Indian calendar days. */
export function stageAge(stageAt: string | null, now = new Date()): string {
  if (!stageAt) return "since a day not recorded";
  const days = daysBetween(istDateKey(stageAt), istDateKey(now));
  if (days <= 0) return "since today";
  return days === 1 ? "for 1 day" : `for ${days} days`;
}

export interface HistoryRow {
  moved_at: string;
  from_stage: Stage | null;
  to_stage: Stage;
  moved_by_name: string | null;
  note: string | null;
}

export const RECOMMENDATIONS = [
  "strong_yes",
  "yes",
  "no",
  "strong_no",
] as const;
export type Recommendation = (typeof RECOMMENDATIONS)[number];
export const RECOMMENDATION_LABEL: Readonly<Record<Recommendation, string>> = {
  strong_yes: "Strong yes",
  yes: "Yes",
  no: "No",
  strong_no: "Strong no",
};

export interface PanelMember {
  person_id: string;
  name: string | null;
  sent_at: string | null;
  /** Null while not sent, or while the reader has not sent their own yet. */
  recommendation: Recommendation | null;
  notes: string | null;
}
export interface Interview {
  interview_id: string;
  candidate_id: string;
  candidate_name: string;
  requisition_id: string;
  role_title: string;
  wanted_by: string | null;
  asked_at: string;
  meeting_id: string | null;
  starts_at: string | null;
  ends_at: string | null;
  location: string | null;
  status: "waiting" | "scheduled" | "done" | "cancelled";
  organizer_id: string | null;
  organizer_name: string | null;
  /** The reader may open the meeting in the calendar. */
  can_open: boolean;
  /** What a form that changes it was filled from. */
  version: string;
  panel: PanelMember[];
}

export const started = (i: Pick<Interview, "starts_at">, now = Date.now()) =>
  i.starts_at !== null && Date.parse(i.starts_at) <= now;

/** The reader is an interviewer who has not sent feedback. */
export const owesFeedback = (i: Interview, me: string) =>
  i.status !== "cancelled" &&
  i.panel.some((p) => p.person_id === me && p.sent_at === null);

export const isMine = (i: Interview, me: string) =>
  i.organizer_id === me || i.panel.some((p) => p.person_id === me);

export function interviewWord(i: Interview, now = Date.now()): string {
  if (i.status === "cancelled") return "Cancelled";
  if (i.status === "waiting") return "To be booked";
  if (!started(i, now)) return "Booked";
  const sent = i.panel.filter((p) => p.sent_at !== null).length;
  return sent === i.panel.length
    ? "Feedback is in"
    : `Feedback: ${sent} of ${i.panel.length}`;
}

export interface CapacityGap {
  department_id: string;
  department_name: string;
  people: number;
  since: string;
  detail: string;
  role_title: string | null;
  waiting: number;
}

/** What a requisition raised from a capacity alert starts with (docs/02 F21): never who is overloaded. */
export function fromCapacity(gap: CapacityGap) {
  const who = gap.people === 1 ? "1 person" : `${gap.people} people`;
  return {
    department_id: gap.department_id,
    role_title: gap.role_title ?? "",
    reason: `Capacity alert for ${who} in ${gap.department_name}: ${gap.detail}`,
  };
}
