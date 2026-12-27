"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import type { BrandFormState } from "../../brands/actions";
import {
  ASK_FIRST,
  type Json,
  jsonSchema,
  KEYS,
  readsAdminConfig,
} from "./_lib/settings";

/**
 * Changes one settings key, as the signed-in person: RLS decides who may, and
 * the trigger values_check whether the value is allowed (G-04). It answers in
 * words meant for the person, so its message is passed on. `seen` is the value
 * the field was filled from: a key that changed since is not written over.
 */
const REFUSED =
  "You may not change this setting. The Founder and the Business Head change every setting, the Portal Admin those of the platform.";

const inputSchema = z.object({
  key: z.string().regex(/^[a-z][a-z0-9_]{0,79}$/),
  value: jsonSchema,
  seen: jsonSchema,
  confirmed: z.boolean(),
});

export type SettingState = BrandFormState & {
  /** This key is asked about once more before it is saved. */
  confirm?: boolean;
};

export async function saveSetting(input: {
  key: string;
  value: Json;
  seen: Json;
  confirmed: boolean;
}): Promise<SettingState> {
  try {
    const me = await requireMe();
    if (!readsAdminConfig(me.role)) return { error: REFUSED };
  } catch (error) {
    if (error instanceof MeUnavailableError)
      return { error: "You are signed out. Sign in again." };
    throw error;
  }
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return { error: "This value could not be read." };
  const { key, value, seen, confirmed } = parsed.data;
  const fixed = KEYS[key]?.fixed;
  if (fixed) return { error: fixed };
  if (key in ASK_FIRST && !confirmed) return { confirm: true };

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("settings")
    .update({ value: value as never })
    .eq("key", key)
    .eq("value", JSON.stringify(seen))
    .select("value");
  if (error) {
    console.warn(`[settings] save ${key}: ${error.code || "no code"}`);
    if (error.code === "42501") return { error: REFUSED };
    if (error.code === "22023")
      return {
        // guard_settings speaks to developers; values_check to the person.
        error: error.message.startsWith("settings.")
          ? "This must be the time zone of a place, such as Asia/Kolkata."
          : error.message,
      };
    return {
      error: "The setting could not be saved. Try again in a moment.",
    };
  }
  if (data.length === 1) {
    revalidatePath("/admin/settings");
    return { saved: true, stored: { value: JSON.stringify(data[0].value) } };
  }

  // Nothing was written: the value is another one by now, or it is not theirs to change.
  const now = await supabase
    .from("settings")
    .select("value")
    .eq("key", key)
    .eq("value", JSON.stringify(seen));
  if (now.error || now.data.length === 1) return { error: REFUSED };
  return {
    error:
      "Someone changed this setting in the meantime, so yours was not saved.",
    stale: true,
  };
}
