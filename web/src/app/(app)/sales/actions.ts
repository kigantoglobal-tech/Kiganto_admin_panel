"use server";

import { revalidatePath } from "next/cache";
import { openMade } from "@/lib/open-made";
import type { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { onceId } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import { salesAccess } from "./_lib/access";
import type { Seen } from "./_lib/approval-values";
import {
  CHANGED,
  type DbError,
  NOT_YOURS,
  type Saved,
  salesErrorMessage,
  type Values,
} from "./_lib/errors";
import { withTerms } from "./_lib/performance";
import { saveCallRow } from "./_lib/save-call";
import {
  ANSWER,
  callDraftSchema,
  callSchema,
  contractLineSchema,
  contractSchema,
  contractSignedSchema,
  dealSchema,
  fieldErrors,
  followUpSchema,
  growthPlanSchema,
  moveSchema,
  newCallSchema,
  PROPOSAL_MOVES,
  type ProposalMove,
  proposalSchema,
  sowLineSchema,
  sowSchema,
  sowSentSchema,
  sowSignedSchema,
} from "./_lib/schema";
import {
  approveSowCall,
  loadSowSeen,
  SOW_WAITING,
  STALE,
} from "./_lib/sow-approval";
import { nextStepFor } from "./_lib/stages";

/**
 * Sales writes, as the signed-in person (G-04, G-05): RLS, the column guards
 * and the stage gates decide. Every action answers with a plain sentence and
 * never throws away what was typed: the forms keep their own values.
 */

/** The deal a write belongs to. */
export interface DealRef {
  id: string;
  code: string;
}

type Db = Awaited<ReturnType<typeof createClient>>;

function refused(error: DbError): Saved {
  const message = salesErrorMessage(error);
  return {
    ok: false,
    error: message,
    code: error.details ?? undefined,
    next: nextStepFor(message),
  };
}

function invalid(error: z.ZodError): Saved {
  const fields = fieldErrors(error.issues);
  return {
    ok: false,
    error: Object.values(fields)[0] ?? "Check the form.",
    fields,
  };
}

function done(ref: DealRef, message?: string, base?: string): Saved {
  revalidatePath("/sales");
  revalidatePath(`/sales/${encodeURIComponent(ref.code)}`);
  return { ok: true, message, base };
}

type Table =
  | "opportunities"
  | "calls"
  | "growth_plans"
  | "proposals"
  | "sows"
  | "sow_items"
  | "contracts"
  | "contract_services";

/**
 * Updates one row, only if it is still the one the person opened (`base` is
 * its updated_at), so two people never overwrite each other unseen. RLS hides
 * a refused update as "no row", so that is told apart from a changed row.
 */
async function change(
  db: Db,
  table: Table,
  id: string,
  patch: Record<string, unknown>,
  base: string | null,
): Promise<{ failed: Saved } | { base: string }> {
  let query = db.from(table).update(patch).eq("id", id);
  if (base) query = query.eq("updated_at", base);
  const { data, error } = await query.select("id, updated_at");
  if (error) return { failed: refused(error) };
  if (data && data.length > 0) return { base: data[0].updated_at };
  const now = await db
    .from(table)
    .select("updated_at")
    .eq("id", id)
    .maybeSingle();
  const changed = base !== null && now.data && now.data.updated_at !== base;
  return {
    failed: { ok: false, error: changed ? CHANGED : NOT_YOURS },
  };
}

/** Insert or update, by whether there is an id yet. */
async function save(
  db: Db,
  ref: DealRef,
  table: Table,
  id: string | null,
  row: Record<string, unknown>,
  parent: Record<string, unknown>,
  base: string | null,
  message: string,
): Promise<Saved> {
  if (id === null) {
    const { error } = await db.from(table).insert({ ...parent, ...row });
    return error ? refused(error) : done(ref, message);
  }
  const result = await change(db, table, id, row, base);
  if ("failed" in result) {
    // The page behind shows the new values; the form keeps what was typed.
    if (!result.failed.ok && result.failed.error === CHANGED) done(ref);
    return result.failed;
  }
  return done(ref, message, result.base);
}

// ---------------------------------------------------------------- deals

/** Only the columns this role may write: a named column is checked even when unchanged. */
function dealRow(
  role: Parameters<typeof salesAccess>[0],
  input: z.output<typeof dealSchema>,
) {
  const access = salesAccess(role);
  const { owner_id, account_manager_id, ...row } = input;
  return {
    ...row,
    ...(access.assignOwner ? { owner_id } : {}),
    ...(access.assignManager ? { account_manager_id } : {}),
  };
}

/** A lead added by hand (docs/02 F2). It always starts as a lead; the database gives the code. */
export async function createDeal(values: Values): Promise<Saved> {
  const me = await requireMe();
  const parsed = dealSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  const { data, error } = await db
    .from("opportunities")
    .insert({
      ...dealRow(me.role, parsed.data),
      ...onceId(values),
      // Their own lead: RLS accepts no other owner from these two roles.
      ...(me.role === "sales_exec" ? { owner_id: me.person.id } : {}),
      ...(me.role === "account_manager"
        ? { account_manager_id: me.person.id }
        : {}),
    })
    .select("code")
    .single();
  if (error || !data) return refused(error ?? {});
  revalidatePath("/sales");
  return openMade(`/sales/${encodeURIComponent(data.code)}`);
}

export async function saveDeal(
  ref: DealRef,
  values: Values,
  base: string | null,
): Promise<Saved> {
  const me = await requireMe();
  const parsed = dealSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  return save(
    db,
    ref,
    "opportunities",
    ref.id,
    dealRow(me.role, parsed.data),
    {},
    base,
    "Details saved.",
  );
}

/** A stage move through move_opportunity: the gates answer in plain words. */
export async function moveDeal(ref: DealRef, values: Values): Promise<Saved> {
  await requireMe();
  const parsed = moveSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const move = parsed.data;
  const db = await createClient();
  // Named apart, so it also fits the generated types from before p_seen_stage.
  const args = {
    p_opportunity_id: ref.id,
    p_stage: move.stage,
    p_note: move.note ?? undefined,
    p_lost_reason:
      move.stage === "lost" ? (move.lost_reason ?? undefined) : undefined,
    p_nurture_until:
      move.stage === "nurture" ? (move.nurture_until ?? undefined) : undefined,
    p_seen_stage: move.seen_stage,
  };
  const { error } = await db.rpc("move_opportunity", args);
  if (error?.details === "stage_changed") {
    done(ref); // the page behind shows the stage it is at now
    return { ok: false, error: salesErrorMessage(error), code: error.details };
  }
  return error ? refused(error) : done(ref, "Deal moved.");
}

// ---------------------------------------------------------------- calls

/** Plans a call. One still to come gets its meeting in the calendar in the same step (docs/02 F16). */
export async function planCall(ref: DealRef, values: Values): Promise<Saved> {
  await requireMe();
  const parsed = newCallSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const result = await saveCallRow(
    await createClient(),
    onceId(values).id ?? null,
    { ...parsed.data, opportunity_id: ref.id, status: "scheduled" },
    null,
    values,
    refused,
  );
  if ("failed" in result) return result.failed;
  revalidatePath("/calendar");
  const ahead =
    Date.parse(parsed.data.scheduled_at ?? "") + parsed.data.minutes * 60_000 >
    Date.now();
  return done(
    ref,
    ahead ? "Call planned. It is in the calendar too." : "Call planned.",
  );
}

/** Takes an unclaimed call. The empty owner is part of the update, so only one person gets it. */
export async function claimCall(ref: DealRef, callId: string): Promise<Saved> {
  const me = await requireMe();
  const db = await createClient();
  const { data, error } = await db
    .from("calls")
    .update({ owner_id: me.person.id })
    .eq("id", callId)
    .is("owner_id", null)
    .select("id");
  if (error) return refused(error);
  if (data && data.length > 0) return done(ref, "You have this call.");
  const now = await db
    .from("calls")
    .select("owner_id")
    .eq("id", callId)
    .maybeSingle();
  if (!now.data?.owner_id) return { ok: false, error: NOT_YOURS };
  if (now.data.owner_id === me.person.id)
    return done(ref, "You have this call.");
  const owner = await db
    .from("people")
    .select("full_name, display_name")
    .eq("id", now.data.owner_id)
    .maybeSingle();
  done(ref);
  const name = owner.data
    ? owner.data.display_name || owner.data.full_name
    : "Someone else";
  return { ok: false, error: `${name} has already taken this call.` };
}

/**
 * A call and its form (docs/02 F3). The answers go to calls.notes under the
 * keys the database lists for that kind of call; it works out whether the
 * form is complete. `draft` is the 5-second save (docs/09 §6): words only.
 */
async function writeCall(
  ref: DealRef,
  callId: string,
  values: Values,
  base: string | null,
  draft: boolean,
): Promise<Saved> {
  const parsed = (draft ? callDraftSchema : callSchema).safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  const call = await db
    .from("calls")
    .select("kind, notes")
    .eq("id", callId)
    .maybeSingle();
  if (call.error) return refused(call.error);
  if (!call.data) return { ok: false, error: NOT_YOURS };
  const form = await db.rpc("sales_call_form", { p_kind: call.data.kind });
  if (form.error) return refused(form.error);
  const fields = (form.data ?? []) as { key: string; label: string }[];

  const notes: Record<string, unknown> = { ...(call.data.notes ?? {}) };
  const empty: string[] = [];
  for (const { key, label } of fields) {
    const answer = values[`${ANSWER}${key}`];
    if (answer !== undefined) notes[key] = answer.trim().slice(0, 4000);
    if (!notes[key]) empty.push(label);
  }
  // A draft holds no time and no person, so it leaves the meeting alone.
  if (!draft && base === null) return { ok: false, error: CHANGED };
  const result = draft
    ? await change(db, "calls", callId, { ...parsed.data, notes }, base)
    : await saveCallRow(
        db,
        callId,
        { ...parsed.data, notes },
        base,
        values,
        refused,
      );
  if ("failed" in result) {
    // The form gets the new version and the other person's answers, else it could never be saved again.
    if (!result.failed.ok && result.failed.error === CHANGED) done(ref);
    return result.failed;
  }
  if (draft) return { ok: true, base: result.base };
  revalidatePath("/calendar");
  return done(
    ref,
    (empty.length === 0
      ? "Call saved. The form is complete."
      : `Call saved. Still empty: ${empty.join(", ")}.`) +
      ("note" in result ? (result.note ?? "") : ""),
    result.base,
  );
}

export async function saveCall(
  ref: DealRef,
  callId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return writeCall(ref, callId, values, base, false);
}

export async function draftCall(
  ref: DealRef,
  callId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return writeCall(ref, callId, values, base, true);
}

// ---------------------------------------------------------------- growth plan

export async function saveGrowthPlan(
  ref: DealRef,
  planId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = growthPlanSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "growth_plans",
    planId,
    parsed.data,
    { opportunity_id: ref.id, ...onceId(values) },
    base,
    "Growth plan saved.",
  );
}

