import {
  type CalendarStatus,
  loadCalendarStatus,
  type MeetingRow,
} from "@/app/(app)/calendar/_lib/data";
import { requireMe } from "@/lib/auth/require-me";
import type { AppRole, EnumValue } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import type { Seen } from "./approval-values";
import { salesAccess } from "./access";
import {
  currentSow,
  loadSowSeen,
  SOW_APPROVAL_COLUMNS,
  SOW_WAITING,
  type SowStatus,
} from "./sow-approval";
import { SHOWS, type Show, type Stage, type StageCheck } from "./stages";

/**
 * Sales reads, as the signed-in person: RLS decides every row and the
 * *_public views leave out the contacts and prices the person may not see
 * (G-04, docs/04 §6), so they never reach the page. Null, or state "error",
 * means the database could not answer.
 */

export type Names = Record<string, string>;

export interface PipelineRow {
  id: string;
  code: string;
  company_name: string;
  stage: Stage;
  stage_entered_at: string | null;
  owner_id: string | null;
  account_manager_id: string | null;
  services_interested: string[] | null;
  expected_monthly_value: number | null;
  next_action: string | null;
  next_action_due_on: string | null;
  lost_at_stage: Stage | null;
  lost_reason: string | null;
  nurture_until: string | null;
  follow_up_on: string | null;
  brand_id: string | null;
}

export const PIPELINE_LIMIT = 500;

const PIPELINE_COLUMNS =
  "id, code, company_name, stage, stage_entered_at, owner_id, account_manager_id, services_interested, " +
  "expected_monthly_value, next_action, next_action_due_on, lost_at_stage, lost_reason, nurture_until, follow_up_on, brand_id";

export async function loadPipeline(
  show: Show,
  /** Only the deals this person owns or manages. */
  mine = false,
): Promise<{ rows: PipelineRow[]; names: Names; cut: boolean } | null> {
  const me = await requireMe();
  const stages = SHOWS.find((item) => item.id === show)?.stages ?? [];
  const db = await createClient();
  let query = db
    .from("opportunities")
    .select(PIPELINE_COLUMNS)
    .in("stage", [...stages]);
  // A marked duplicate (P2-T09) is not an open deal; it stays under All.
  if (show === "open") query = query.is("duplicate_of", null);
  if (mine)
    query = query.or(
      `owner_id.eq.${me.person.id},account_manager_id.eq.${me.person.id}`,
    );
  const { data, error } = await query
    .order("stage_entered_at", { ascending: true })
    .order("code", { ascending: true })
    .limit(PIPELINE_LIMIT + 1);
  if (error || !data) return null;
  const all = data as unknown as PipelineRow[];
  const rows = all.slice(0, PIPELINE_LIMIT);
  const names = await namesOf(
    rows.flatMap((row) => [row.owner_id, row.account_manager_id]),
  );
  return { rows, names, cut: all.length > PIPELINE_LIMIT };
}

/** Names by id. Someone the reader may not see is left out. */
export async function namesOf(ids: readonly (string | null)[]): Promise<Names> {
  await requireMe();
  const unique = [...new Set(ids.filter((id): id is string => id !== null))];
  const names: Names = {};
  const db = await createClient();
  // In parts, so a long list never makes a request URL too long.
  for (let at = 0; at < unique.length; at += 100) {
    const { data } = await db
      .from("people")
      .select("id, full_name, display_name")
      .in("id", unique.slice(at, at + 100));
    for (const row of data ?? [])
      names[row.id] = row.display_name || row.full_name;
  }
  return names;
}

async function serviceNamesOf(codes: readonly string[]): Promise<Names> {
  if (codes.length === 0) return {};
  const db = await createClient();
  const { data } = await db
    .from("services")
    .select("code, name")
    .in("code", [...new Set(codes)]);
  return Object.fromEntries((data ?? []).map((row) => [row.code, row.name]));
}

/** "soon" is today and tomorrow, for the home: without earlier calls nobody recorded. */
export type CallWindow = "today" | "tomorrow" | "week" | "soon";

