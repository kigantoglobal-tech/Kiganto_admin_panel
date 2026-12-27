"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { SAVED_BEFORE_RULE } from "@/lib/once";
import { createClient } from "@/lib/supabase/server";
import {
  type JoinerCheck,
  type JoinerChecks,
  joinerFormSchema,
  parseChecks,
  privateStepSchema,
  rowFromForm,
} from "./JoinerSetupPanel.schema";
import { joinerMessage } from "./JoinerSetupPanel.messages";

/**
 * Server Functions of the New joiner panel (P1-T21, docs/09 §8). Each checks
 * the session first, then calls the database as the signed-in person: RLS,
 * the joiner_setups triggers and the RPCs of *_06_triggers_joiners.sql decide
 * every rule (G-04). Only plain sentences go back to the panel.
 *
 * A save never carries the private step: the save schema has no such field
 * and is strict. The private step is sent once, with Create, for a role HR
 * adds alone; for any other role Create sends the sheet for approval and HR
 * adds the private step after it (saveJoinerPrivate), straight to
 * people_private.
 */

export type SaveResult =
  | { ok: true; id: string; checks: JoinerChecks | null; savedAt: string }
  | { ok: false; message: string };
export type EmailResult =
  { ok: true; checks: JoinerCheck[] } | { ok: false; message: string };
export type PlainResult = { ok: true } | { ok: false; message: string };
export type CreateResult =
  | { ok: true; personId: string; sent: false }
  | { ok: true; personId: null; sent: true }
  | { ok: false; message: string };
export type PrivateStatusResult =
  | { ok: true; filled: Record<(typeof PRIVATE_FIELDS)[number], boolean> }
  | { ok: false; message: string };

const PRIVATE_FIELDS = [
  "personal_email",
  "personal_phone",
  "date_of_birth",
  "emergency_contact",
] as const;

const id = z.guid();

async function signedIn(): Promise<{ ok: false; message: string } | null> {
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
  revalidatePath("/people");
}

const saveSchema = z.strictObject({
  id: id.optional(),
  /** The id for a new sheet: the same until the first save was answered. */
  new_id: id.optional(),
  // 8 is still taken from a tab opened before P1-T25 (seven steps); rowFromForm clamps it.
  step: z.number().int().min(1).max(8),
  form: joinerFormSchema,
});

/** Autosave: inserts the draft on its first save, then updates it. */
export async function saveJoinerDraft(input: unknown): Promise<SaveResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Check the form: a field does not fit" };
  }
  const { form, step } = parsed.data;
  if (form.work_email === "" || form.full_name === "") {
    return {
      ok: false,
      message: "Add the work email and the full name to save a draft",
    };
  }
  const row = rowFromForm(form, step);
  const supabase = await createClient();
  const { id: known, new_id } = parsed.data;
  const update = (setup: string) =>
    supabase
      .from("joiner_setups")
      .update({ ...row, draft: row.draft as never })
      .eq("id", setup)
      .select("id, checks, updated_at");
  let result = known
    ? await update(known)
    : await supabase
        .from("joiner_setups")
        .insert({
          ...row,
          draft: row.draft as never,
          ...(new_id ? { id: new_id } : {}),
        })
        .select("id, checks, updated_at");
  // The first save did arrive and only its answer was lost: go on in that sheet.
  if (
    !known &&
    new_id &&
    SAVED_BEFORE_RULE[0].test(result.error?.message ?? "")
  )
    result = await update(new_id);
  const { data, error } = result;
  if (error) return { ok: false, message: joinerMessage("save", error) };
  const saved = data?.[0];
  if (!saved) {
    return {
      ok: false,
      message: "This joiner sheet can no longer be changed here.",
    };
  }
  return {
    ok: true,
    id: saved.id,
    checks: parseChecks(saved.checks),
    savedAt: saved.updated_at,
  };
}