// ---------------------------------------------------------------- proposals

export async function saveProposal(
  ref: DealRef,
  proposalId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  const me = await requireMe();
  const access = salesAccess(me.role);
  const parsed = proposalSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const { value, monthly_value, brief_sent_at, ...other } = parsed.data;
  const rest = access.writesBrief ? { ...other, brief_sent_at } : other;
  // Someone who cannot see the price never overwrites it with an empty field.
  const prices = proposalId === null ? access.writesPrices : access.seesPrices;
  return save(
    await createClient(),
    ref,
    "proposals",
    proposalId,
    prices ? { value, monthly_value, ...rest } : rest,
    { opportunity_id: ref.id, ...onceId(values) },
    base,
    "Proposal saved.",
  );
}

const PROPOSAL_DONE: Readonly<Record<ProposalMove, string>> = {
  sent: "Proposal marked as sent. The first follow-up date is set.",
  accepted: "Proposal marked as accepted.",
  rejected: "Proposal marked as rejected.",
};

/** Marks a version sent, accepted or rejected. Nobody approves the amount (Q-15). */
export async function moveProposal(
  ref: DealRef,
  proposalId: string,
  to: ProposalMove,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  if (!PROPOSAL_MOVES.includes(to))
    return { ok: false, error: "Choose a step from the list." };
  return save(
    await createClient(),
    ref,
    "proposals",
    proposalId,
    { status: to },
    {},
    base,
    PROPOSAL_DONE[to],
  );
}

