import { z } from "zod";
import {
  MAX_QUERY,
  MIN_QUERY,
  searchRowSchema,
} from "@/components/layout/search-results";
import type { Me } from "@/lib/auth/me";
import { requireMe } from "@/lib/auth/require-me";
import { isUuid } from "@/lib/deeplink";
import { createClient } from "@/lib/supabase/server";
import { readsAudit } from "./access";
import { dayEnd, dayStart, NO_PERSON, PAGE_SIZE, type Search } from "./search";
import { ENTRY_COLUMNS, type Entry, headSchema, imagesSchema } from "./words";

/**
 * Reads of /admin/audit, all as the signed-in person: the policy
 * audit_log_select decides every row, and the policies of the records whether
 * a name or a link is shown.
 */
type Client = Awaited<ReturnType<typeof createClient>>;

async function reader(me: Me): Promise<Client | null> {
  return readsAudit(me.role) ? await createClient() : null;
}

function warn(what: string, error: { code?: string } | null) {
  console.warn(`[audit] ${what}: ${error?.code || "shape"}`);
}

// ---------------------------------------------------- what the log holds

export interface Coverage {
  /** Tables whose entries this person reads. */
  tables: string[];
  hidden: { table: string; column: string }[];
  ignored: { table: string; column: string }[];
  notLogged: string[];
}

const coverageSchema = z.array(
  z.object({
    kind: z.string(),
    table_name: z.string(),
    column_name: z.string().nullable(),
  }),
);

export async function loadCoverage(): Promise<Coverage | null> {
  const me = await requireMe();
  const supabase = await reader(me);
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("audit_coverage");
  const rows = coverageSchema.safeParse(data);
  if (error || !rows.success) {
    warn("coverage", error);
    return null;
  }
  const of = (kind: string) => rows.data.filter((row) => row.kind === kind);
  const columns = (kind: string) =>
    of(kind).map((row) => ({
      table: row.table_name,
      column: row.column_name ?? "",
    }));
  return {
    tables: of("table").map((row) => row.table_name),
    hidden: columns("hidden"),
    ignored: columns("ignored"),
    notLogged: of("not_logged").map((row) => row.table_name),
  };
}

// ----------------------------------------------------------- the people

export interface PersonOption {
  id: string;
  name: string;
}
const personSchema = z.object({
  id: z.string(),
  display_name: z.string().nullable(),
  full_name: z.string(),
});

/** Everyone, people who have left included: their entries stay. */
export async function loadPeople(): Promise<PersonOption[] | null> {
  const me = await requireMe();
  const supabase = await reader(me);
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("people")
    .select("id, display_name, full_name")
    .order("full_name")
    .limit(1000);
  const rows = z.array(personSchema).safeParse(data);
  if (error || !rows.success) {
    warn("people", error);
    return null;
  }
  return rows.data.map((row) => ({
    id: row.id,
    name: row.display_name ?? row.full_name,
  }));
}

// ----------------------------------------------- what "Record" stands for

/** One thing to search for: a record by id, or a setting or rule by its key. */
export type Target =
  | { id: string }
  | { table: "settings"; key: string }
  | { table: "alert_rules"; key: string };

export interface Candidate {
  id: string;
  kind: string;
  label: string;
}

/** The most of a kind that search_records answers with. */
export const PER_KIND = 10;

export type Resolved =
  | { target: Target | null }
  /** Several records have that name: the person picks one. */
  | { candidates: Candidate[]; more: boolean }
  | { nothing: true }
  | { failed: true };

export async function resolveRecord(search: Search): Promise<Resolved> {
  const me = await requireMe();
  const { record, table } = search;
  if (record === null) return { target: null };
  const isId: boolean = isUuid(record);
  if (isId) return { target: { id: record } };
  const supabase = await reader(me);
  if (!supabase) return { failed: true };

  if (/^[a-z][a-z0-9_]*$/.test(record)) {
    if (table !== "alert_rules") {
      const setting = await supabase
        .from("settings")
        .select("key")
        .eq("key", record);
      if (setting.data?.length === 1)
        return { target: { table: "settings", key: record } };
    }
    if (table !== "settings") {
      const rule = await supabase
        .from("alert_rules")
        .select("code")
        .eq("code", record);
      if (rule.data?.length === 1)
        return { target: { table: "alert_rules", key: record } };
    }
  }

  if (record.length < MIN_QUERY || record.length > MAX_QUERY)
    return { nothing: true };
  const { data, error } = await supabase.rpc("search_records", {
    p_query: record,
    p_limit: PER_KIND,
  });
  const rows = z.array(searchRowSchema).safeParse(data);
  if (error || !rows.success) {
    warn("search", error);
    return { failed: true };
  }
  const typed = record.toLowerCase();
  const exact = rows.data.filter((row) => row.ref.toLowerCase() === typed);
  const found = exact.length === 1 ? exact : rows.data;
  if (found.length === 0) return { nothing: true };
  if (found.length === 1) return { target: { id: found[0].id } };
  return {
    more: found.some(
      (row) =>
        found.filter((other) => other.kind === row.kind).length >= PER_KIND,
    ),
    candidates: found.map((row) => ({
      id: row.id,
      kind: row.kind,
      label: row.kind === "task" ? `${row.ref} · ${row.label}` : row.label,
    })),
  };
}

