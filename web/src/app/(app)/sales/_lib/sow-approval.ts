import { requireMe } from "@/lib/auth/require-me";
import type { createClient } from "@/lib/supabase/server";
import { type EnumValue, enumLabel, type Tone } from "@/lib/enums";
import type { Seen } from "./approval-values";
import type { DbError } from "./errors";

/**
 * The SOW approval (user decision 2026-12-25, Q-15): the Account Manager
 * sends the SOW for approval, the Business Head or the Founder approves it,
 * then the client signs it. The amount of a deal is never approved. The names
 * P2-T02's reworked database gives these steps live only here.
 */
const VALUES_RPC = "sow_approval_values";
const APPROVE_RPC = "approve_sow";
export const SOW_APPROVAL_COLUMNS =
  "file_url, start_on, end_on, review_requested_at, approved_by, approved_at";
export const STALE = "stale_approval";

/** The two approval steps are named here too until the generated types have them. */
export type SowStatus = EnumValue<"sow_status"> | "in_review" | "approved";

export const SOW_WAITING: SowStatus = "in_review";
/** Everything before the client's signature can still change. */
export const SOW_OPEN: readonly SowStatus[] = [
  "draft",
  "in_review",
  "approved",
  "sent",
];

const STEPS: Readonly<Record<SowStatus, { label: string; tone: Tone }>> = {
  draft: { label: "Draft", tone: "neutral" },
  in_review: { label: "Waiting for approval", tone: "attention" },
  approved: { label: "Approved", tone: "info" },
  sent: { label: "Sent to the client", tone: "info" },
  signed: { label: "Signed", tone: "ok" },
  superseded: { label: "Replaced", tone: "neutral" },
};

/** A status this page does not know yet still shows its own name. */
export function sowStep(status: SowStatus): { label: string; tone: Tone } {
  return (
    STEPS[status] ?? {
      label: enumLabel("sow_status", status as EnumValue<"sow_status">),
      tone: "neutral",
    }
  );
}

/** The version that counts: the newest one not withdrawn or replaced. */
export function currentSow<T extends { status: SowStatus }>(
  newestFirst: readonly T[],
): T | undefined {
  return (
    newestFirst.find((sow) => sow.status !== "superseded") ?? newestFirst[0]
  );
}

type Db = Awaited<ReturnType<typeof createClient>>;

/** What the approver approves; null for anyone who does not approve, or on an error. */
export async function loadSowSeen(db: Db, sowId: string): Promise<Seen | null> {
  await requireMe();
  const { data, error } = await db.rpc(VALUES_RPC, { p_sow_id: sowId });
  if (error || typeof data !== "object" || data === null) return null;
  return data as Seen;
}

/** Hands back exactly the object the approver saw. */
export async function approveSowCall(
  db: Db,
  sowId: string,
  seen: Seen,
): Promise<DbError | null> {
  await requireMe();
  const { error } = await db.rpc(APPROVE_RPC, {
    p_sow_id: sowId,
    p_seen: seen,
  });
  return error;
}