export async function logFollowUp(
  ref: DealRef,
  proposalId: string,
  values: Values,
): Promise<Saved> {
  await requireMe();
  const parsed = followUpSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  const { error } = await db
    .from("proposal_follow_ups")
    .insert({ proposal_id: proposalId, ...parsed.data, ...onceId(values) });
  return error ? refused(error) : done(ref, "Follow-up logged.");
}

// ---------------------------------------------------------------- SOW

/** A new SOW version, starting from the lines of the one before it (docs/02 F6). */
export async function createSow(
  ref: DealRef,
  fromSowId: string | null,
): Promise<Saved> {
  await requireMe();
  const db = await createClient();
  // The database checks the new row; what the version before it promised is the start.
  const before = fromSowId
    ? await db
        .from("sows")
        .select("start_on, end_on, reporting_cadence")
        .eq("id", fromSowId)
        .maybeSingle()
    : null;
  if (before?.error) return refused(before.error);
  const { data: sow, error } = await db
    .from("sows")
    .insert({ ...before?.data, opportunity_id: ref.id })
    .select("id")
    .single();
  if (error || !sow) return refused(error ?? {});
  if (fromSowId) {
    const lines = await db
      .from("sow_items")
      .select(
        "service_id, deliverable, quantity_per_month, unit, owner_department_id, owner_person_id, timeline, exclusions, acceptance_criteria, goal_metric",
      )
      .eq("sow_id", fromSowId)
      .is("archived_at", null) // a line taken off does not come back
      .order("created_at", { ascending: true });
    const copied =
      lines.error || !lines.data
        ? { error: lines.error ?? {} }
        : lines.data.length === 0
          ? { error: null }
          : await db
              .from("sow_items")
              .insert(lines.data.map((line) => ({ ...line, sow_id: sow.id })));
    if (copied.error) {
      return done(
        ref,
        "New SOW version created, but its lines could not be copied. Add them again.",
      );
    }
  }
  return done(ref, "SOW created. Write its lines below.");
}

