import type { AppRole } from "@/lib/enums";
import type { createClient } from "@/lib/supabase/server";
import { countedItems } from "./JoinerSetupPanel.schema";

type Client = Awaited<ReturnType<typeof createClient>>;

/**
 * The Joiners tab (docs/09 §8 "Joiners tab"): one row per joiner sheet that
 * is a draft, sent for approval or created, with the checklist, get-started and approval
 * progress of the person it made. Read as the signed-in person (RLS).
 */

export type JoinerStatus =
  "draft" | "submitted" | "created" | "signed_in" | "set_up";

export interface JoinerRow {
  id: string;
  name: string;
  role: AppRole | null;
  departmentId: string | null;
  joiningOn: string | null;
  status: JoinerStatus;
  personId: string | null;
  checklist: {
    done: number;
    total: number;
    next: string | null;
    nextOwner: string | null;
  } | null;
  steps: { done: number; total: number } | null;
  approvals: { pending: number; approver: string | null } | null;
  sheet: {
    status: string | null;
    rowsInvalid: number | null;
    lastRead: string | null;
  } | null;
  sheetSetupBy: string | null;
}

export function joinerStatus(
  sheetStatus: string,
  person:
    | { first_sign_in_at: string | null; setup_completed_at: string | null }
    | undefined,
): JoinerStatus {
  if (sheetStatus === "submitted") return "submitted";
  if (sheetStatus === "draft" || !person) return "draft";
  if (person.setup_completed_at) return "set_up";
  if (person.first_sign_in_at) return "signed_in";
  return "created";
}

export async function loadJoiners(
  supabase: Client,
): Promise<JoinerRow[] | null> {
  const sheets = await supabase
    .from("joiner_setups_public")
    .select(
      "id, full_name, role, department_id, joining_on, status, person_id, sheet_setup_by, created_at",
    )
    .in("status", ["draft", "submitted", "created"])
    .order("joining_on", { ascending: true, nullsFirst: false })
    .limit(200);
  if (sheets.error) return null;
  const rows = (sheets.data ?? []).filter((s) => s.id && s.status);
  const ids = rows.map((r) => r.person_id).filter((x): x is string => !!x);
  const empty = { data: [], error: null } as const;
  const [people, items, steps, requests, workSheets] = ids.length
    ? await Promise.all([
        supabase
          .from("people")
          .select(
            "id, full_name, display_name, first_sign_in_at, setup_completed_at",
          )
          .in("id", ids),
        supabase
          .from("employee_onboarding_items")
          .select("person_id, item, owner_id, due_on, done_at")
          .in("person_id", ids)
          .order("due_on", { nullsFirst: false }),
        supabase
          .from("person_setup_steps")
          .select("person_id, required, done_at, skipped_reason")
          .in("person_id", ids),
        supabase
          .from("setup_requests")
          .select("person_id, status, approver_id")
          .in("person_id", ids),
        supabase
          .from("work_sheets_public")
          .select("person_id, status, rows_invalid, last_synced_at")
          .in("person_id", ids),
      ])
    : [empty, empty, empty, empty, empty];
  if (people.error || items.error || steps.error || requests.error) return null;

  const approverIds = [
    ...new Set(
      [
        ...(requests.data ?? []).map((r) => r.approver_id),
        ...(items.data ?? []).map((i) => i.owner_id),
      ].filter((x): x is string => !!x),
    ),
  ];
  const names = new Map<string, string>();
  if (approverIds.length) {
    const who = await supabase
      .from("people")
      .select("id, full_name, display_name")
      .in("id", approverIds);
    for (const p of who.data ?? [])
      names.set(p.id, p.display_name ?? p.full_name);
  }

  return rows.map((s) => {
    const person = (people.data ?? []).find((p) => p.id === s.person_id);
    const mine = <T extends { person_id: string }>(list: readonly T[] | null) =>
      (list ?? []).filter((x) => x.person_id === s.person_id);
    // R2-1: an item a role change made unnecessary does not count.
    const myItems = s.person_id ? countedItems(mine(items.data)) : [];
    const open = myItems.find((i) => !i.done_at);
    const mySteps = s.person_id
      ? mine(steps.data).filter((x) => x.required ?? true)
      : [];
    const myRequests = s.person_id ? mine(requests.data) : [];
    const pending = myRequests.filter((r) => r.status === "pending");
    const ws = s.person_id
      ? mine(workSheets.error ? [] : workSheets.data)[0]
      : undefined;
    return {
      id: s.id as string,
      name: person
        ? (person.display_name ?? person.full_name)
        : (s.full_name ?? ""),
      role: s.role,
      departmentId: s.department_id,
      joiningOn: s.joining_on,
      status: joinerStatus(s.status as string, person),
      personId: s.person_id,
      checklist: s.person_id
        ? {
            done: myItems.filter((i) => i.done_at).length,
            total: myItems.length,
            next: open?.item ?? null,
            nextOwner: open?.owner_id
              ? (names.get(open.owner_id) ?? null)
              : null,
          }
        : null,
      steps: s.person_id
        ? {
            done: mySteps.filter((x) => x.done_at || x.skipped_reason).length,
            total: mySteps.length,
          }
        : null,
      approvals: s.person_id
        ? {
            pending: pending.length,
            approver: pending[0]
              ? (names.get(pending[0].approver_id) ?? null)
              : null,
          }
        : null,
      sheet: ws
        ? {
            status: ws.status,
            rowsInvalid: ws.rows_invalid,
            lastRead: ws.last_synced_at,
          }
        : null,
      sheetSetupBy: s.sheet_setup_by,
    };
  });
}
