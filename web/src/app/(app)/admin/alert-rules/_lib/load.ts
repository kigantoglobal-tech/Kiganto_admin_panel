import { z } from "zod";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { type AlertRule, overviewSchema, stateSchema } from "./rules";

/** Every alert rule with its state, as the person: null when it could not be read. */
export async function loadRules(): Promise<AlertRule[] | null> {
  await requireMe();
  const supabase = await createClient();
  const [overview, state] = await Promise.all([
    supabase.rpc("alert_rules_overview"),
    // Not in the generated types until the coordinator regenerates them (P4-T11).
    supabase.rpc("alert_rules_state" as never),
  ]);
  const rules = z.array(overviewSchema).safeParse(overview.data);
  const states = z.array(stateSchema).safeParse(state.data);
  const error = overview.error ?? state.error;
  if (error || !rules.success || !states.success) {
    console.warn(`[alert-rules] read: ${error?.code || "shape"}`);
    return null;
  }
  const byCode = new Map(states.data.map((row) => [row.code, row]));
  return rules.data.flatMap((rule) => {
    const own = byCode.get(rule.code);
    return own ? [{ ...rule, ...own }] : [];
  });
}
