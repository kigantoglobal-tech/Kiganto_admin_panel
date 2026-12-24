import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { createClient } from "@/lib/supabase/server";
import type { WorkLineRow } from "./work";

/**
 * Reads for "Work on this brand" (P1-T26), as the signed-in person (G-04,
 * G-05). The lines come from public.brand_work_lines, which answers 42501 to
 * anyone but the brand's Account Manager, the Founder and the Business Head;
 * members, tasks and task history come from their own tables under RLS
 * (brand_members_select, tasks_select, task_events_select), unchanged.
 */

export interface BrandMemberRow {
  id: string;
  person: string;
  role: EnumValue<"member_role">;
  department: string | null;
  from_date: string;
  to_date: string | null;
}

export interface BrandTaskEvent {
  id: string;
  kind: string;
  from_value: string | null;
  to_value: string | null;
  at: string;
  note: string | null;
  actor: string | null;
}

export interface BrandTaskRow {
  id: string;
  key: string;
  title: string;
  status: EnumValue<"task_status">;
  due_at: string;
  assignee: string | null;
  assignee_id: string;
  events: BrandTaskEvent[];
}

export type BrandWorkLoad =
  | {
      state: "ok";
      lines: WorkLineRow[];
      members: BrandMemberRow[];
      tasks: BrandTaskRow[];
      /** More tasks exist than are shown. */
      tasksCut: boolean;
      /** Person ids to names, for assignee and reviewer events. */
      names: Map<string, string>;
    }
  | { state: "no_access" }
  | { state: "error" };

/** How many tasks the section lists (latest due first). */
export const TASK_LIMIT = 100;

interface PersonEmbed {
  full_name: string;
  display_name: string | null;
}
function nameOf(p: PersonEmbed | null | undefined): string | null {
  return p ? p.display_name || p.full_name : null;
}

export async function loadBrandWork(
  brandId: string,
  from: string,
  to: string,
): Promise<BrandWorkLoad> {
  await requireMe();
  const supabase = await createClient();
  const lines = await supabase.rpc("brand_work_lines", {
    p_brand_id: brandId,
    p_from: from,
    p_to: to,
  });
  if (lines.error) {
    return lines.error.code === "42501"
      ? { state: "no_access" }
      : { state: "error" };
  }

  const [members, tasks] = await Promise.all([
    supabase
      .from("brand_members")
      .select(
        "id, role_on_brand, from_date, to_date, " +
          "person:people!brand_members_person_id_fkey(full_name, display_name), " +
          "department:departments(name)",
      )
      .eq("brand_id", brandId)
      .order("to_date", { ascending: false, nullsFirst: true })
      .order("from_date", { ascending: false })
      .limit(200),
    supabase
      .from("tasks")
      .select(
        "id, key, title, status, due_at, assignee_id, " +
          "assignee:people!tasks_assignee_id_fkey(full_name, display_name)",
      )
      .eq("brand_id", brandId)
      .order("due_at", { ascending: false })
      .limit(TASK_LIMIT + 1),
  ]);
  if (members.error || tasks.error) return { state: "error" };

  const taskRaw = (tasks.data ?? []) as unknown as {
    id: string;
    key: string;
    title: string;
    status: EnumValue<"task_status">;
    due_at: string;
    assignee_id: string;
    assignee: PersonEmbed | null;
  }[];
  const shown = taskRaw.slice(0, TASK_LIMIT);
  const ids = shown.map((t) => t.id);
  const events = ids.length
    ? await supabase
        .from("task_events")
        .select(
          "id, task_id, kind, from_value, to_value, at, note, " +
            "actor:people!task_events_actor_id_fkey(full_name, display_name)",
        )
        .in("task_id", ids)
        .order("at", { ascending: true })
        .limit(2000)
    : { data: [], error: null };
  if (events.error) return { state: "error" };

  const eventRaw = (events.data ?? []) as unknown as {
    id: string;
    task_id: string;
    kind: string;
    from_value: string | null;
    to_value: string | null;
    at: string;
    note: string | null;
    actor: PersonEmbed | null;
  }[];
  const byTask = new Map<string, BrandTaskEvent[]>();
  const personIds = new Set<string>();
  for (const e of eventRaw) {
    const list = byTask.get(e.task_id) ?? [];
    list.push({
      id: e.id,
      kind: e.kind,
      from_value: e.from_value,
      to_value: e.to_value,
      at: e.at,
      note: e.note,
      actor: nameOf(e.actor),
    });
    byTask.set(e.task_id, list);
    if (e.kind === "assignee" || e.kind === "reviewer") {
      if (e.from_value) personIds.add(e.from_value);
      if (e.to_value) personIds.add(e.to_value);
    }
  }
  const names = new Map<string, string>();
  if (personIds.size) {
    const { data: people } = await supabase
      .from("people")
      .select("id, full_name, display_name")
      .in("id", [...personIds]);
    for (const p of people ?? [])
      names.set(p.id, p.display_name || p.full_name);
  }

  const memberRaw = (members.data ?? []) as unknown as {
    id: string;
    role_on_brand: EnumValue<"member_role">;
    from_date: string;
    to_date: string | null;
    person: PersonEmbed | null;
    department: { name: string } | null;
  }[];

  return {
    state: "ok",
    lines: lines.data ?? [],
    members: memberRaw.map((m) => ({
      id: m.id,
      person: nameOf(m.person) ?? "Someone you cannot see",
      role: m.role_on_brand,
      department: m.department?.name ?? null,
      from_date: m.from_date,
      to_date: m.to_date,
    })),
    tasks: shown.map((t) => ({
      id: t.id,
      key: t.key,
      title: t.title,
      status: t.status,
      due_at: t.due_at,
      assignee_id: t.assignee_id,
      assignee: nameOf(t.assignee),
      events: byTask.get(t.id) ?? [],
    })),
    tasksCut: taskRaw.length > TASK_LIMIT,
    names,
  };
}