/** The live check of a typed work email (domain allowed, email new). */
export async function checkJoinerEmail(input: unknown): Promise<EmailResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z
    .strictObject({ email: z.string().trim().max(254), id: id.optional() })
    .safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the email" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("joiner_email_check", {
    p_email: parsed.data.email,
    p_setup_id: parsed.data.id,
  });
  if (error) return { ok: false, message: joinerMessage("check", error) };
  const checks = parseChecks({ items: data, approvers: [], blocking: 0 });
  return { ok: true, checks: checks?.items ?? [] };
}

/**
 * Create, in one transaction (public.create_joiner); the private step goes
 * with it, once. For a role that is approved first the database sends the
 * sheet to its approver instead and returns no person (sent: true).
 */
export async function createJoiner(input: unknown): Promise<CreateResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z
    .strictObject({ id, private: privateStepSchema })
    .safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message:
        parsed.error.issues[0]?.path[0] === "private"
          ? "Check the private details"
          : "Check the form",
    };
  }
  const priv = privateValues(parsed.data.private);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("create_joiner", {
    p_setup_id: parsed.data.id,
    p_private: priv,
  });
  if (error) return { ok: false, message: joinerMessage("create", error) };
  refresh();
  return data
    ? { ok: true, personId: data, sent: false }
    : { ok: true, personId: null, sent: true };
}

function privateValues(value: Record<string, string>) {
  return Object.fromEntries(
    Object.entries(value).filter(([, v]) => v.trim() !== ""),
  );
}

/** After the approval (or later): HR adds the private step, straight to people_private. */
export async function saveJoinerPrivate(input: unknown): Promise<PlainResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z
    .strictObject({ id, private: privateStepSchema })
    .safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Check the private details" };
  }
  const priv = privateValues(parsed.data.private);
  if (Object.keys(priv).length === 0) {
    return { ok: false, message: "Type at least one of the details" };
  }
  const supabase = await createClient();
  const { error } = await supabase.rpc("save_joiner_private", {
    p_setup_id: parsed.data.id,
    p_private: priv,
  });
  if (error) return { ok: false, message: joinerMessage("private", error) };
  refresh();
  return { ok: true };
}

/** Which private fields a created joiner has: true or false only, never the values. */
export async function loadJoinerPrivateStatus(
  input: unknown,
): Promise<PrivateStatusResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = id.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the sheet" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("joiner_private_status", {
    p_setup_id: parsed.data,
  });
  if (error) return { ok: false, message: joinerMessage("private", error) };
  const row = (data ?? {}) as Record<string, unknown>;
  return {
    ok: true,
    filled: Object.fromEntries(
      PRIVATE_FIELDS.map((k) => [k, row[k] === true]),
    ) as Record<(typeof PRIVATE_FIELDS)[number], boolean>,
  };
}

/** Cancel a draft, with a reason. */
export async function cancelJoiner(input: unknown): Promise<PlainResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z
    .strictObject({
      id,
      reason: z
        .string()
        .trim()
        .min(1, "Say why the sheet is cancelled")
        .max(300),
    })
    .safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Check the form",
    };
  }
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("joiner_setups")
    .update({ status: "cancelled", cancelled_reason: parsed.data.reason })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return { ok: false, message: joinerMessage("cancel", error) };
  if (!data?.length) {
    return {
      ok: false,
      message: "This joiner sheet can no longer be cancelled.",
    };
  }
  refresh();
  return { ok: true };
}

/** HR ticks (or unticks) a joiner checklist item from the progress view. */
export async function tickJoinerItem(input: unknown): Promise<PlainResult> {
  const denied = await signedIn();
  if (denied) return denied;
  const parsed = z.strictObject({ id, done: z.boolean() }).safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the item" };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("employee_onboarding_items")
    .update({ done_at: parsed.data.done ? new Date().toISOString() : null })
    .eq("id", parsed.data.id)
    .select("id");
  if (error) return { ok: false, message: joinerMessage("tick", error) };
  if (!data?.length) {
    return { ok: false, message: "You cannot tick this item." };
  }
  refresh();
  return { ok: true };
}
