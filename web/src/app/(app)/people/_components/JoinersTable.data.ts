import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { inParts, readAll } from "@/lib/supabase/read-all";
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
  /** The step of the sheet HR was last on. */
  step: number | null;
  personId: string | null;
  checklist: {
    done: number;
    total: number;
    next: string | null;
    nextOwner: string | null;
  } | null;
  steps: { done: number; total: number } | null;
  approvals: { pending: number; approver: string | null } | null;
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

/** Joiners who are done stay on the tab this many days after their first day. */
export const FINISHED_DAYS = 30;

/** Every row about these people, in parts of people and of rows; null when a part cannot be read. */
async function about<T>(
  personIds: readonly string[],
  part: (
    ids: string[],
    from: number,
    to: number,
  ) => PromiseLike<{ data: T[] | null; error: unknown }>,
): Promise<{ data: T[]; error: boolean }> {
  const answers = await Promise.all(
    inParts(personIds).map((ids) =>
      readAll<T>((from, to) => part(ids, from, to)),
    ),
  );
  return {
    data: answers.flatMap((answer) => answer?.rows ?? []),
    error: answers.some((answer) => !answer || answer.cut),
  };
}

/**
 * Who has finished: set up, first day over FINISHED_DAYS ago, no checklist item
 * open and no approval waiting. Anything open keeps a joiner on the tab.
 */
async function finishedAmong(
  supabase: Client,
  candidates: readonly string[],
): Promise<Set<string> | null> {
  if (candidates.length === 0) return new Set();
  const [open, waiting] = await Promise.all([
    about(candidates, (ids, from, to) =>
      supabase
        .from("employee_onboarding_items")
        .select("person_id, item")
        .in("person_id", ids)
        .is("done_at", null)
        .order("id")
        .range(from, to),
    ),
    about(candidates, (ids, from, to) =>
      supabase
        .from("setup_requests")
        .select("person_id")
        .in("person_id", ids)
        .eq("status", "pending")
        .order("id")
        .range(from, to),
    ),
  ]);
  if (open.error || waiting.error) return null;
  const busy = new Set(
    [...countedItems(open.data), ...waiting.data].map((x) => x.person_id),
  );
  return new Set(candidates.filter((id) => !busy.has(id)));
}

/** The sheets that belong on the tab, the people they made, and how many are done and left out. */
async function loadSheets(supabase: Client, today: string) {
  const sheets = await readAll((from, to) =>
    supabase
      .from("joiner_setups_public")
      .select(
        "id, full_name, role, department_id, joining_on, status, step, person_id, created_at",
      )
      .in("status", ["draft", "submitted", "created"])
      .order("joining_on", { ascending: true, nullsFirst: false })
      .order("id")
      .range(from, to),
  );
  if (!sheets || sheets.cut) return null;
  const all = sheets.rows.filter((s) => s.id && s.status);
  const people = await about(
    all.map((r) => r.person_id).filter((x): x is string => !!x),
    (ids, from, to) =>
      supabase
        .from("people")
        .select(
          "id, full_name, display_name, first_sign_in_at, setup_completed_at",
        )
        .in("id", ids)
        .order("id")
        .range(from, to),
  );
  if (people.error) return null;
  const personOf = new Map(people.data.map((p) => [p.id, p]));

  const before = new Date(Date.parse(today) - FINISHED_DAYS * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const finished = await finishedAmong(
    supabase,
    all.flatMap((s) =>
      s.person_id &&
      s.joining_on &&
      s.joining_on < before &&
      personOf.get(s.person_id)?.setup_completed_at
        ? [s.person_id]
        : [],
    ),
  );
  if (!finished) return null;
  const rows = all.filter((s) => !s.person_id || !finished.has(s.person_id));
  return { rows, personOf, finished: finished.size };
}

/** How many joiners the tab lists; null when that could not be read. */
export async function countJoiners(
  supabase: Client,
  today: string,
): Promise<number | null> {
  await requireMe();
  return (await loadSheets(supabase, today))?.rows.length ?? null;
}

export async function loadJoiners(
  supabase: Client,
  /** Today in India (yyyy-mm-dd). */
  today: string,
): Promise<{ rows: JoinerRow[]; finished: number } | null> {
  const sheets = await loadSheets(supabase, today);
  if (!sheets) return null;
  const { rows, personOf, finished } = sheets;
  const ids = rows.map((r) => r.person_id).filter((x): x is string => !!x);
  const [items, steps, requests] = await Promise.all([
    about(ids, (part, from, to) =>
      supabase
        .from("employee_onboarding_items")
        .select("person_id, item, owner_id, due_on, done_at")
        .in("person_id", part)
        .order("due_on", { nullsFirst: false })
        .order("id")
        .range(from, to),
    ),
    about(ids, (part, from, to) =>
      supabase
        .from("person_setup_steps")
        .select("person_id, required, done_at, skipped_reason")
        .in("person_id", part)
        .order("id")
        .range(from, to),
    ),
    about(ids, (part, from, to) =>
      supabase
        .from("setup_requests")
        .select("person_id, status, approver_id")
        .in("person_id", part)
        .order("id")
        .range(from, to),
    ),
  ]);
  if (items.error || steps.error || requests.error) return null;

  const approverIds = [
    ...new Set(
      [
        ...requests.data.map((r) => r.approver_id),
        ...items.data.map((i) => i.owner_id),
      ].filter((x): x is string => !!x),
    ),
  ];
  const names = new Map<string, string>();
  const who = await about(approverIds, (part, from, to) =>
    supabase
      .from("people")
      .select("id, full_name, display_name")
      .in("id", part)
      .order("id")
      .range(from, to),
  );
  for (const p of who.data) names.set(p.id, p.display_name ?? p.full_name);

  const list = rows.map((s) => {
    const person = s.person_id ? personOf.get(s.person_id) : undefined;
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
    return {
      id: s.id as string,
      name: person
        ? (person.display_name ?? person.full_name)
        : (s.full_name ?? ""),
      role: s.role,
      departmentId: s.department_id,
      joiningOn: s.joining_on,
      status: joinerStatus(s.status as string, person),
      step: s.step,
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
    };
  });
  return { rows: list, finished };
}
