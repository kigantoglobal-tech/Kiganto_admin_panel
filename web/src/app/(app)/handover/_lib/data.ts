import { requireMe } from "@/lib/auth/require-me";
import type { AppRole } from "@/lib/enums";
import { istDateKey } from "@/lib/format";
import { createClient } from "@/lib/supabase/server";
import {
  type HandoverPerson,
  type HandoverSection,
  type How,
  type Receiver,
} from "./model";

/**
 * Handover reads, as the signed-in person. handover_people and
 * handover_sections answer only who may hand over the work, with counts;
 * handover_records reads the records under RLS, so one the reader cannot open
 * is never named. Null means the read failed.
 */

const PAGE = 1000; // PostgREST's own cap per request

export async function loadHandoverPeople(): Promise<HandoverPerson[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("handover_people");
  if (error || !data) return null;
  return (
    data as {
      person_id: string;
      name: string;
      role: AppRole;
      department: string | null;
      cannot_sign_in: boolean;
      last_day: string | null;
      open_items: number;
    }[]
  ).map((p) => ({
    id: p.person_id,
    name: p.name,
    role: p.role,
    department: p.department,
    cannotSignIn: p.cannot_sign_in,
    lastDay: p.last_day,
    open: p.open_items,
  }));
}

/** Empty: the reader may not hand over this person's work. */
export async function loadHandover(
  personId: string,
): Promise<HandoverSection[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data: kinds, error } = await supabase.rpc("handover_sections", {
    p_person_id: personId,
  });
  if (error || !kinds) return null;
  if (kinds.length === 0) return [];
  const rows: {
    kind: string;
    record_id: string;
    label: string | null;
    detail: string | null;
    link_path: string | null;
  }[] = [];
  for (let from = 0; ; from += PAGE) {
    const page = await supabase
      .rpc("handover_records", { p_person_id: personId })
      .range(from, from + PAGE - 1);
    if (page.error || !page.data) return null;
    rows.push(...(page.data as typeof rows));
    if (page.data.length < PAGE) break;
  }
  return (
    kinds as {
      kind: string;
      one: string;
      many: string;
      how: How;
      total: number | null;
      roles: AppRole[] | null;
      who: string;
    }[]
  ).map((k) => ({
    ...k,
    records: rows
      .filter((r) => r.kind === k.kind)
      .map((r) => ({
        id: r.record_id,
        label: r.label ?? "Name not available",
        detail: r.detail,
        link: r.link_path,
      })),
  }));
}

/** How much is with someone, without the records: null when it could not be read. */
export async function loadOpenWork(
  personId: string,
): Promise<Pick<HandoverSection, "how" | "total" | "one" | "many">[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("handover_sections", {
    p_person_id: personId,
  });
  return error || !data ? null : data;
}

/** Who works here now, besides the person: the database checks each choice again. */
export async function loadReceivers(
  personId: string,
): Promise<Receiver[] | null> {
  await requireMe();
  const supabase = await createClient();
  const today = istDateKey(new Date());
  const [people, away] = await Promise.all([
    supabase
      .from("people")
      .select("id, full_name, display_name, role")
      .neq("employment_status", "exited")
      .neq("id", personId)
      .or(`exit_on.is.null,exit_on.gte.${today}`)
      .order("full_name")
      .limit(PAGE),
    // Answers only for whom the reader may see it (docs/04 §6), never why.
    supabase.rpc("team_away", { p_from: today, p_to: today }),
  ]);
  if (people.error || !people.data || away.error) return null;
  const until = new Map<string, string>();
  for (const a of (away.data ?? []) as { person_id: string; to_date: string }[])
    if (a.to_date > (until.get(a.person_id) ?? ""))
      until.set(a.person_id, a.to_date);
  return people.data.map((p) => ({
    id: p.id,
    name: p.display_name || p.full_name,
    role: p.role,
    awayUntil: until.get(p.id) ?? null,
  }));
}

export interface HandoverEntry {
  at: string;
  by: string;
  /** "3 tasks to Ravi T." */
  lines: string[];
}

export const HISTORY_LIMIT = 200;

/** What was handed over before, one entry for each time. */
export async function loadHandoverHistory(
  personId: string,
  words: readonly Pick<HandoverSection, "kind" | "one" | "many">[],
): Promise<HandoverEntry[] | null> {
  await requireMe();
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("handovers")
    .select("kind, record_ids, to_person_id, created_by, created_at")
    .eq("person_id", personId)
    .order("created_at", { ascending: false })
    .order("kind")
    .limit(HISTORY_LIMIT);
  if (error || !data) return null;
  const ids = [
    ...new Set(
      data.flatMap((h) => [h.to_person_id, h.created_by] as (string | null)[]),
    ),
  ].filter((id) => id !== null);
  const names = new Map<string, string>();
  if (ids.length > 0) {
    const people = await supabase
      .from("people")
      .select("id, full_name, display_name")
      .in("id", ids);
    if (people.error || !people.data) return null;
    for (const p of people.data) names.set(p.id, p.display_name || p.full_name);
  }
  const name = (id: string | null) =>
    (id && names.get(id)) || "Name not available";
  const entries = new Map<string, HandoverEntry>();
  for (const h of data) {
    const key = `${h.created_at} ${h.created_by}`;
    const entry: HandoverEntry = entries.get(key) ?? {
      at: h.created_at,
      by: name(h.created_by),
      lines: [],
    };
    const word = words.find((w) => w.kind === h.kind);
    const n = (h.record_ids as string[]).length;
    const what = word
      ? `${n} ${n === 1 ? word.one : word.many}`
      : `${n} ${h.kind}`;
    entry.lines.push(
      h.to_person_id ? `${what} to ${name(h.to_person_id)}` : `${what} ended`,
    );
    entries.set(key, entry);
  }
  return [...entries.values()];
}
