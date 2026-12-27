"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { resultFromError, type ActionResult } from "./messages";

/**
 * Server Functions of access requests, grants and delegations (P1-T17,
 * docs/02 F17). Each checks the session first (requireMe), then calls the
 * database as the signed-in person: RLS, the guards and the RPCs of
 * supabase/migrations/*_15_access_requests.sql decide every rule (G-04).
 * Only a status, or one of the database's own plain sentences, goes back to
 * the page (messages.ts).
 */

const id = z.guid();
const scopeType = z.enum(["brand", "project"]);
const text = (max: number) => z.string().trim().max(max);
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

async function signedIn(): Promise<ActionResult | null> {
  try {
    await requireMe();
    return null;
  } catch (error) {
    if (error instanceof MeUnavailableError) {
      return {
        ok: false,
        message: "Kiganto OS could not check your access. Try again.",
      };
    }
    throw error;
  }
}

function refresh() {
  revalidatePath("/access-requests");
  revalidatePath("/settings/delegation");
  revalidatePath("/brands", "layout");
}

/** A brand slug or project code as in the URL (or an id). */
const reference = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/, "Check the link you opened");

const requestSchema = z.object({
  scopeType,
  reference,
  reason: text(500).min(1, "Say why you need access"),
});

/**
 * Ask for access to the brand or project a page names
 * (public.request_access_to). The answer is the same whether or not it
 * exists (security L-3), so nothing on the page is refreshed here: the
 * form shows "Request sent" and the panel shows the waiting request on the
 * next visit.
 */
export async function requestAccess(input: unknown): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form",
    };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("request_access_to", {
    p_scope_type: parsed.data.scopeType,
    p_ref: parsed.data.reference,
    p_reason: parsed.data.reason,
  });
  if (error) return resultFromError("request", error);
  revalidatePath("/access-requests");
  return { ok: true };
}

/** Take back a waiting request (the requester only). */
export async function withdrawRequest(
  requestId: unknown,
): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = id.safeParse(requestId);
  if (!parsed.success)
    return { ok: false, message: "That request could not be changed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("withdraw_access_request", {
    p_request_id: parsed.data,
  });
  if (error) return resultFromError("withdraw", error);
  refresh();
  return { ok: true };
}

const decideSchema = z.object({
  requestId: id,
  approve: z.boolean(),
  note: text(500).optional(),
  /** Days of access when approving: the database caps it at 90. */
  days: z.number().int().min(1).max(90).optional(),
});

/** Approve (time-limited) or decline (optional note) a request. */
export async function decideRequest(input: unknown): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the decision" };
  const { requestId, approve, note, days } = parsed.data;
  const until =
    approve && days !== undefined
      ? new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString()
      : undefined;
  const supabase = await createClient();
  const { error } = await supabase.rpc("decide_access_request", {
    p_request_id: requestId,
    p_approve: approve,
    p_note: note || undefined,
    p_until: until,
  });
  if (error) return resultFromError("decide", error);
  refresh();
  return { ok: true };
}

const revokeSchema = z.object({ grantId: id, note: text(500).optional() });

/** End a live grant now. */
export async function revokeGrant(input: unknown): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = revokeSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the form" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("revoke_access_grant", {
    p_grant_id: parsed.data.grantId,
    p_note: parsed.data.note || undefined,
  });
  if (error) return resultFromError("revoke", error);
  refresh();
  return { ok: true };
}

const delegationSchema = z
  .object({
    fromPersonId: id,
    toPersonId: id,
    startsOn: day,
    endsOn: day,
    covers: z
      .array(z.enum(["approvals", "remarks", "alerts"]))
      .min(1, "Pick what moves to the delegate"),
  })
  .refine((d) => d.endsOn >= d.startsOn, {
    message: "The last day comes on or after the first day",
  });

/** Set up cover while someone is away (delegations, as the person: the policies decide who may). */
export async function createDelegation(input: unknown): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = delegationSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form",
    };
  }
  const d = parsed.data;
  const supabase = await createClient();
  const { error } = await supabase.from("delegations").insert({
    from_person_id: d.fromPersonId,
    to_person_id: d.toPersonId,
    starts_on: d.startsOn,
    ends_on: d.endsOn,
    covers: d.covers,
  });
  if (error) return resultFromError("delegate", error);
  refresh();
  return { ok: true };
}

/** End a running or future delegation today. */
export async function endDelegation(
  delegationId: unknown,
): Promise<ActionResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = id.safeParse(delegationId);
  if (!parsed.success)
    return { ok: false, message: "That cover could not be changed" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("end_delegation", {
    p_delegation_id: parsed.data,
  });
  if (error) return resultFromError("end", error);
  refresh();
  return { ok: true };
}
