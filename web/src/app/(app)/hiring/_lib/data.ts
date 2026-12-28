import {
  person,
  PERSON_EMBED,
  type PersonEmbed,
} from "@/app/(app)/decisions/_lib/registers";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { TOP_ROLES } from "@/lib/top";
import { inMenuOrder } from "@/lib/units";
import {
  type Candidate,
  type CandidateRow,
  type CapacityGap,
  HIRING_ROLES,
  type HistoryRow,
  type Interview,
  type Place,
  raisesRequisitions,
  readsEmails,
  type Requisition,
  type RequisitionEvent,
  type Stage,
} from "./model";

/**
 * Hiring reads, as the signed-in person: RLS and the functions of
 * 20261226070000_31_hiring.sql decide every row and text (docs/04 §3, §6).
 * Null from a list means the read failed, never "nothing there". Whoever has
 * no part in hiring is told no, and the database is not asked.
 */

export const LIST_LIMIT = 500;

const REQUISITION =
  "id, role_title, skills, urgency, reason, status, requested_by, approved_at, " +
  "first_shortlist_on, decision_note, closed_at, created_at, updated_at, " +
  `department:departments!requisitions_department_id_fkey(id, name, lead:people!departments_lead_person_id_fkey(${PERSON_EMBED})), ` +
  `requester:people!requisitions_requested_by_fkey(${PERSON_EMBED}), ` +
  `approver:people!requisitions_approved_by_fkey(${PERSON_EMBED}), ` +
  "candidates!candidates_requisition_id_fkey(stage)";

type RawRequisition = Omit<
  Requisition,
  "department" | "manager" | "requester" | "approver" | "own" | "stages"
> & {
  department: (Place & { lead?: PersonEmbed | null }) | null;
  requested_by: string | null;
  requester: PersonEmbed | null;
  approver: PersonEmbed | null;
  candidates: { stage: Stage | null }[];
};

function toRequisition(raw: RawRequisition, me: string): Requisition {
  const { requested_by, candidates, department, ...rest } = raw;
  return {
    ...rest,
    department: department && { id: department.id, name: department.name },
    manager: person(department?.lead ?? null),
    urgency: rest.urgency ?? "normal",
    status: rest.status ?? "draft",
    requester: person(raw.requester),
    approver: person(raw.approver),
    own: requested_by === me,
    stages: (candidates ?? []).map((c) => c.stage ?? "sourced"),
  };
}

export async function loadRequisitions(
  closed: boolean,
): Promise<{ rows: Requisition[]; cut: boolean } | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("requisitions")
    .select(REQUISITION)
    .in(
      "status",
      closed
        ? ["filled", "cancelled"]
        : ["draft", "approved", "open", "on_hold"],
    )
    .order("created_at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  const rows = (data as unknown as RawRequisition[]).map((r) =>
    toRequisition(r, me.person.id),
  );
  return { rows, cut: rows.length >= LIST_LIMIT };
}

export async function loadRequisition(
  id: string,
): Promise<Requisition | null | "error"> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("requisitions")
    .select(REQUISITION)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  return data
    ? toRequisition(data as unknown as RawRequisition, me.person.id)
    : null;
}

/** What happened to a requisition, newest first. */
export async function loadRequisitionEvents(
  id: string,
): Promise<RequisitionEvent[] | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("requisition_events")
    .select(
      `id, kind, at, to_status, details, person:people!requisition_events_person_id_fkey(${PERSON_EMBED})`,
    )
    .eq("requisition_id", id)
    .order("at", { ascending: false })
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  return (
    data as unknown as (Omit<RequisitionEvent, "person"> & {
      person: PersonEmbed | null;
    })[]
  ).map((e) => ({ ...e, person: person(e.person) }));
}

/** Departments with an open capacity alert the reader sees and may hire for. */
export async function loadCapacityGaps(): Promise<CapacityGap[] | null> {
  const me = await requireMe();
  if (!raisesRequisitions(me.role)) return [];
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("capacity_gaps");
  return error || !Array.isArray(data) ? null : (data as CapacityGap[]);
}

/** The departments the reader may raise a requisition for. */
export async function loadDepartments(): Promise<Place[] | null> {
  const me = await requireMe();
  if (!raisesRequisitions(me.role)) return [];
  const supabase = await createClient();
  const { data: rows, error } = await supabase
    .from("departments")
    .select("id, code, name")
    .neq("active", false);
  if (error || !rows) return null;
  const data = inMenuOrder(rows).map(({ id, name }): Place => ({ id, name }));
  if (me.role !== "team_lead") return data;
  const may = await Promise.all(
    data.map((d) =>
      supabase.rpc("can_edit_requisition", { p_department_id: d.id }),
    ),
  );
  if (may.some((m) => m.error)) return null;
  return data.filter((_, i) => may[i]?.data === true);
}

