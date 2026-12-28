import { requireMe } from "@/lib/auth/require-me";
import { readAll } from "@/lib/supabase/read-all";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import {
  type DirectoryRow,
  type HrRequestRow,
  isDocumentsItem,
  type LeaveRow,
  type PersonDetail,
  type Place,
  type PolicyRow,
  seesLeavers,
  shownStatus,
  keepsRecords,
} from "./model";

/**
 * People reads, as the signed-in person: RLS and the *_public views decide
 * every row and every hidden column (docs/04 §3, §6). Null means the read
 * failed, never "nothing there". The private details come from
 * public.person_private, which answers HR only, and are never read for a list.
 */

type Client = Awaited<ReturnType<typeof createClient>>;

const PAGE = 1000; // PostgREST's own cap per request
export const PEOPLE_LIMIT = 1000;
export const LEAVE_LIMIT = 200;
export const HR_LIMIT = 200;

interface NameRow {
  id: string;
  full_name: string;
  display_name: string | null;
}
const nameOf = (p: NameRow): Place => ({
  id: p.id,
  name: p.display_name || p.full_name,
});

/** Names for people ids. Someone who cannot be named is said so, never left out. */
export async function namesFor(
  supabase: Client,
  ids: readonly (string | null)[],
): Promise<((id: string) => Place) | null> {
  await requireMe();
  const wanted = [...new Set(ids.filter((id): id is string => id !== null))];
  const map = new Map<string, Place>();
  for (let i = 0; i < wanted.length; i += 200) {
    const { data, error } = await supabase
      .from("people")
      .select("id, full_name, display_name")
      .in("id", wanted.slice(i, i + 200));
    if (error || !data) return null;
    for (const p of data as NameRow[]) map.set(p.id, nameOf(p));
  }
  return (id) => map.get(id) ?? { id, name: "Name not available" };
}

const byName = (rows: { id: string; name: string }[] | null) =>
  new Map((rows ?? []).map((r) => [r.id, { id: r.id, name: r.name }]));

export interface Directory {
  rows: DirectoryRow[];
  departments: Place[];
  /** Every unit, in the order of the menu, also one without people. */
  units: Place[];
  cut: boolean;
}

export async function loadDirectory(): Promise<Directory | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [people, units, departments] = await Promise.all([
    supabase
      .from("people")
      .select(
        "id, full_name, display_name, work_email, role, designation, unit_id, department_id, manager_id, employment_status, work_phone, location",
      )
      .order("full_name")
      .limit(PEOPLE_LIMIT),
    supabase.from("business_units").select("id, name").order("sort"),
    supabase.from("departments").select("id, code, name"),
  ]);
  if (people.error || units.error || departments.error || !people.data)
    return null;
  const unit = byName(units.data);
  const department = byName(inMenuOrder(departments.data ?? []));
  const person = new Map(
    people.data.map((p) => [p.id as string, nameOf(p as NameRow)]),
  );
  return {
    rows: people.data.map((p) => ({
      id: p.id,
      name: p.display_name || p.full_name,
      fullName: p.full_name,
      email: p.work_email,
      role: p.role,
      designation: p.designation,
      unit: unit.get(p.unit_id) ?? null,
      department: department.get(p.department_id) ?? null,
      manager: p.manager_id
        ? (person.get(p.manager_id) ?? {
            id: p.manager_id,
            name: "Name not available",
          })
        : null,
      status: shownStatus(p.employment_status, me.role),
      phone: p.work_phone,
      location: p.location,
    })),
    departments: [...department.values()],
    units: [...unit.values()],
    cut: people.data.length >= PEOPLE_LIMIT,
  };
}

/**
 * HR: who has handed in their joining documents, as the joining checklist says
 * it (its item follows the mark in the private details, 28_people). Somebody
 * without a checklist is not in it: that is not known, not missing. The private
 * details themselves are never read for a list.
 */
export async function loadRecordMarks(): Promise<Map<string, boolean> | null> {
  const me = await requireMe();
  if (me.role !== "hr") return null;
  const supabase = await createClient();
  const items = await readAll((from, to) =>
    supabase
      .from("employee_onboarding_items")
      .select("person_id, item, done_at")
      .like("item", "Joining documents%")
      .order("id")
      .range(from, to),
  );
  if (!items || items.cut) return null;
  return new Map(
    items.rows
      .filter((i) => isDocumentsItem(i.item))
      .map((i) => [i.person_id, i.done_at !== null]),
  );
}

const PERSON_COLUMNS =
  "id, full_name, display_name, work_email, role, unit_id, department_id, manager_id, designation, " +
  "employee_code, probation_ends_on, employment_status, employment_type, joined_on, exit_on, work_phone, " +
  "location, daily_update_required, capacity_points_per_week, working_days";

