"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { ENUM_VALUES } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import {
  CHANGED,
  NOT_YOURS,
  type Saved,
  salesErrorMessage,
  type Values,
} from "./_lib/errors";
import { type LeadState, leadVersion } from "./_lib/lead-model";
import { fieldErrors, optionalText } from "./_lib/schema";
import type { DealRef } from "./actions";

/**
 * What Sales Ops and the lead owner do with a lead (P2-T09, docs/02 F2), as
 * the signed-in person: RLS and private.guard_leads decide (G-04). Each write
 * names the state the form was filled from, so a lead that somebody else has
 * assigned, marked or closed meanwhile is never overwritten.
 */

const LEAD_STATE = "stage, owner_id, qualification, duplicate_of";
const id = z.guid();

/** A leadVersion() that came back from the page. */
const state = z
  .string()
  .transform((value) => value.split("|").map((part) => part || null))
  .pipe(
    z.tuple([
      z.enum(ENUM_VALUES.opp_stage),
      id.nullable(),
      z.enum(ENUM_VALUES.qualification).nullable(),
      id.nullable(),
    ]),
  );

function done(ref: DealRef, message?: string, base?: string): Saved {
  revalidatePath("/sales");
  revalidatePath(`/sales/${encodeURIComponent(ref.code)}`);
  return { ok: true, message, base };
}

function invalid(error: z.ZodError): Saved {
  const fields = fieldErrors(error.issues);
  return {
    ok: false,
    error: Object.values(fields)[0] ?? "Check the form.",
    fields,
  };
}

async function write(
  ref: DealRef,
  seen: string | null,
  patch: Record<string, unknown>,
  message: string,
): Promise<Saved> {
  const was = state.safeParse(seen);
  if (!was.success || !id.safeParse(ref.id).success)
    return { ok: false, error: NOT_YOURS };
  const [stage, owner, qualification, duplicateOf] = was.data;
  const db = await createClient();
  let query = db
    .from("opportunities")
    .update(patch)
    .eq("id", ref.id)
    .eq("stage", stage);
  for (const [column, value] of [
    ["owner_id", owner],
    ["qualification", qualification],
    ["duplicate_of", duplicateOf],
  ] as const) {
    query = value === null ? query.is(column, null) : query.eq(column, value);
  }
  const { data, error } = await query.select(LEAD_STATE);
  if (error) return { ok: false, error: salesErrorMessage(error) };
  if (data && data.length > 0)
    return done(ref, message, leadVersion(data[0] as unknown as LeadState));
  const now = await db
    .from("opportunities")
    .select(LEAD_STATE)
    .eq("id", ref.id)
    .maybeSingle();
  if (now.data && leadVersion(now.data as unknown as LeadState) !== seen) {
    // The page behind gets the new values; the form keeps what was typed.
    done(ref);
    return { ok: false, error: CHANGED };
  }
  return { ok: false, error: NOT_YOURS };
}

const ownerSchema = z.object({
  owner_id: z.guid("Choose who gets this lead."),
});

export async function assignLead(
  ref: DealRef,
  values: Values,
  seen: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = ownerSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return write(ref, seen, parsed.data, `${ref.code} has an owner now.`);
}

const duplicateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^OPP-\d{1,12}$/, "Enter the deal's code, for example OPP-0012."),
});

export async function markDuplicate(
  ref: DealRef,
  values: Values,
  seen: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = duplicateSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const { code } = parsed.data;
  const db = await createClient();
  const other = await db
    .from("opportunities")
    .select("id")
    .eq("code", code)
    .maybeSingle();
  if (other.error) return { ok: false, error: salesErrorMessage(other.error) };
  if (!other.data) {
    const error = `There is no deal ${code} that you can see.`;
    return { ok: false, error, fields: { code: error } };
  }
  return write(
    ref,
    seen,
    { duplicate_of: other.data.id },
    `${ref.code} is marked as a duplicate of ${code}. Both are kept.`,
  );
}

export async function unmarkDuplicate(
  ref: DealRef,
  seen: string | null,
): Promise<Saved> {
  await requireMe();
  return write(
    ref,
    seen,
    { duplicate_of: null },
    `${ref.code} is no longer marked as a duplicate.`,
  );
}

const disqualifySchema = z.object({
  reason: optionalText(1000).refine(
    (value) => value !== null,
    "Say why the lead is disqualified.",
  ),
});

/** Closed as lost with the reason (private.guard_leads), so it leaves the queue and the open deals. */
export async function disqualifyLead(
  ref: DealRef,
  values: Values,
  seen: string | null,
): Promise<Saved> {
  await requireMe();
  const parsed = disqualifySchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  return write(
    ref,
    seen,
    {
      qualification: "disqualified",
      stage: "lost",
      lost_reason: parsed.data.reason,
    },
    `${ref.code} is disqualified and closed as lost.`,
  );
}

/** First contact, now (docs/02 F2 step 3). The first one counts: a second click changes nothing. */
export async function recordFirstContact(ref: DealRef): Promise<Saved> {
  await requireMe();
  const db = await createClient();
  const { data, error } = await db
    .from("opportunities")
    .update({ first_contacted_at: new Date().toISOString() })
    .eq("id", ref.id)
    .is("first_contacted_at", null)
    .select("id");
  if (error) return { ok: false, error: salesErrorMessage(error) };
  if (data && data.length > 0)
    return done(ref, "First contact recorded. The deal can move to Contacted.");
  const now = await db
    .from("opportunities")
    .select("first_contacted_at")
    .eq("id", ref.id)
    .maybeSingle();
  return now.data?.first_contacted_at
    ? done(ref, "The first contact is already recorded.")
    : { ok: false, error: NOT_YOURS };
}

/** Meta leads that were added by hand are no longer listed or fetched (public.close_meta_leads). */
export async function closeMetaLeads(
  count: number,
  newest: string,
): Promise<Saved> {
  await requireMe();
  const seen = z
    .object({
      count: z.int().positive(),
      newest: z.iso.datetime({ offset: true }),
    })
    .safeParse({ count, newest });
  if (!seen.success) return { ok: false, error: NOT_YOURS };
  const db = await createClient();
  const { error } = await db.rpc("close_meta_leads", {
    p_count: count,
    p_newest: newest,
  });
  // Also after a refusal: the page then shows the new number.
  revalidatePath("/sales");
  return error
    ? { ok: false, error: salesErrorMessage(error) }
    : { ok: true, message: "The leads from Meta are no longer listed." };
}
