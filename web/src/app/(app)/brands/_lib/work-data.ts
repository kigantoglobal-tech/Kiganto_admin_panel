import { requireMe } from "@/lib/auth/require-me";
import type { EnumValue } from "@/lib/enums";
import { inParts, readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/types/database";
import { isWorkDayStatus, type WorkLineRow } from "./work";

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

// The project's clients carry no Database generic, so supabase.rpc() is
// untyped (P1-T26 QA Q-1). This one call is typed from the generated types
// instead: the arguments are the function's Args, and each returned row is
// read column by column from its Returns, so a renamed or dropped column
// fails the typecheck once the types are regenerated. Nullability is the
// SQL's (gen types marks every returned column non-null; the line and task
// columns are null on a day without a line).
type BrandWorkLinesFn = Database["public"]["Functions"]["brand_work_lines"];
type BrandWorkLinesRow = BrandWorkLinesFn["Returns"][number];

/** A row as the database sent it; null where the SQL can return null. */
type SentRow = { [K in keyof BrandWorkLinesRow]: BrandWorkLinesRow[K] | null };

function toWorkLineRow(row: SentRow): WorkLineRow | null {
  if (!row.person_id || !row.day || !isWorkDayStatus(row.status)) return null;
  return {
    person_id: row.person_id,
    person_name: row.person_name ?? "",
    on_brand: row.on_brand === true,
    day: row.day,
    status: row.status,
    line_id: row.line_id ?? null,
    task_id: row.task_id ?? null,
    task_key: row.task_key ?? null,
    task_title: row.task_title ?? null,
    task_hidden: row.task_hidden === true,
    hours: row.hours ?? null,
  };
}

async function brandWorkLines(
  supabase: Awaited<ReturnType<typeof createClient>>,
  args: BrandWorkLinesFn["Args"],
): Promise<
  { ok: true; rows: WorkLineRow[] } | { ok: false; code: string | undefined }
> {
  const { data, error } = await supabase.rpc("brand_work_lines", args);
  if (error) return { ok: false, code: (error as { code?: string }).code };
  const sent: SentRow[] = Array.isArray(data) ? data : [];
  const rows: WorkLineRow[] = [];
  for (const row of sent) {
    const typed = toWorkLineRow(row);
    // A status the page does not know means the SQL changed: show the error
    // state rather than guess (G-10).
    if (!typed) return { ok: false, code: undefined };
    rows.push(typed);
  }
  return { ok: true, rows };
}

export async function loadBrandWork(
  brandId: string,
  from: string,
  to: string,
): Promise<BrandWorkLoad> {
  await requireMe();
  const supabase = await createClient();
  const lines = await brandWorkLines(supabase, {
    p_brand_id: brandId,
    p_from: from,
    p_to: to,
  });
  if (!lines.ok) {
    return lines.code === "42501" ? { state: "no_access" } : { state: "error" };
  }

  const [members, work] = await Promise.all([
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
    loadBrandTasks(brandId),
  ]);
  if (members.error || work === null) return { state: "error" };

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
    lines: lines.rows,
    members: memberRaw.map((m) => ({
      id: m.id,
      person: nameOf(m.person) ?? "Someone you cannot see",
      role: m.role_on_brand,
      department: m.department?.name ?? null,
      from_date: m.from_date,
      to_date: m.to_date,
    })),
    ...work,
  };
}

export interface BrandTasksLoad {
  tasks: BrandTaskRow[];
  /** More tasks exist than are shown. */
  tasksCut: boolean;
  /** Person ids to names, for assignee and reviewer events. */
  names: Map<string, string>;
}

/** The brand's tasks and their history, as RLS shows them to this person; null when they could not be read. */
export async function loadBrandTasks(
  brandId: string,
): Promise<BrandTasksLoad | null> {
  await requireMe();
  const supabase = await createClient();
  const tasks = await supabase
    .from("tasks")
    .select(
      "id, key, title, status, due_at, assignee_id, " +
        "assignee:people!tasks_assignee_id_fkey(full_name, display_name)",
    )
    .eq("brand_id", brandId)
    .order("due_at", { ascending: false })
    .limit(TASK_LIMIT + 1);
  if (tasks.error) return null;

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
  const events = await Promise.all(
    inParts(ids).map((part) =>
      readAll((from, to) =>
        supabase
          .from("task_events")
          .select(
            "id, task_id, kind, from_value, to_value, at, note, " +
              "actor:people!task_events_actor_id_fkey(full_name, display_name)",
          )
          .in("task_id", part)
          .order("at", { ascending: true })
          .order("id")
          .range(from, to),
      ),
    ),
  );
  if (events.some((found) => !found)) return null;

  const eventRaw = events.flatMap((found) => found?.rows ?? []) as unknown as {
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

  return {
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