export async function loadPerson(
  id: string,
): Promise<PersonDetail | null | "error"> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select(PERSON_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (error) return "error";
  if (!data) return null;
  const row = data as unknown as Omit<
    PersonDetail,
    "name" | "unit" | "department" | "manager"
  > & {
    unit_id: string;
    department_id: string | null;
    manager_id: string | null;
  };
  const [units, departments, names] = await Promise.all([
    supabase.from("business_units").select("id, name").eq("id", row.unit_id),
    row.department_id
      ? supabase
          .from("departments")
          .select("id, name")
          .eq("id", row.department_id)
      : { data: [], error: null },
    namesFor(supabase, [row.manager_id]),
  ]);
  if (units.error || departments.error || names === null) return "error";
  const { unit_id, department_id, manager_id, ...rest } = row;
  return {
    ...rest,
    employment_status: shownStatus(row.employment_status, me.role),
    exit_on: seesLeavers(me.role) ? row.exit_on : null,
    name: row.display_name || row.full_name,
    unit: byName(units.data).get(unit_id) ?? null,
    department: department_id
      ? (byName(departments.data).get(department_id) ?? null)
      : null,
    manager: manager_id ? names(manager_id) : null,
  };
}

export interface PersonReach {
  /** The person, their line, HR, the Founder and the Business Head. */
  sees: boolean;
  /** Above them in the line. */
  manages: boolean;
  /** Can read an item of their joining checklist, as its owner for example. */
  items: boolean;
  /** Can read a performance review of theirs, as its reviewer for example. */
  reviews: boolean;
}

/** What the database lets the caller do with this person. Unknown counts as no. */
export async function loadReach(id: string): Promise<PersonReach> {
  await requireMe();
  const supabase = await createClient();
  const [sees, manages, items, reviews] = await Promise.all([
    supabase.rpc("can_see_person", { p_person_id: id }),
    supabase.rpc("can_manage_person", { p_person_id: id }),
    supabase
      .from("employee_onboarding_items")
      .select("id")
      .eq("person_id", id)
      .limit(1),
    supabase
      .from("performance_reviews")
      .select("id")
      .eq("person_id", id)
      .limit(1),
  ]);
  return {
    sees: sees.data === true,
    manages: manages.data === true,
    items: (items.data ?? []).length > 0,
    reviews: (reviews.data ?? []).length > 0,
  };
}

/** Is there an HR person besides the reader? Null when it could not be read. */
export async function loadOtherHr(): Promise<boolean | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id")
    .eq("role", "hr")
    .neq("id", me.person.id)
    .neq("employment_status", "exited")
    .limit(1);
  return error || !data ? null : data.length > 0;
}

/** People who may manage someone, for HR's form. */
export async function loadManagers(
  roles: readonly string[],
): Promise<Place[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name")
    .in("role", [...roles])
    .neq("employment_status", "exited")
    .order("full_name")
    .limit(PEOPLE_LIMIT);
  return error || !data ? null : (data as NameRow[]).map(nameOf);
}

// --------------------------------------------------------------------- work

export interface PersonWork {
  brands: { id: string; slug: string; name: string; role: string }[];
  tasks: {
    id: string;
    key: string;
    title: string;
    status: string;
    due_at: string | null;
  }[];
  cut: boolean;
}
export const WORK_LIMIT = 50;

/** The person's brands and open tasks that the reader can see (RLS). */
export async function loadWork(id: string): Promise<PersonWork | null> {
  await requireMe();
  const supabase = await createClient();
  const [members, tasks] = await Promise.all([
    supabase
      .from("brand_members")
      .select("id, role_on_brand, brand:brands(slug, name)")
      .eq("person_id", id)
      .is("to_date", null)
      .limit(200),
    supabase
      .from("tasks")
      .select("id, key, title, status, due_at")
      .eq("assignee_id", id)
      .not("status", "in", "(approved,closed,cancelled)")
      .order("due_at", { ascending: true, nullsFirst: false })
      .limit(WORK_LIMIT),
  ]);
  if (members.error || tasks.error) return null;
  return {
    brands: (
      (members.data ?? []) as unknown as {
        id: string;
        role_on_brand: string;
        brand: { slug: string; name: string } | null;
      }[]
    ).flatMap((m) =>
      m.brand ? [{ id: m.id, role: m.role_on_brand, ...m.brand }] : [],
    ),
    tasks: (tasks.data ?? []) as PersonWork["tasks"],
    cut: (tasks.data ?? []).length >= WORK_LIMIT,
  };
}

// ------------------------------------------------------------------ joining

