import { istToday } from "@/app/(app)/updates/_lib/dates";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { inMenuOrder } from "@/lib/units";
import { writesEveryTemplate } from "./access";
import type { Option } from "./data";
import type { Stop } from "./recurrence";
import { startOf, type Stored, type TemplateStart } from "./template-schema";

/**
 * Recurring work (docs/02 F8): the task templates a person may read (their
 * department's, and the company's), as the signed-in person (G-04). A nightly
 * job (tasks.create_recurring) files the tasks of a template 7 days ahead, to
 * whoever the template names (public.recurring_people answers the same).
 */

/** Who gets the tasks of a department, as the job looks them up. */
export interface Lead {
  name: string;
  /** Why the job makes nothing for this department; null when it does. */
  problem: string | null;
  /** Monday is 1. */
  weekdays: number[];
}

/** Somebody who gets the tasks, and who checks them. */
export interface Receives {
  name: string;
  /** null: nobody is above the Founder. */
  checker: string | null;
  /** With "brand_managers": how many of their clients this person may open. */
  brands: number | null;
}

export interface TemplateRow {
  /** Empty: nobody gets it now. */
  people: Receives[];
  start: TemplateStart;
  /** null: for the whole company. */
  department: string | null;
  /** The client's name; null with a brand_id: this person may not open it. */
  brand: string | null;
  /** The client stops it, or has a last day. */
  stop: Stop | null;
  active: boolean;
  /** This person may change it (task_templates_update). */
  writes: boolean;
}

export interface RecurringWorkData {
  rows: TemplateRow[];
  cut: boolean;
  /** Departments whose recurring work this person sets up. */
  teams: Option[];
  /** And for the whole company, or all Account Managers. */
  company: boolean;
  leads: Record<string, Lead>;
  /** Company holidays from today on. */
  holidays: string[];
}

export const TEMPLATE_LIMIT = 200;
export const MON_TO_SAT = [1, 2, 3, 4, 5, 6];

interface DepartmentRow {
  id: string;
  name: string;
  active: boolean | null;
  lead_person_id: string | null;
}

interface StopRow {
  template_id: string;
  reason: string | null;
  last_day: string | null;
}

interface PersonRow {
  template_id: string;
  person: string;
  checker: string | null;
  brands: number | null;
}

/** The departments this person writes for: the policies' own question, asked of the database. */
async function teamsOf(
  me: Me,
  departments: DepartmentRow[],
): Promise<DepartmentRow[] | null> {
  const open = departments.filter((d) => d.active !== false);
  if (writesEveryTemplate(me.role)) return open;
  if (me.role !== "team_lead") return [];
  const supabase = await createClient();
  const answers = await Promise.all(
    open.map((d) =>
      supabase.rpc("can_lead_department", { p_department_id: d.id }),
    ),
  );
  if (answers.some((answer) => answer.error)) return null;
  return open.filter((_, i) => answers[i].data === true);
}

