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
 * setup_requests); the decision is public.decide_setup_request, which works
 * out again whether the caller may decide and applies the change (G-04).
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
  approverName: string;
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
  const { data: r, error } = await supabase
    .from("setup_requests")
    .select(
      "id, person_id, kind, scope_id, note, approver_id, status, decided_at, decision_note, handover_from_id",
    )
    .eq("id", parsed.data)
    .maybeSingle();
  if (error) return { ok: false, message: joinerMessage("load", error) };
  if (!r) {
    return {
      ok: false,
      message: "This request is not shared with you, or it does not exist.",
    };
  }
  const peopleIds = [r.person_id, r.approver_id, r.handover_from_id].filter(
    (x): x is string => !!x,
  );
  const [people, department, unit, brand, project] = await Promise.all([
    supabase
      .from("people")
      .select("id, full_name, display_name, role, joined_on")
      .in("id", peopleIds),
    supabase
      .from("departments")
      .select("name, lead_person_id")
      .eq("id", r.scope_id)
      .maybeSingle(),
    supabase
      .from("business_units")
      .select("name, head_person_id")
      .eq("id", r.scope_id)
      .maybeSingle(),
    supabase.from("brands").select("name").eq("id", r.scope_id).maybeSingle(),
    supabase.from("projects").select("name").eq("id", r.scope_id).maybeSingle(),
  ]);
  const nameOf = (pid: string | null | undefined) => {
    const p = (people.data ?? []).find((x) => x.id === pid);
    return p ? (p.display_name ?? p.full_name) : null;
  };
  const extraIds = [
    department.data?.lead_person_id,
    unit.data?.head_person_id,
  ].filter((x): x is string => !!x && !peopleIds.includes(x));
  if (extraIds.length) {
    const more = await supabase
      .from("people")
      .select("id, full_name, display_name, role, joined_on")
      .in("id", extraIds);
    people.data?.push(...(more.data ?? []));
  }
  const joiner = (people.data ?? []).find((p) => p.id === r.person_id);
  const scopeName =
    department.data?.name ??
    unit.data?.name ??
    brand.data?.name ??
    project.data?.name ??
    "a record you cannot open";
  const kind = r.kind as RequestKind;
  const current =
    kind === "department_lead"
      ? department.data?.lead_person_id
        ? `${nameOf(department.data.lead_person_id) ?? "Someone"} is the ${scopeName} lead today`
        : `${scopeName} has no lead today`
      : kind === "unit_head"
        ? unit.data?.head_person_id
          ? `${nameOf(unit.data.head_person_id) ?? "Someone"} heads ${scopeName} today`
          : `${scopeName} has no head today`
        : kind === "brand_account_manager" && r.handover_from_id
          ? `Handed over from ${nameOf(r.handover_from_id) ?? "the current Account Manager"}`
          : null;
  return {
    ok: true,
    request: {
      id: r.id,
      joinerName: nameOf(r.person_id) ?? "New joiner",
      joiningOn: joiner?.joined_on ?? null,
      role: joiner?.role ?? null,
      ask: REQUEST_LABEL[kind] ?? kind,
      scopeName,
      current,
      note: r.note,
      approverName: nameOf(r.approver_id) ?? "the approver",
      status: (r.status ?? "pending") as SetupRequestView["status"],
      decidedAt: r.decided_at,
      decisionNote: r.decision_note,
      canDecide: r.status === "pending" && r.approver_id === viewer.person.id,
    },
  };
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