const CANDIDATE =
  "id, name, source, stage, stage_at, joining_on, cleared_at, " +
  `owner:people!candidates_owner_id_fkey(${PERSON_EMBED}), ` +
  "requisition:requisitions!candidates_requisition_id_fkey(id, role_title, status)";
const DETAILS = ", consent_on, offer_issued_on, offer_accepted, created_at";

type Raw<T> = Omit<T, "owner" | "stage"> & {
  owner: PersonEmbed | null;
  stage: Stage | null;
};
function toCandidate<T extends CandidateRow>(raw: Raw<T>): T {
  return {
    ...raw,
    stage: raw.stage ?? "sourced",
    owner: person(raw.owner),
  } as unknown as T;
}

/** Candidates in process, or out, of one requisition or all of them. Their email is never read for a list. */
export async function loadCandidates(options: {
  requisition: string | null;
  out: boolean;
}): Promise<{ rows: CandidateRow[]; cut: boolean } | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  let query = supabase.from("candidates").select(CANDIDATE);
  if (options.requisition)
    query = query.eq("requisition_id", options.requisition);
  query = options.out
    ? query.in("stage", ["rejected", "withdrawn"])
    : query.not("stage", "in", "(rejected,withdrawn)");
  const { data, error } = await query
    .order("stage_at", { ascending: false, nullsFirst: false })
    .order("id")
    .limit(LIST_LIMIT);
  if (error || !data) return null;
  const rows = (data as unknown as Raw<CandidateRow>[]).map((r) =>
    toCandidate<CandidateRow>(r),
  );
  return { rows, cut: rows.length >= LIST_LIMIT };
}

export async function loadCandidate(
  id: string,
): Promise<Candidate | null | "error"> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const [row, contact] = await Promise.all([
    supabase
      .from("candidates")
      .select(CANDIDATE + DETAILS)
      .eq("id", id)
      .maybeSingle(),
    readsEmails(me.role)
      ? supabase
          .from("candidates_public")
          .select("email")
          .eq("id", id)
          .maybeSingle()
      : null,
  ]);
  if (row.error || contact?.error) return "error";
  if (!row.data) return null;
  return {
    ...toCandidate<Candidate>(row.data as unknown as Raw<Candidate>),
    email: contact
      ? ((contact.data?.email as string | null | undefined) ?? null)
      : undefined,
  };
}

export interface CandidateReach {
  /** The stages the reader may move them to now. */
  moves: Stage[];
  history: HistoryRow[];
  interviews: Interview[];
  /** Who may interview; empty for whoever does not book. */
  interviewers: Place[];
}

export async function loadCandidateReach(
  id: string,
): Promise<CandidateReach | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const [moves, history, interviews, interviewers] = await Promise.all([
    supabase.rpc("candidate_moves", { p_id: id }),
    supabase.rpc("candidate_history", { p_candidate_id: id }),
    supabase.rpc("hiring_interviews", { p_candidate_id: id }),
    raisesRequisitions(me.role)
      ? supabase.rpc("hiring_interviewers", { p_candidate_id: id })
      : { data: [], error: null },
  ]);
  if (
    moves.error ||
    history.error ||
    interviews.error ||
    interviewers.error ||
    !Array.isArray(history.data) ||
    !Array.isArray(interviews.data)
  )
    return null;
  return {
    moves: (moves.data ?? []) as Stage[],
    history: history.data as HistoryRow[],
    interviews: interviews.data as Interview[],
    interviewers: (interviewers.data ?? []) as Place[],
  };
}

/** Interviews of the last 90 days and ahead, of the candidates the reader sees. */
export async function loadInterviews(): Promise<Interview[] | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hiring_interviews");
  return error || !Array.isArray(data) ? null : (data as Interview[]);
}

/** Who can be a candidate's recruiter. */
export async function loadRecruiters(): Promise<Place[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select(PERSON_EMBED)
    .in("role", ["talent", ...TOP_ROLES])
    .neq("employment_status", "exited")
    .order("full_name")
    .limit(200);
  return error || !data
    ? null
    : (data as PersonEmbed[]).flatMap((p) => person(p) ?? []);
}

/** The candidate behind an interview's meeting, for whoever may see the candidate (RLS). */
export async function loadInterviewCandidate(
  meetingId: string,
): Promise<string | null> {
  const me = await requireMe();
  if (!HIRING_ROLES.includes(me.role)) return null;
  const supabase = await createClient();
  const { data } = await supabase
    .from("interviews")
    .select("candidate_id")
    .eq("meeting_id", meetingId)
    .maybeSingle();
  return (data?.candidate_id as string | undefined) ?? null;
}
