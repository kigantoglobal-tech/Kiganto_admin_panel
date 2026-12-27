import { istToday } from "@/app/(app)/updates/_lib/dates";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { createClient } from "@/lib/supabase/server";
import { writesEveryTemplate } from "./access";
import type { Option } from "./data";
import { startOf, type TemplateStart } from "./template-schema";

/**
 * Recurring work (docs/02 F8): the task templates a person may read (their
 * department's, and the company's), as the signed-in person (G-04). A nightly
 * job (tasks.create_recurring) files the tasks of a template 7 days ahead, to
 * the lead of its department.
 */

/** Who gets the tasks of a department, as the job looks them up. */
export interface Lead {
  name: string;
  /** Why the job makes nothing for this department; null when it does. */
  problem: string | null;
  /** Monday is 1. */
  weekdays: number[];
}

export interface TemplateRow {
  start: TemplateStart;
  /** null: for the whole company. */
  department: string | null;
  active: boolean;
  /** This person may change it (task_templates_update). */
  writes: boolean;
}

export interface RecurringWorkData {
  rows: TemplateRow[];
  cut: boolean;
  /** Departments whose recurring work this person sets up. */
  teams: Option[];
  leads: Record<string, Lead>;
  /** Company holidays from today on. */
  holidays: string[];
}

export const TEMPLATE_LIMIT = 200;
const MON_TO_SAT = [1, 2, 3, 4, 5, 6];

interface DepartmentRow {
  id: string;
  name: string;
  active: boolean | null;
  lead_person_id: string | null;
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
  const [templates, departments, holidays] = await Promise.all([
    supabase
      .from("task_templates")
      .select(
        "id, name, department_id, service_id, recurrence, items, active, department:departments(name)",
      )
      .order("name")
      .order("id")
      .limit(TEMPLATE_LIMIT + 1),
    supabase
      .from("departments")
      .select("id, name, active, lead_person_id")
      .order("name"),
    supabase
      .from("holidays")
      .select("day")
      .gte("day", istToday())
      .order("day")
      .limit(500),
  ]);
  if (templates.error || departments.error || holidays.error) return null;
  const places = (departments.data ?? []) as DepartmentRow[];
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
  const rows = (templates.data ?? []) as unknown as (Parameters<
    typeof startOf
  >[0] & { active: boolean | null; department: { name: string } | null })[];
  return {
    rows: rows.slice(0, TEMPLATE_LIMIT).map((row) => ({
      start: startOf(row),
      department: row.department_id
        ? (row.department?.name ?? "A department hidden from you")
        : null,
      // The job runs a template unless it is switched off.
      active: row.active !== false,
      writes:
        writesEveryTemplate(me.role) ||
        (row.department_id !== null && mine.has(row.department_id)),
    })),
    cut: rows.length > TEMPLATE_LIMIT,
    teams: teams.map((d) => ({ id: d.id, label: d.name })),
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
