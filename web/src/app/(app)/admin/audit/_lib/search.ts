import { isUuid } from "@/lib/deeplink";
import { ACTIONS } from "./words";

/** The search of /admin/audit, as the address holds it (docs/09 §3: every view can be shared). */

export const PAGE_SIZE = 50;
/** The value of the person filter for entries of no person (jobs, releases). */
export const NO_PERSON = "none";

export interface Search {
  table: string | null;
  action: string | null;
  /** A person's id, or NO_PERSON. */
  person: string | null;
  /** What was typed under Record: an id, a key such as KG-1091, or a name. */
  record: string | null;
  /** Days in India, "2026-12-24"; both ends count. */
  from: string | null;
  to: string | null;
  /** The entry after which this page starts. */
  before: { at: string; id: number } | null;
}

export type Params = Record<string, string | string[] | undefined>;

const one = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || null;

/** A real calendar day, or null: 31 February is none. */
function day(value: string | null): string | null {
  if (!value || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) return null;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value)
    ? value
    : null;
}

const CURSOR =
  /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2}))_(\d{1,18})$/;

/** Reads the address; whatever it does not know is left out. */
export function readSearch(params: Params): Search {
  const table = one(params.table);
  const action = one(params.action);
  const person = one(params.person);
  const cursor = CURSOR.exec(one(params.before) ?? "");
  return {
    table: table && /^[a-z][a-z0-9_]{0,62}$/.test(table) ? table : null,
    action: action && Object.hasOwn(ACTIONS, action) ? action : null,
    person: person && (person === NO_PERSON || isUuid(person)) ? person : null,
    record: one(params.record)?.slice(0, 100) ?? null,
    from: day(one(params.from)),
    to: day(one(params.to)),
    before: cursor ? { at: cursor[1], id: Number(cursor[2]) } : null,
  };
}

/** The address of the same search, with some parts changed. */
export function searchHref(search: Search, change: Partial<Search>): string {
  const next = { ...search, ...change };
  const query = new URLSearchParams();
  for (const key of [
    "table",
    "action",
    "person",
    "record",
    "from",
    "to",
  ] as const)
    if (next[key]) query.set(key, next[key]);
  if (next.before) query.set("before", `${next.before.at}_${next.before.id}`);
  const text = query.toString();
  return text ? `/admin/audit?${text}` : "/admin/audit";
}

/** Is anything searched for? (A later page of everything is not a search.) */
export function isSearching(search: Search): boolean {
  return Boolean(
    search.table ||
    search.action ||
    search.person ||
    search.record ||
    search.from ||
    search.to,
  );
}

/** The start of a day in India, and of the day after it. */
export function dayStart(value: string): string {
  return `${value}T00:00:00+05:30`;
}
export function dayEnd(value: string): string {
  return new Date(Date.parse(dayStart(value)) + 86_400_000).toISOString();
}