export async function loadRecurringWork(): Promise<RecurringWorkData | null> {
  const me = await requireMe();
  const supabase = await createClient();
  const [templates, departments, holidays, stops, receivers] =
    await Promise.all([
      supabase
        .from("task_templates")
        .select(
          "id, name, department_id, service_id, recurrence, items, brand_id, instructions, due_time, starts_on, gives_to, person_id, for_role, active, department:departments(name), brand:brands(name)",
        )
        .order("name")
        .order("id")
        .limit(TEMPLATE_LIMIT + 1),
      supabase
        .from("departments")
        .select("id, code, name, active, lead_person_id"),
      supabase
        .from("holidays")
        .select("day")
        .gte("day", istToday())
        .order("day")
        .limit(500),
      supabase.rpc("recurring_stops"),
      supabase.rpc("recurring_people" as never),
    ]);
  if (
    templates.error ||
    departments.error ||
    holidays.error ||
    stops.error ||
    receivers.error
  )
    return null;
  const getting = new Map<string, Receives[]>();
  for (const { template_id, person, checker, brands } of (receivers.data ??
    []) as unknown as PersonRow[])
    getting.set(template_id, [
      ...(getting.get(template_id) ?? []),
      { name: person, checker, brands },
    ]);
  const stopped = new Map(
    ((stops.data ?? []) as unknown as StopRow[]).map((row) => [
      row.template_id,
      { reason: row.reason, lastDay: row.last_day },
    ]),
  );
  const places = inMenuOrder(
    (departments.data ?? []) as (DepartmentRow & { code: string })[],
  );
  const ids = [
    ...new Set(
      places.flatMap((d) => (d.lead_person_id ? [d.lead_person_id] : [])),
    ),
  ];
  const [teams, people] = await Promise.all([
    teamsOf(me, places),
    supabase
      .from("people")
      .select(
        "id, full_name, display_name, role, employment_status, working_days",
      )
      .in("id", ids),
  ]);
  if (teams === null || people.error) return null;
  const person = new Map((people.data ?? []).map((p) => [p.id, p]));
  const leads: Record<string, Lead> = {};
  for (const d of places) {
    const lead = d.lead_person_id ? person.get(d.lead_person_id) : undefined;
    leads[d.id] = {
      name: lead ? lead.display_name || lead.full_name : "",
      problem: !lead
        ? `${d.name} has no lead`
        : lead.employment_status === "exited"
          ? `the lead of ${d.name} has left`
          : lead.role === "founder"
            ? `the Founder leads ${d.name}, and gets no tasks`
            : null,
      weekdays: lead?.working_days ?? MON_TO_SAT,
    };
  }
  const mine = new Set(teams.map((d) => d.id));
  const rows = (templates.data ?? []) as unknown as (Stored & {
    active: boolean | null;
    department: { name: string } | null;
    brand: { name: string } | null;
  })[];
  return {
    rows: rows.slice(0, TEMPLATE_LIMIT).map((row) => ({
      start: startOf(row),
      people: getting.get(row.id) ?? [],
      department: row.department_id
        ? (row.department?.name ?? "A department hidden from you")
        : null,
      brand: row.brand?.name ?? null,
      stop: stopped.get(row.id) ?? null,
      // The job runs a template unless it is switched off.
      active: row.active !== false,
      writes:
        writesEveryTemplate(me.role) ||
        (row.department_id !== null && mine.has(row.department_id)),
    })),
    cut: rows.length > TEMPLATE_LIMIT,
    teams: teams.map((d) => ({ id: d.id, label: d.name })),
    company: writesEveryTemplate(me.role),
    leads,
    holidays: (holidays.data ?? []).map((h) => h.day),
  };
}

/** Services a template can name; null: could not be loaded. */
export async function loadServiceOptions(): Promise<Option[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("services")
    .select("id, name")
    .order("name");
  return error
    ? null
    : (data ?? []).map((row) => ({ id: row.id, label: row.name }));
}

/** Somebody a template can name. */
export interface PersonOption extends Option {
  role: string;
  department: string | null;
  weekdays: number[];
}

/** Everybody who works here. The database checks the choice again. Null: could not be loaded. */
export async function loadTemplatePeople(): Promise<PersonOption[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("people")
    .select("id, full_name, display_name, role, department_id, working_days")
    .neq("employment_status", "exited")
    .order("full_name")
    .limit(1000);
  return error
    ? null
    : (data ?? []).map((p) => ({
        id: p.id,
        label: p.display_name || p.full_name,
        role: p.role,
        department: p.department_id,
        weekdays: p.working_days ?? MON_TO_SAT,
      }));
}

export interface BrandOption extends Option {
  paused: boolean;
}

/**
 * Clients a template can name: those this person may open and who have not
 * left. The database checks the choice again. Null: could not be loaded.
 */
export async function loadTemplateBrands(): Promise<BrandOption[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("brands")
    .select("id, name, status")
    .neq("status", "churned")
    .order("name")
    .limit(1000);
  return error
    ? null
    : (data ?? []).map((row) => ({
        id: row.id,
        label: row.name,
        paused: row.status === "paused",
      }));
}

export interface OfficeHours {
  start: string;
  end: string;
}

/** The office hours, for the hint beside the due time. Null: not known here. */
export async function loadOfficeHours(): Promise<OfficeHours | null> {
  await requireMe();
  const supabase = await createClient();
  const { data } = await supabase
    .from("settings")
    .select("value")
    .eq("key", "working_hours")
    .maybeSingle();
  const value = data?.value as { start?: unknown; end?: unknown } | null;
  const time = /^\d{2}:\d{2}$/;
  return typeof value?.start === "string" &&
    typeof value.end === "string" &&
    time.test(value.start) &&
    time.test(value.end)
    ? { start: value.start, end: value.end }
    : null;
}
