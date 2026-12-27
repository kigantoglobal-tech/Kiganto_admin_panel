"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { MeUnavailableError } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { joinerMessage } from "./JoinerSetupPanel.messages";
import { REQUEST_LABEL, type RequestKind } from "./JoinerSetupPanel.schema";

/**
 * Server Functions of the setup request card (P1-T21, docs/09 §8 "Each
 * request reaches its approver ... in the window in the middle of whatever
 * page they are on"). The read is as the signed-in person (RLS on
 * public.setup_request_card); the decision is public.decide_setup_request,
 * which works out again whether the caller may decide and applies the change
 * (G-04). Both let the approver's approvals delegate act, never the Portal
 * Admin, the requester or the joiner.
 */

export interface SetupRequestView {
  id: string;
  joinerName: string;
  joiningOn: string | null;
  role: string | null;
  ask: string;
  scopeName: string;
  current: string | null;
  note: string | null;
  /** Who asked that somebody becomes HR; null for the other kinds. */
  askedBy: string | null;
  approverName: string;
  /** Set when the viewer decides as the approver's approvals delegate. */
  onBehalfOfName: string | null;
  status:
    "pending" | "approved" | "declined" | "expired" | "revoked" | "withdrawn";
  decidedAt: string | null;
  decisionNote: string | null;
  canDecide: boolean;
}

export type LoadResult =
  { ok: true; request: SetupRequestView } | { ok: false; message: string };
export type DecideResult =
  | { ok: true; status: "approved" | "declined" }
  | { ok: false; message: string };

const id = z.guid();

async function me() {
  try {
    return await requireMe();
  } catch (error) {
    if (error instanceof MeUnavailableError) return null;
    throw error;
  }
}

const cardSchema = z.object({
  id: z.string(),
  kind: z.string(),
  joiner_name: z.string().nullable().catch(null),
  joining_on: z.string().nullable().catch(null),
  role: z.string().nullable().catch(null),
  scope_name: z.string().catch("a record you cannot open"),
  current: z.string().nullable().catch(null),
  note: z.string().nullable().catch(null),
  approver_name: z.string().nullable().catch(null),
  on_behalf_of_name: z.string().nullable().catch(null),
  status: z
    .enum([
      "pending",
      "approved",
      "declined",
      "expired",
      "revoked",
      "withdrawn",
    ])
    .catch("pending"),
  decided_at: z.string().nullable().catch(null),
  decision_note: z.string().nullable().catch(null),
  asked_by: z.string().nullable().catch(null),
  can_decide: z.boolean().catch(false),
});

/** The database's card as the window shows it; null when it does not fit. */
export async function parseCard(
  value: unknown,
): Promise<SetupRequestView | null> {
  const parsed = cardSchema.safeParse(value);
  if (!parsed.success) return null;
  const r = parsed.data;
  return {
    id: r.id,
    joinerName: r.joiner_name ?? "New joiner",
    joiningOn: r.joining_on,
    role: r.role,
    ask:
      r.kind === "hr_role"
        ? "New role"
        : (REQUEST_LABEL[r.kind as RequestKind] ?? r.kind),
    askedBy: r.asked_by,
    scopeName: r.scope_name,
    current: r.current,
    note: r.note,
    approverName: r.approver_name ?? "the approver",
    onBehalfOfName: r.on_behalf_of_name,
    status: r.status,
    decidedAt: r.decided_at,
    decisionNote: r.decision_note,
    canDecide: r.can_decide,
  };
}

/**
 * One request as public.setup_request_card gives it: for those who may read
 * it and for the approver's approvals delegate (never the Portal Admin), with
 * can_decide worked out as decide_setup_request decides (QA D-1).
 */
export async function loadSetupRequest(input: unknown): Promise<LoadResult> {
  const viewer = await me();
  if (!viewer) {
    return {
      ok: false,
      message: "Kiganto OS could not check your access. Try again.",
    };
  }
  const parsed = id.safeParse(input);
  if (!parsed.success)
    return { ok: false, message: "Check the link you opened" };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("setup_request_card", {
    p_request_id: parsed.data,
  });
  if (error) return { ok: false, message: joinerMessage("load", error) };
  const request = data ? await parseCard(data) : null;
  if (!request) {
    return {
      ok: false,
      message: "This request is not shared with you, or it does not exist.",
    };
  }
  return { ok: true, request };
}

const decideSchema = z.strictObject({
  id,
  approve: z.boolean(),
  note: z.string().trim().max(500).optional(),
});

export async function decideSetupRequest(
  input: unknown,
): Promise<DecideResult> {
  const viewer = await me();
  if (!viewer) {
    return {
      ok: false,
      message: "Kiganto OS could not check your access. Try again.",
    };
  }
  const parsed = decideSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Check the decision" };
  if (!parsed.data.approve && !parsed.data.note) {
    return { ok: false, message: "Add a note to decline" };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("decide_setup_request", {
    p_request_id: parsed.data.id,
    p_approve: parsed.data.approve,
    p_note: parsed.data.note || undefined,
  });
  if (error) return { ok: false, message: joinerMessage("decide", error) };
  revalidatePath("/people");
  return { ok: true, status: data === "approved" ? "approved" : "declined" };
}
