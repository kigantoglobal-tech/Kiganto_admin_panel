"use server";

import { revalidatePath } from "next/cache";
import type { z } from "zod";
import {
  CHANGED,
  type DbError,
  type Saved,
  salesErrorMessage,
  type Values,
} from "@/app/(app)/sales/_lib/errors";
import { withTerms } from "@/app/(app)/sales/_lib/performance";
import { fieldErrors } from "@/app/(app)/sales/_lib/schema";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { contractWriter } from "./_lib/access";
import {
  contractFieldsSchema,
  contractRowSchema,
  contractServiceSchema,
  contractTermsSchema,
} from "./_lib/contract-schema";

/**
 * Corrects a contract that no deal made, on the brand's Billing tab, as the
 * signed-in person: the policies and the guards of contracts decide who may
 * change what (G-04), as for a deal's contract. A deal's contract is left
 * alone here: its price belongs to an approved SOW and is changed on the
 * deal's page.
 */

const NOT_YOURS =
  "Nothing was saved. You cannot change this contract, or it came from a deal and is changed on the deal's page.";

function refused(error: DbError): Saved {
  const message = salesErrorMessage(error);
  return {
    ok: false,
    error: message.includes("this deal") ? NOT_YOURS : message,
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

function refresh(slug: string) {
  revalidatePath(`/brands/${encodeURIComponent(slug)}`);
  revalidatePath("/billing");
}

const SCHEMA = {
  finance: contractTermsSchema,
  sales: contractFieldsSchema,
  all: contractRowSchema,
} as const;

type Row = { updated_at: string };
type Read = { data: Row | null };

/** Nothing was updated: somebody was faster, or the person may not. */
async function why(
  slug: string,
  base: string | null,
  now: PromiseLike<Read>,
): Promise<Saved> {
  const { data } = await now;
  const changed = data !== null && data.updated_at !== base;
  if (changed) refresh(slug);
  return { ok: false, error: changed ? CHANGED : NOT_YOURS };
}

export async function correctContract(
  slug: string,
  contractId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  const me = await requireMe();
  const writer = contractWriter(me.role);
  if (writer === null) return { ok: false, error: NOT_YOURS };
  const parsed = SCHEMA[writer].safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  // A contract that ended here has no end date in its form: it is left alone, not emptied.
  const db = await createClient();
  let change: Partial<Record<string, unknown>> = { ...parsed.data };
  if ("perf_rate" in parsed.data) {
    // Terms from a file may hold more than this form asks: that part stays.
    const asked = parsed.data.pricing_model !== undefined;
    const stored = asked
      ? await db
          .from("contracts_public")
          .select("pricing_model, performance_terms")
          .eq("id", contractId)
          .maybeSingle()
      : null;
    if (stored?.error) return refused(stored.error);
    change = withTerms(parsed.data, stored?.data ?? null);
    if (!asked) delete change.pricing_model;
  }
  if (values.end_on === undefined) delete change.end_on;
  const { data, error } = await db
    .from("contracts")
    .update(change)
    .eq("id", contractId)
    .is("opportunity_id", null)
    .eq("updated_at", base ?? "")
    .select("updated_at");
  if (error) return refused(error);
  if (!data?.length)
    return why(
      slug,
      base,
      db
        .from("contracts")
        .select("updated_at")
        .eq("id", contractId)
        .is("opportunity_id", null)
        .maybeSingle() as PromiseLike<Read>,
    );
  refresh(slug);
  return { ok: true, message: "Contract saved.", base: data[0].updated_at };
}

export async function correctContractService(
  slug: string,
  contractId: string,
  lineId: string,
  values: Values,
  base: string | null,
): Promise<Saved> {
  const me = await requireMe();
  const writer = contractWriter(me.role);
  if (writer === null || writer === "finance")
    return { ok: false, error: NOT_YOURS };
  const parsed = contractServiceSchema.safeParse(values);
  if (!parsed.success) return invalid(parsed.error);
  const db = await createClient();
  const contract = await db
    .from("contracts")
    .select("id")
    .eq("id", contractId)
    .is("opportunity_id", null)
    .maybeSingle();
  if (contract.error) return refused(contract.error);
  if (!contract.data) return { ok: false, error: NOT_YOURS };
  const { data, error } = await db
    .from("contract_services")
    .update(parsed.data)
    .eq("id", lineId)
    .eq("contract_id", contractId)
    .eq("updated_at", base ?? "")
    .select("updated_at");
  if (error) return refused(error);
  if (!data?.length)
    return why(
      slug,
      base,
      db
        .from("contract_services")
        .select("updated_at")
        .eq("id", lineId)
        .eq("contract_id", contractId)
        .maybeSingle() as PromiseLike<Read>,
    );
  refresh(slug);
  return { ok: true, message: "Service saved.", base: data[0].updated_at };
}