export interface PlannedCall {
  id: string;
  kind: EnumValue<"call_kind">;
  scheduled_at: string;
  owner_id: string | null;
  deal: {
    id: string;
    code: string;
    company_name: string;
    /** The lead's owner. */
    owner_id: string | null;
    /** services.code. */
    services_interested: string[] | null;
  } | null;
}

const DAY = 86_400_000;
export const CALLS_LIMIT = 100;

/** The first and last moment of a window of India days (IST has no daylight saving). */
export function callWindow(
  which: CallWindow,
  now: Date,
): { from: string | null; to: string } {
  const start = Date.parse(`${istDateKey(now)}T00:00:00+05:30`);
  const iso = (ms: number) => new Date(ms).toISOString();
  if (which === "tomorrow")
    return { from: iso(start + DAY), to: iso(start + 2 * DAY) };
  if (which === "soon") return { from: iso(start), to: iso(start + 2 * DAY) };
  // Today and this week also hold earlier calls nobody has recorded yet.
  return { from: null, to: iso(start + (which === "today" ? 1 : 7) * DAY) };
}

export async function loadPlannedCalls(
  which: CallWindow,
  now: Date,
): Promise<{
  calls: PlannedCall[];
  names: Names;
  /** The names of the services asked for, by code. */
  services: Names;
  cut: boolean;
} | null> {
  await requireMe();
  const { from, to } = callWindow(which, now);
  const db = await createClient();
  let query = db
    .from("calls")
    .select(
      "id, kind, scheduled_at, owner_id, deal:opportunities(id, code, company_name, owner_id, services_interested)",
    )
    .not("opportunity_id", "is", null)
    .in("status", ["scheduled", "rescheduled"])
    .lt("scheduled_at", to);
  if (from) query = query.gte("scheduled_at", from);
  // The latest first, so many old calls never push out today's; shown in time order.
  const { data, error } = await query
    .order("scheduled_at", { ascending: false })
    .limit(CALLS_LIMIT + 1);
  if (error || !data) return null;
  const calls = (data as unknown as PlannedCall[])
    .slice(0, CALLS_LIMIT)
    .reverse();
  const [names, services] = await Promise.all([
    namesOf(
      calls.flatMap((call) => [call.owner_id, call.deal?.owner_id ?? null]),
    ),
    serviceNamesOf(calls.flatMap((c) => c.deal?.services_interested ?? [])),
  ]);
  return { calls, names, services, cut: data.length > CALLS_LIMIT };
}

export interface Deal extends PipelineRow {
  contact_name: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  source: EnumValue<"lead_source">;
  source_detail: string | null;
  city: string | null;
  qualification: EnumValue<"qualification"> | null;
  expected_term_months: number | null;
  first_contacted_at: string | null;
  won_at: string | null;
  competitor_context: string | null;
  duplicate_of: string | null;
  updated_at: string;
}

export interface Call {
  id: string;
  kind: EnumValue<"call_kind">;
  status: EnumValue<"call_status">;
  scheduled_at: string;
  held_at: string | null;
  owner_id: string | null;
  notes: Record<string, unknown> | null;
  notes_complete: boolean | null;
  decisions: string | null;
  next_action: string | null;
  next_follow_up_at: string | null;
  updated_at: string;
  /** Its meeting in the calendar (docs/02 F16); `meeting` is null to someone who may not see it. */
  meeting_id?: string | null;
  meeting?: CallMeeting | null;
}

export type CallMeeting = Pick<
  MeetingRow,
  "id" | "title" | "status" | "meet_url" | "gcal_synced_at" | "gcal_error"
>;

export interface CallField {
  key: string;
  label: string;
}

export interface GrowthPlan {
  id: string;
  version: number | null;
  prepared_by: string | null;
  presented_by: string | null;
  presented_on: string | null;
  summary: string | null;
  proposed_actions: string | null;
  file_url: string | null;
  status: string | null;
  updated_at: string;
}

export interface FollowUp {
  id: string;
  proposal_id: string;
  at: string;
  channel: EnumValue<"contact_channel">;
  outcome: string;
  next_follow_up_on: string | null;
  created_by: string | null;
}