export async function saveSow(
  ref: DealRef,
  sowId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = sowSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "sows",
    sowId,
    parsed.data,
    {},
    base,
    "SOW saved.",
  );
}

/** One deliverable of a SOW. The database refuses it on a signed SOW, and clears an approval it changes. */
export async function saveSowLine(
  ref: DealRef,
  sowId: string,
  lineId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = sowLineSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "sow_items",
    lineId,
    parsed.data,
    { sow_id: sowId, ...onceId(values) },
    base,
    "SOW line saved.",
  );
}

const NO_DRAFT = "This SOW is no longer being written, so press Save.";

/**
 * The 5-second drafts of the SOW forms (docs/09 §6), only while the version is
 * being written: a draft must never clear an approval by itself. The status is
 * asked again here, because the page may be older than the approval.
 */
async function writable(sowId: string): Promise<boolean> {
  const db = await createClient();
  const { data } = await db
    .from("sows")
    .select("status, approved_at")
    .eq("id", sowId)
    .maybeSingle();
  return data?.status === "draft" && data.approved_at === null;
}

export async function draftSow(
  ref: DealRef,
  sowId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  if (!(await writable(sowId))) return { ok: false, error: NO_DRAFT };
  return saveSow(ref, sowId, values, base);
}

export async function draftSowLine(
  ref: DealRef,
  sowId: string,
  lineId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = sowLineSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  // In one step: a line changed after an approval would clear it, also when
  // the approval came between a look at the SOW and this save.
  const { data, error } = await db.rpc("draft_sow_line", {
    p_line_id: lineId,
    p_line: parsed.data,
    p_version: base,
  });
  if (error) return refused(error);
  if (typeof data === "string") return done(ref, undefined, data);
  if (!(await writable(sowId))) return { ok: false, error: NO_DRAFT };
  const now = await db
    .from("sow_items")
    .select("updated_at")
    .eq("id", lineId)
    .maybeSingle();
  const changed = now.data !== null && now.data.updated_at !== base;
  if (changed) done(ref);
  return { ok: false, error: changed ? CHANGED : NOT_YOURS };
}

/** Takes a line off a SOW that is not signed. Nothing is deleted (G-02); an approval is cleared by the database. */
export async function takeOffSowLine(
  ref: DealRef,
  lineId: string,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return save(
    await createClient(),
    ref,
    "sow_items",
    lineId,
    { archived_at: new Date().toISOString() },
    {},
    base,
    "Line taken off.",
  );
}

