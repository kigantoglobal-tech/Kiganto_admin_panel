"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { setSchema, untyped } from "./_lib/sheets";

/**
 * Connects, starts and stops Google Sheets as the signed-in person. Every rule
 * is in the database's functions, and so are the sentences: what they refuse
 * is shown as they say it. No key and no cell passes through here.
 */
const PATH = "/admin/google-sheets";

export type SheetResult = { ok: true } | { ok: false; message: string };

async function signedOut(): Promise<SheetResult | null> {
  try {
    await requireMe();
    return null;
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { ok: false, message: "You are signed out. Sign in again." };
    throw error;
  }
}

async function call(
  name: string,
  args: Record<string, unknown>,
): Promise<SheetResult> {
  const { error } = await untyped(await createClient()).rpc(name, args);
  if (error) {
    console.warn(`[google-sheets] ${name}: ${error.code || "no code"}`);
    // Our own sentences come with these codes; anything else is a fault.
    return {
      ok: false,
      message: ["22023", "42501", "55000"].includes(error.code)
        ? error.message
        : "This could not be saved. Try again in a moment.",
    };
  }
  revalidatePath(PATH);
  return { ok: true };
}

const invalid: SheetResult = {
  ok: false,
  message: "Some values are not valid. Check the form and try again.",
};
const byId = async (name: string, arg: string, id: unknown) => {
  const parsed = z.uuid().safeParse(id);
  return parsed.success ? call(name, { [arg]: parsed.data }) : invalid;
};

export async function connectSheet(link: unknown): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  const parsed = z.string().trim().min(1).max(500).safeParse(link);
  return parsed.success
    ? call("sheet_connect", { p_link: parsed.data })
    : { ok: false, message: "Paste the link of your Google Sheet." };
}

export async function prepareSheet(
  file: unknown,
  kinds: unknown,
): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  const parsed = z
    .object({ file: z.uuid(), kinds: z.array(z.string()).max(60) })
    .safeParse({ file, kinds });
  return parsed.success
    ? call("sheet_prepare", {
        p_file: parsed.data.file,
        p_kinds: parsed.data.kinds,
      })
    : invalid;
}

export async function setTab(input: unknown): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  const parsed = setSchema.safeParse(input);
  if (!parsed.success)
    return {
      ok: false,
      message: "Choose what the rows are, and the person the tab acts for.",
    };
  return call("sheet_tab_set", {
    p_tab: parsed.data.tab,
    p_kind: parsed.data.kind,
    p_person: parsed.data.person,
    p_department: parsed.data.department,
  });
}

/** leaders: the list of people with a leading role that the person saw and confirmed, by its key. */
export async function startTab(
  tab: unknown,
  leaders: unknown = null,
): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  const parsed = z
    .object({ tab: z.uuid(), leaders: z.string().max(64).nullable() })
    .safeParse({ tab, leaders });
  return parsed.success
    ? call("sheet_tab_start", {
        p_tab: parsed.data.tab,
        p_leaders: parsed.data.leaders,
      })
    : invalid;
}

/** A payment or invoice that looks like one in the panel: the same one, or another. */
export async function answerRow(
  row: unknown,
  answer: unknown,
): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  const parsed = z
    .object({ row: z.uuid(), answer: z.enum(["same", "other"]) })
    .safeParse({ row, answer });
  return parsed.success
    ? call("sheet_row_answer", {
        p_row: parsed.data.row,
        p_answer: parsed.data.answer,
      })
    : invalid;
}
export async function stopTab(tab: unknown): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  return byId("sheet_tab_stop", "p_tab", tab);
}

export async function lookNow(file: unknown): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  return byId("sheet_look_now", "p_file", file);
}

export async function disconnectSheet(file: unknown): Promise<SheetResult> {
  const refused = await signedOut();
  if (refused) return refused;
  return byId("sheet_disconnect", "p_file", file);
}