// ---------------------------------------------------------- the entries

/** A reader of so few tables gets them named, so the index of the table serves the page. */
const FEW_TABLES = 20;

export async function loadEntries(
  search: Search,
  target: Target | null,
  tables: readonly string[],
): Promise<{ entries: Entry[]; more: boolean } | null> {
  const me = await requireMe();
  const supabase = await reader(me);
  if (!supabase) return null;
  let query = supabase
    .from("audit_log")
    .select(ENTRY_COLUMNS)
    .order("at", { ascending: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE + 1);

  const table = target && "table" in target ? target.table : search.table;
  if (table) query = query.eq("table_name", table);
  else if (tables.length > 0 && tables.length <= FEW_TABLES)
    query = query.in("table_name", [...tables]);
  if (target && "id" in target) query = query.eq("record_id", target.id);
  if (target && "table" in target) {
    // The key stands in what an entry held, which only functions read (P5-T01).
    const ids = await supabase.rpc("audit_config_entries", {
      p_table: target.table,
      p_key: target.key,
    });
    const found = z.array(z.number()).safeParse(ids.data);
    if (ids.error || !found.success) {
      warn("key", ids.error);
      return null;
    }
    if (found.data.length === 0) return { entries: [], more: false };
    query = query.in("id", found.data);
  }
  if (search.action) query = query.eq("action", search.action);
  if (search.person === NO_PERSON) query = query.is("actor_id", null);
  else if (search.person) query = query.eq("actor_id", search.person);
  if (search.from) query = query.gte("at", dayStart(search.from));
  if (search.to) query = query.lt("at", dayEnd(search.to));
  if (search.before) {
    // "at <= x" lets the index start there; the second part skips what was shown.
    const { at, id } = search.before;
    query = query.lte("at", at).or(`at.lt."${at}",id.lt.${id}`);
  }

  const { data, error } = await query;
  const rows = z.array(headSchema).safeParse(data);
  if (error || !rows.success) {
    warn("read", error);
    return null;
  }
  const heads = rows.data.slice(0, PAGE_SIZE);
  if (heads.length === 0) return { entries: [], more: false };

  // What the entries held, from the function that hides in old entries what is hidden today.
  // Not in the generated types until the coordinator regenerates them (P4-T11 round 2).
  const held = await supabase.rpc(
    "audit_images" as never,
    { p_ids: heads.map((head) => head.id) } as never,
  );
  const images = z.array(imagesSchema).safeParse(held.data);
  if (held.error || !images.success) {
    warn("images", held.error);
    return null;
  }
  const byId = new Map(images.data.map((row) => [row.id, row]));
  return {
    entries: heads.map((head) => ({
      ...head,
      before: byId.get(head.id)?.before ?? null,
      after: byId.get(head.id)?.after ?? null,
    })),
    more: rows.data.length > PAGE_SIZE,
  };
}

// ------------------------------------------------------ names and links

/** The records that have a page, and the columns that point to them, the closest first. */
const LINKED = {
  tasks: { column: "task_id", select: "id, key, title" },
  opportunities: { column: "opportunity_id", select: "id, code, company_name" },
  projects: { column: "project_id", select: "id, code, name" },
  brands: { column: "brand_id", select: "id, slug, name" },
  people: { column: "person_id", select: "id, display_name, full_name" },
} as const;
type LinkedTable = keyof typeof LINKED;
const LINKED_TABLES = Object.keys(LINKED) as LinkedTable[];
/** Without a page of their own, but better named than numbered. */
const NAMED = ["departments", "business_units"] as const;

const linkedSchema = z.object({
  id: z.string(),
  key: z.string().optional(),
  title: z.string().optional(),
  code: z.string().optional(),
  slug: z.string().optional(),
  name: z.string().optional(),
  company_name: z.string().nullish(),
  display_name: z.string().nullish(),
  full_name: z.string().optional(),
});
type Linked = z.infer<typeof linkedSchema>;

function described(table: LinkedTable, row: Linked): RecordLink {
  const part = encodeURIComponent;
  switch (table) {
    case "tasks":
      return {
        name: `${row.key} · ${row.title}`,
        href: `/tasks/${part(row.key ?? "")}`,
      };
    case "opportunities":
      return {
        name: row.company_name || (row.code ?? ""),
        href: `/sales/${part(row.code ?? "")}`,
      };
    case "projects":
      return {
        name: row.name ?? "",
        href: `/projects/${part(row.code ?? "")}`,
      };
    case "brands":
      return { name: row.name ?? "", href: `/brands/${part(row.slug ?? "")}` };
    case "people":
      return {
        name: row.display_name || (row.full_name ?? ""),
        href: `/people/${part(row.id)}`,
      };
  }
}

export interface RecordLink {
  name: string;
  href: string;
}

/** Tables whose rows are all on one page. */
const PAGES: Readonly<Record<string, string>> = {
  role_profiles: "/admin/role-profiles",
  integration_connections: "/admin/integrations",
  imports: "/admin/imports",
};

/** The id of the record with a page that an entry belongs to, or null. */
export function linkedRecord(
  entry: Entry,
): { table: LinkedTable; id: string } | null {
  const row = entry.after ?? entry.before ?? {};
  const own = LINKED_TABLES.find((table) => table === entry.table_name);
  if (own) return entry.record_id ? { table: own, id: entry.record_id } : null;
  for (const table of LINKED_TABLES) {
    const id = row[LINKED[table].column];
    if (isUuid(id)) return { table, id };
  }
  return null;
}

export interface Known {
  names: ReadonlyMap<string, string>;
  links: ReadonlyMap<string, RecordLink>;
}

/** Every id in the entries that may be a record with a name. */
function idsIn(entries: readonly Entry[]): Set<string> {
  const ids = new Set<string>();
  const add = (value: unknown) => {
    if (isUuid(value)) ids.add(value);
    else if (Array.isArray(value)) value.forEach(add);
  };
  for (const entry of entries) {
    add(entry.actor_id);
    add(entry.record_id);
    for (const image of [entry.before, entry.after])
      if (image) Object.values(image).forEach(add);
  }
  return ids;
}

const CHUNK = 150;

/**
 * Names and pages of the records the entries mention, as this person may read
 * them now: what RLS does not return has no link here.
 */
export async function loadKnown(entries: readonly Entry[]): Promise<Known> {
  const me = await requireMe();
  const names = new Map<string, string>();
  const links = new Map<string, RecordLink>();
  const supabase = await reader(me);
  const ids = [...idsIn(entries)];
  if (!supabase || ids.length === 0) return { names, links };
  const chunks = Array.from({ length: Math.ceil(ids.length / CHUNK) }, (_, i) =>
    ids.slice(i * CHUNK, (i + 1) * CHUNK),
  );
  await Promise.all([
    ...NAMED.map(async (table) => {
      const { data, error } = await supabase.from(table).select("id, name");
      if (error) return warn(`names of ${table}`, error);
      for (const row of data ?? []) names.set(row.id, row.name);
    }),
    ...LINKED_TABLES.flatMap((table) =>
      chunks.map(async (chunk) => {
        const { data, error } = await supabase
          .from(table)
          .select(LINKED[table].select as "id")
          .in("id", chunk);
        const rows = z.array(linkedSchema).safeParse(data);
        if (error || !rows.success) return warn(`names of ${table}`, error);
        for (const row of rows.data) {
          const link = described(table, row);
          names.set(row.id, link.name);
          links.set(row.id, link);
        }
      }),
    ),
  ]);
  return { names, links };
}

/** Where the entry's record can be opened by this person, or null. */
export function entryLink(entry: Entry, known: Known): RecordLink | null {
  const row = entry.after ?? entry.before ?? {};
  if (entry.table_name === "settings" && typeof row.key === "string")
    return { name: "Settings", href: `/admin/settings#${row.key}` };
  if (entry.table_name === "alert_rules" && typeof row.code === "string")
    return {
      name: "Alert rules",
      href: `/admin/alert-rules?rule=${row.code}#${row.code}`,
    };
  const page = PAGES[entry.table_name ?? ""];
  if (page) return { name: "its page", href: page };
  const linked = linkedRecord(entry);
  return linked ? (known.links.get(linked.id) ?? null) : null;
}