export interface Proposal {
  id: string;
  version: number;
  status: EnumValue<"proposal_status">;
  value: number | null;
  monthly_value: number | null;
  term_months: number | null;
  services: string[] | null;
  below_billing_rule: boolean | null;
  file_url: string | null;
  brief_sent_at: string | null;
  sent_at: string | null;
  valid_until: string | null;
  decision_due_on: string | null;
  follow_up_due_on: string | null;
  created_by: string | null;
  updated_at: string;
}

export interface SowLine {
  id: string;
  sow_id: string;
  service_id: string;
  deliverable: string;
  quantity_per_month: number | null;
  unit: string | null;
  owner_department_id: string | null;
  timeline: string | null;
  exclusions: string | null;
  acceptance_criteria: string | null;
  goal_metric: string | null;
  updated_at: string;
}

export interface Sow {
  id: string;
  version: number;
  status: SowStatus;
  written_by: string | null;
  file_url: string | null;
  start_on: string | null;
  end_on: string | null;
  review_requested_at: string | null;
  approved_by: string | null;
  approved_at: string | null;
  sent_on: string | null;
  signed_on: string | null;
  signed_file_url: string | null;
  client_signatory: string | null;
  reporting_cadence: string | null;
  updated_at: string;
}

export interface Contract {
  id: string;
  number: string | null;
  pricing_model: EnumValue<"pricing_model">;
  status: EnumValue<"contract_status">;
  start_on: string;
  end_on: string | null;
  term_months: number | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
  performance_terms: unknown;
  renewal_on: string | null;
  signed_on: string | null;
  signed_deed_url: string | null;
  below_billing_rule: boolean | null;
  end_decided_at: string | null;
  updated_at: string;
}

export interface ContractLine {
  id: string;
  contract_id: string;
  service_id: string;
  service_name: string | null;
  monthly_fee: number | null;
  one_time_fee: number | null;
  start_on: string | null;
  end_on: string | null;
  updated_at: string;
}

export interface Invoice {
  id: string;
  kind: EnumValue<"invoice_kind">;
  number: string | null;
  total: number | null;
  status: EnumValue<"invoice_status">;
  sent_on: string | null;
  paid_on: string | null;
}

export interface StageMove {
  id: string;
  from_stage: Stage | null;
  to_stage: Stage;
  changed_by: string | null;
  changed_at: string;
  note: string | null;
}

export interface Option {
  value: string;
  label: string;
}

export interface DealPage {
  deal: Deal;
  brandName: string | null;
  checks: StageCheck[];
  moves: StageMove[];
  calls: Call[];
  callFields: Partial<Record<EnumValue<"call_kind">, CallField[]>>;
  /** Asked only when a call has a meeting. */
  calendar?: CalendarStatus | null;
  plans: GrowthPlan[];
  proposals: Proposal[];
  followUps: FollowUp[];
  sows: Sow[];
  sowLines: SowLine[];
  /** What this person would approve now; null when nothing waits for them, or it could not be loaded. */
  sowSeen: Seen | null;
  contracts: Contract[];
  contractLines: ContractLine[];
  invoices: Invoice[];
  names: Names;
  services: { id: string; code: string; name: string }[];
  departments: { id: string; code: string; name: string }[];
  people: { id: string; name: string; role: AppRole }[];
}

export type DealLoad =
  ({ state: "found" } & DealPage) | { state: "missing" } | { state: "error" };

const DEAL_COLUMNS =
  PIPELINE_COLUMNS +
  ", contact_name, contact_email, contact_phone, source, source_detail, city, qualification, " +
  "expected_term_months, first_contacted_at, won_at, competitor_context, duplicate_of, updated_at";