/** Takes back a SOW version the client has not signed. It is kept (G-02), and the version before it counts again. */
export async function withdrawSow(
  ref: DealRef,
  sowId: string,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return save(
    await createClient(),
    ref,
    "sows",
    sowId,
    { status: "superseded" },
    {},
    base,
    "SOW version withdrawn.",
  );
}

/** Sends the SOW for approval; the database says what is still missing. */
export async function askSowApproval(
  ref: DealRef,
  sowId: string,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return save(
    await createClient(),
    ref,
    "sows",
    sowId,
    { status: SOW_WAITING },
    {},
    base,
    "SOW sent for approval to the Business Head and the Founder.",
  );
}

export async function sendSow(
  ref: DealRef,
  sowId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = sowSentSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "sows",
    sowId,
    { ...parsed.data, status: "sent" },
    {},
    base,
    "SOW marked as sent.",
  );
}

/** Marks the SOW signed. The database refuses one that is not approved, and replaces the versions before it. */
export async function signSow(
  ref: DealRef,
  sowId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = sowSignedSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "sows",
    sowId,
    { ...parsed.data, status: "signed" },
    {},
    base,
    "SOW marked as signed.",
  );
}

export type ApprovalResult =
  | { ok: true }
  | {
      ok: false;
      error: string;
      /** The values as they are now, after a change. */ now?: Seen;
    };

/**
 * Approves the SOW exactly as it was shown: `seen` goes back unchanged. When
 * something changed meanwhile nothing is approved, and the new values come
 * back for the approver to read first.
 */
export async function approveSow(
  ref: DealRef,
  sowId: string,
  seen: Seen,
): Promise<ApprovalResult> {
  await requireMe();
  const db = await createClient();
  const error = await approveSowCall(db, sowId, seen);
  if (!error) {
    done(ref);
    return { ok: true };
  }
  if (error.details !== STALE)
    return { ok: false, error: salesErrorMessage(error) };
  const now = await loadSowSeen(db, sowId);
  return {
    ok: false,
    error: now
      ? "This SOW changed after you opened it, so it is not approved. The new values are shown now. Check them, then approve again."
      : "This SOW changed after you opened it, so it is not approved. Reload the page to see the new values.",
    now: now ?? undefined,
  };
}

// ---------------------------------------------------------------- contracts

export async function saveContract(
  ref: DealRef,
  contractId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = contractSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  let parent: Record<string, unknown> = {};
  let stored: Parameters<typeof withTerms>[1] = null;
  if (contractId !== null) {
    // Terms from a file may hold more than this form asks: that part stays.
    const now = await db
      .from("contracts_public")
      .select("pricing_model, performance_terms")
      .eq("id", contractId)
      .maybeSingle();
    if (now.error) return refused(now.error);
    stored = now.data;
  } else {
    const deal = await db
      .from("opportunities")
      .select("brand_id")
      .eq("id", ref.id)
      .maybeSingle();
    if (deal.error) return refused(deal.error);
    if (!deal.data?.brand_id) {
      return {
        ok: false,
        error:
          "This deal has no brand yet. The brand is created when onboarding starts; add the contract then.",
      };
    }
    parent = {
      brand_id: deal.data.brand_id,
      opportunity_id: ref.id,
      status: "draft",
      ...onceId(values),
    };
  }
  return save(
    db,
    ref,
    "contracts",
    contractId,
    withTerms(parsed.data, stored),
    parent,
    base,
    "Contract saved.",
  );
}

export async function saveContractLine(
  ref: DealRef,
  contractId: string,
  lineId: string | null,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = contractLineSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "contract_services",
    lineId,
    parsed.data,
    { contract_id: contractId, ...onceId(values) },
    base,
    "Contract service saved.",
  );
}

export async function signContract(
  ref: DealRef,
  contractId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = contractSignedSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return save(
    await createClient(),
    ref,
    "contracts",
    contractId,
    parsed.data,
    {},
    base,
    "Contract marked as signed.",
  );
}

export async function activateContract(
  ref: DealRef,
  contractId: string,
  base: string | null,
): Promise<Saved> {
  await requireMe();
  return save(
    await createClient(),
    ref,
    "contracts",
    contractId,
    { status: "active" },
    {},
    base,
    "Contract is active.",
  );
}