export interface JoiningItem {
  id: string;
  item: string;
  owner: Place | null;
  due_on: string | null;
  done_at: string | null;
  /** HR, the item's owner, or the Portal Admin for an IT item (the update policy). */
  can_tick: boolean;
}
export interface Joining {
  items: JoiningItem[];
  steps: {
    id: string;
    label: string;
    required: boolean;
    done: boolean;
    skipped: boolean;
  }[];
}

export async function loadJoining(id: string): Promise<Joining | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [items, steps] = await Promise.all([
    supabase
      .from("employee_onboarding_items")
      .select("id, item, category, owner_id, due_on, done_at")
      .eq("person_id", id)
      .order("due_on", { nullsFirst: false })
      .order("item"),
    supabase
      .from("person_setup_steps")
      .select("id, label, required, done_at, skipped_reason")
      .eq("person_id", id)
      .order("created_at"),
  ]);
  if (items.error || steps.error || !items.data) return null;
  const names = await namesFor(
    supabase,
    items.data.map((i) => i.owner_id as string | null),
  );
  if (!names) return null;
  return {
    items: items.data.map((i) => ({
      id: i.id,
      item: i.item,
      owner: i.owner_id ? names(i.owner_id) : null,
      due_on: i.due_on,
      done_at: i.done_at,
      // Nobody ticks their own documents (guard_onboarding_items).
      can_tick:
        !(id === me.person.id && isDocumentsItem(i.item)) &&
        (keepsRecords(me.role) ||
          i.owner_id === me.person.id ||
          (me.role === "portal_admin" && i.category === "it")),
    })),
    steps: (steps.data ?? []).map((s) => ({
      id: s.id,
      label: s.label,
      required: s.required ?? true,
      done: s.done_at !== null,
      skipped: s.skipped_reason !== null,
    })),
  };
}

export interface PrivateDetails {
  personal_email: string;
  personal_phone: string;
  date_of_birth: string;
  emergency_contact: string;
  documents_complete: boolean;
  /** What a save must name; it changes with any of the five fields above. */
  version: string;
}
export interface PrivateRecord {
  details: PrivateDetails;
  documents_due_on: string | null;
}

/** HR only: public.person_private refuses everyone else, and nobody else asks it. */
export async function loadPrivate(id: string): Promise<PrivateRecord | null> {
  const me = await requireMe();
  if (me.role !== "hr") return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("person_private", {
    p_person_id: id,
  });
  const row = Array.isArray(data) ? data[0] : null;
  if (error || !row) return null;
  return {
    details: {
      personal_email: row.personal_email ?? "",
      personal_phone: row.personal_phone ?? "",
      date_of_birth: row.date_of_birth ?? "",
      emergency_contact: row.emergency_contact ?? "",
      documents_complete: row.documents_complete === true,
      version: row.version,
    },
    documents_due_on: row.documents_due_on,
  };
}

// -------------------------------------------------------------------- leave

/**
 * Whose leave: one person's; everybody's that waits; or everybody's that is
 * decided. "Everybody" is whoever the reader may see, without the reader.
 */
export type LeaveScope = { person: string } | "waiting" | "decided";

export async function loadLeave(
  scope: LeaveScope,
): Promise<{ rows: LeaveRow[]; cut: boolean } | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const all = supabase
    .from("leave_requests_public")
    .select(
      "id, person_id, from_date, to_date, kind, reason, status, decided_by, decided_at, created_at, updated_at",
    );
  const query =
    typeof scope === "object"
      ? all
          .eq("person_id", scope.person)
          .order("from_date", { ascending: false })
      : scope === "waiting"
        ? all
            .neq("person_id", me.person.id)
            .eq("status", "pending")
            .order("from_date", { ascending: true })
        : all
            .neq("person_id", me.person.id)
            .neq("status", "pending")
            .order("from_date", { ascending: false });
  const { data, error } = await query.limit(LEAVE_LIMIT);
  if (error || !data) return null;
  const [names, facts] = await Promise.all([
    namesFor(
      supabase,
      data.flatMap((r) => [r.person_id, r.decided_by]),
    ),
    data.length
      ? supabase.rpc("leave_facts", { p_ids: data.map((r) => r.id) })
      : { data: [], error: null },
  ]);
  if (!names || facts.error) return null;
  const fact = new Map(
    (
      (facts.data ?? []) as {
        id: string;
        working_days: number | null;
        can_decide: boolean | null;
        decides?: string | null;
      }[]
    ).map((f) => [f.id, f]),
  );
  return {
    rows: data.map((r) => ({
      id: r.id,
      person: names(r.person_id),
      from_date: r.from_date,
      to_date: r.to_date,
      kind: r.kind,
      reason: r.reason,
      status: r.status ?? "pending",
      decider: r.decided_by ? names(r.decided_by) : null,
      decided_at: r.decided_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
      working_days: fact.get(r.id)?.working_days ?? null,
      can_decide: fact.get(r.id)?.can_decide === true,
      decides: fact.get(r.id)?.decides ?? null,
    })),
    cut: data.length >= LEAVE_LIMIT,
  };
}