/** A deal by code with everything its page shows. "missing" covers both "no such deal" and "not yours to see". */
export async function loadDeal(code: string): Promise<DealLoad> {
  const me = await requireMe();
  const access = salesAccess(me.role);
  const db = await createClient();
  const found = await db
    .from("opportunities_public")
    .select(DEAL_COLUMNS)
    .eq("code", code)
    .maybeSingle();
  if (found.error) return { state: "error" };
  if (!found.data) return { state: "missing" };
  const deal = found.data as unknown as Deal;

  const [
    checks,
    moves,
    calls,
    plans,
    proposals,
    sows,
    contracts,
    services,
    departments,
    people,
    brand,
    invoices,
  ] = await Promise.all([
    db.rpc("opportunity_stage_checks", { p_opportunity_id: deal.id }),
    db
      .from("opportunity_stage_history")
      .select("id, from_stage, to_stage, changed_by, changed_at, note")
      .eq("opportunity_id", deal.id)
      .order("changed_at", { ascending: true })
      .order("created_at", { ascending: true }),
    db
      .from("calls")
      .select(
        "id, kind, status, scheduled_at, held_at, owner_id, notes, notes_complete, decisions, next_action, next_follow_up_at, updated_at, " +
          "meeting_id, meeting:meetings!calls_meeting_id_fkey(id, title, status, meet_url, gcal_synced_at, gcal_error)",
      )
      .eq("opportunity_id", deal.id)
      .order("scheduled_at", { ascending: true }),
    db
      .from("growth_plans")
      .select(
        "id, version, prepared_by, presented_by, presented_on, summary, proposed_actions, file_url, status, updated_at",
      )
      .eq("opportunity_id", deal.id)
      .order("version", { ascending: false }),
    db
      .from("proposals_public")
      .select(
        "id, version, status, value, monthly_value, term_months, services, below_billing_rule, file_url, brief_sent_at, " +
          "sent_at, valid_until, decision_due_on, follow_up_due_on, created_by, updated_at",
      )
      .eq("opportunity_id", deal.id)
      .order("version", { ascending: false }),
    access.seesSow
      ? db
          .from("sows")
          .select(
            "id, version, status, written_by, sent_on, signed_on, signed_file_url, client_signatory, reporting_cadence, updated_at, " +
              SOW_APPROVAL_COLUMNS,
          )
          .eq("opportunity_id", deal.id)
          .order("version", { ascending: false })
      : null,
    access.seesContracts
      ? db
          .from("contracts_public")
          .select(
            "id, number, pricing_model, status, start_on, end_on, term_months, monthly_fee, one_time_fee, performance_terms, renewal_on, " +
              "signed_on, signed_deed_url, below_billing_rule, end_decided_at, updated_at",
          )
          .eq("opportunity_id", deal.id)
          .order("start_on", { ascending: false })
      : null,
    db.from("services").select("id, code, name").order("name"),
    db.from("departments").select("id, code, name"),
    db
      .from("people")
      .select("id, full_name, display_name, role")
      .in("employment_status", ["active", "onboarding", "notice"])
      .order("full_name")
      .limit(1000),
    deal.brand_id
      ? db.from("brands").select("name").eq("id", deal.brand_id).maybeSingle()
      : null,
    deal.brand_id && access.seesPrices
      ? db
          .from("invoices")
          .select("id, kind, number, total, status, sent_on, paid_on")
          .eq("brand_id", deal.brand_id)
          .order("created_at", { ascending: false })
          .limit(50)
      : null,
  ]);
  const parts = [
    checks,
    moves,
    calls,
    plans,
    proposals,
    sows,
    contracts,
    services,
    departments,
    people,
    brand,
    invoices,
  ];
  if (parts.some((part) => part?.error)) return { state: "error" };

  const list = <T>(part: { data: unknown } | null) =>
    (part?.data ?? []) as unknown as T[];
  const callRows = list<Call>(calls);
  const proposalRows = list<Proposal>(proposals);
  const sowRows = list<Sow>(sows);
  const contractRows = list<Contract>(contracts);
  const kinds = [...new Set(callRows.map((call) => call.kind))];
  const latestSow = currentSow(sowRows);
  const [followUps, sowLines, contractLines, fields, sowSeen, calendar] =
    await Promise.all([
      proposalRows.length > 0
        ? db
            .from("proposal_follow_ups")
            .select(
              "id, proposal_id, at, channel, outcome, next_follow_up_on, created_by",
            )
            .in(
              "proposal_id",
              proposalRows.map((row) => row.id),
            )
            .order("at", { ascending: false })
        : null,
      sowRows.length > 0
        ? db
            .from("sow_items")
            .select(
              "id, sow_id, service_id, deliverable, quantity_per_month, unit, owner_department_id, timeline, exclusions, " +
                "acceptance_criteria, goal_metric, updated_at",
            )
            .in(
              "sow_id",
              sowRows.map((row) => row.id),
            )
            .is("archived_at", null)
            .order("created_at", { ascending: true })
        : null,
      contractRows.length > 0
        ? db
            .from("contract_services_public")
            .select(
              "id, contract_id, service_id, service_name, monthly_fee, one_time_fee, start_on, end_on, updated_at",
            )
            .in(
              "contract_id",
              contractRows.map((row) => row.id),
            )
            .order("created_at", { ascending: true })
        : null,
      Promise.all(
        kinds.map((kind) => db.rpc("sales_call_form", { p_kind: kind })),
      ),
      access.approvesSow && latestSow?.status === SOW_WAITING
        ? loadSowSeen(db, latestSow.id)
        : null,
      callRows.some((call) => call.meeting) ? loadCalendarStatus() : null,
    ]);
  if (
    followUps?.error ||
    sowLines?.error ||
    contractLines?.error ||
    fields.some((field) => field.error)
  ) {
    return { state: "error" };
  }
  const callFields: DealPage["callFields"] = {};
  kinds.forEach((kind, index) => {
    callFields[kind] = list<CallField & { place: number }>(fields[index])
      .sort((a, b) => a.place - b.place)
      .map(({ key, label }) => ({ key, label }));
  });

  const planRows = list<GrowthPlan>(plans);
  const moveRows = list<StageMove>(moves);
  const followRows = list<FollowUp>(followUps);
  const names = await namesOf([
    deal.owner_id,
    deal.account_manager_id,
    ...moveRows.map((row) => row.changed_by),
    ...callRows.map((row) => row.owner_id),
    ...planRows.flatMap((row) => [row.prepared_by, row.presented_by]),
    ...proposalRows.map((row) => row.created_by),
    ...followRows.map((row) => row.created_by),
    ...sowRows.flatMap((row) => [row.written_by, row.approved_by]),
  ]);

  return {
    state: "found",
    deal,
    brandName: (brand?.data as { name: string } | null)?.name ?? null,
    checks: list<{ stage: Stage; blocked_reason: string | null }>(checks).map(
      (row) => ({ stage: row.stage, blocked: row.blocked_reason }),
    ),
    moves: moveRows,
    calls: callRows,
    callFields,
    calendar,
    plans: planRows,
    proposals: proposalRows,
    followUps: followRows,
    sows: sowRows,
    sowLines: list<SowLine>(sowLines),
    sowSeen,
    contracts: contractRows,
    contractLines: list<ContractLine>(contractLines),
    invoices: list<Invoice>(invoices),
    names,
    services: list<DealPage["services"][number]>(services),
    departments: inMenuOrder(
      list<DealPage["departments"][number]>(departments),
    ),
    people: peopleOf(list<PersonRow>(people)),
  };
}

interface PersonRow {
  id: string;
  full_name: string;
  display_name: string | null;
  role: AppRole;
}

function peopleOf(rows: PersonRow[]): DealPage["people"] {
  return rows.map((row) => ({
    id: row.id,
    name: row.display_name || row.full_name,
    role: row.role,
  }));
}

/** Choices for the new lead form. */
export async function loadLeadOptions(): Promise<{
  services: Option[];
  people: DealPage["people"];
} | null> {
  await requireMe();
  const db = await createClient();
  const [services, people] = await Promise.all([
    db.from("services").select("code, name").eq("active", true).order("name"),
    db
      .from("people")
      .select("id, full_name, display_name, role")
      .in("role", ["sales_head", "sales_exec", "account_manager"])
      .in("employment_status", ["active", "onboarding", "notice"])
      .order("full_name"),
  ]);
  if (services.error || people.error) return null;
  return {
    services: (services.data ?? []).map((row) => ({
      value: row.code,
      label: row.name,
    })),
    people: peopleOf((people.data ?? []) as unknown as PersonRow[]),
  };
}
