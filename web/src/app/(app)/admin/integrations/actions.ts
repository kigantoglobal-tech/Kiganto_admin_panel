"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import {
  connectionEditSchema,
  editProblem,
  integrationsAccess,
} from "./_lib/integrations";

/**
 * Sets up or disconnects a connection, as the signed-in Portal Admin: RLS and
 * the guard on integration_connections decide (G-04). Only a token's Vault
 * name is ever sent; the token itself is put into Vault by hand (docs/08), so
 * it never passes through the panel. What was typed is not repeated in a
 * message or a log line: it may be a token in the wrong box.
 */
const PATH = "/admin/integrations";
const REFUSED = "Only the Portal Admin changes connections.";

export type SaveResult = { ok: true } | { ok: false; message: string };

async function refusal(): Promise<SaveResult | null> {
  try {
    const me = await requireMe();
    return integrationsAccess(me.role) === "write"
      ? null
      : { ok: false, message: REFUSED };
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { ok: false, message: "You are signed out. Sign in again." };
    throw error;
  }
}

function answer(
  what: string,
  data: unknown[] | null,
  error: { code?: string } | null,
): SaveResult {
  if (error) {
    console.warn(`[integrations] ${what}: ${error.code || "no code"}`);
    if (error.code === "42501") return { ok: false, message: REFUSED };
    if (error.code === "22023")
      return {
        ok: false,
        message:
          "The database refused a value. Check the account and the Vault name.",
      };
    if (error.code === "23505")
      return {
        ok: false,
        message:
          "This source is set up already. Reload the page and change it there.",
      };
    return {
      ok: false,
      message: "The connection could not be saved. Try again in a moment.",
    };
  }
  if (!data || data.length !== 1) return { ok: false, message: REFUSED };
  revalidatePath(PATH);
  return { ok: true };
}

export async function saveConnection(input: unknown): Promise<SaveResult> {
  const refused = await refusal();
  if (refused) return refused;
  const parsed = connectionEditSchema.safeParse(input);
  if (!parsed.success)
    return { ok: false, message: editProblem(input) ?? "Check the form." };
  const edit = parsed.data;
  const values = {
    account_ref: edit.accountRef,
    secret_ref: edit.secretRef,
    token_expires_at: edit.expiresOn,
  };
  const supabase = await createClient();
  const table = supabase.from("integration_connections");
  const { data, error } = await (
    edit.id === null
      ? table.insert({ provider: edit.provider, ...values })
      : table.update(values).eq("id", edit.id)
  ).select("id");
  return answer("save", data, error);
}

/** Takes the Vault name off: no sync can read the token any more. The row and its history stay (G-02). */
export async function disconnect(id: unknown): Promise<SaveResult> {
  const refused = await refusal();
  if (refused) return refused;
  const parsed = z.uuid().safeParse(id);
  if (!parsed.success)
    return { ok: false, message: "This connection was not found." };
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("integration_connections")
    .update({ secret_ref: null })
    .eq("id", parsed.data)
    .select("id");
  return answer("disconnect", data, error);
}