export interface PanelSwitches {
  leave: boolean;
  hr_requests: boolean;
}

/** TODO(Q-09): what HRMS has not taken over yet (settings.people_requests_in_panel; on when unset). */
export async function loadSwitches(): Promise<PanelSwitches> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "people_requests_in_panel")
    .maybeSingle();
  const value = (data?.value ?? {}) as Record<string, unknown>;
  return {
    leave: value.leave !== false,
    hr_requests: value.hr_requests !== false,
  };
}

// -------------------------------------------------------------- HR requests

/** The person's own requests, or everyone else's (HR; the Founder and the Business Head without the text). */
export async function loadHrRequests(
  whose: "mine" | "others",
): Promise<{ rows: HrRequestRow[]; cut: boolean } | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const all = () =>
    supabase
      .from("hr_requests_public")
      .select(
        "id, person_id, summary, status, due_at, resolved_at, created_at, updated_at, founder_only",
      );
  // Others: the open ones by when they are due, then the latest finished ones,
  // so a finished one never pushes an open one off the list.
  const answers =
    whose === "mine"
      ? [
          await all()
            .eq("person_id", me.person.id)
            .order("created_at", { ascending: false })
            .limit(HR_LIMIT),
        ]
      : await Promise.all([
          all()
            .neq("person_id", me.person.id)
            .in("status", ["open", "in_progress"])
            .order("due_at", { ascending: true })
            .limit(HR_LIMIT),
          all()
            .neq("person_id", me.person.id)
            .in("status", ["resolved", "cancelled"])
            .order("created_at", { ascending: false })
            .limit(50),
        ]);
  if (answers.some((a) => a.error || !a.data)) return null;
  const data = answers.flatMap((a) => a.data ?? []);
  const names = await namesFor(
    supabase,
    data.map((r) => r.person_id),
  );
  if (!names) return null;
  return {
    rows: data.map((r) => ({
      id: r.id,
      person: names(r.person_id),
      summary: r.summary,
      status: r.status ?? "open",
      due_at: r.due_at,
      resolved_at: r.resolved_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
      founder_only: r.founder_only,
    })),
    cut: (answers[0].data ?? []).length >= HR_LIMIT,
  };
}

/** Whether a Founder can sign in, to read a request about the Business Head. Null: it could not be asked. */
export async function loadFounderCanAnswer(): Promise<boolean | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("founder_can_answer");
  return error ? null : data === true;
}

/** What waits, or was last answered, about somebody becoming HR (user decision, 2026-12-27). */
export interface HrRole {
  id: string;
  status: string;
  asked_by: string;
  asked_at: string;
  decided_at: string | null;
  decision_note: string | null;
  can_decide: boolean;
  can_withdraw: boolean;
}

/** For the Founder, the Business Head and HR; null for anyone else and when there is none. "error": not known. */
export async function loadHrRole(
  personId: string,
): Promise<HrRole | null | "error"> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("hr_role_request", {
    p_person_id: personId,
  });
  return error ? "error" : (data as unknown as HrRole | null);
}

// ----------------------------------------------------------------- policies

const POLICY_PAGES = 10;

/** The person's own policies, or everybody's (RLS gives those to HR only). */
export async function loadPolicies(
  whose: "mine" | "all",
): Promise<{ rows: PolicyRow[]; cut: boolean } | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const found: Omit<PolicyRow, "person">[] = [];
  const people: string[] = [];
  let cut = true;
  for (let page = 0; page < POLICY_PAGES; page += 1) {
    const base = supabase
      .from("policy_acknowledgements")
      .select("id, person_id, policy, assigned_on, acknowledged_at")
      .order("assigned_on", { ascending: false })
      .order("id")
      .range(page * PAGE, (page + 1) * PAGE - 1);
    const { data, error } = await (whose === "mine"
      ? base.eq("person_id", me.person.id)
      : base);
    if (error || !data) return null;
    for (const { person_id, ...row } of data) {
      found.push(row as Omit<PolicyRow, "person">);
      people.push(person_id);
    }
    if (data.length < PAGE) {
      cut = false;
      break;
    }
  }
  const names = await namesFor(supabase, people);
  if (!names) return null;
  return {
    rows: found.map((row, i) => ({ ...row, person: names(people[i]) })),
    cut,
  };
}
