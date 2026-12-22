import { z } from "zod";

/**
 * What public.search_records returns (supabase/migrations/*_15_search_rpc.sql)
 * and how the palette shows it. Shared by the Server Function and the palette.
 */

export const SEARCH_KINDS = ["brand", "task", "person", "opportunity"] as const;
export type SearchKind = (typeof SEARCH_KINDS)[number];

/** The query rules of the database function, checked first so a bad query costs no call. */
export const MIN_QUERY = 2;
export const MAX_QUERY = 100;
export const searchQuerySchema = z
  .string()
  .trim()
  .min(MIN_QUERY)
  .max(MAX_QUERY);

export const searchRowSchema = z.object({
  kind: z.enum(SEARCH_KINDS),
  id: z.guid(),
  ref: z.string(),
  label: z.string(),
  detail: z.string().nullable(),
  status: z.string().nullable(),
});
export type SearchRow = z.infer<typeof searchRowSchema>;

export interface SearchResult extends SearchRow {
  href: string;
}

export type SearchResponse =
  | { status: "ok"; results: SearchResult[] }
  /** The session belongs to no person with access (getMe() is null). */
  | { status: "no_access" }
  | { status: "error" };

/** The page of a record (docs/09 §4 routes). */
export function searchHref(
  row: Pick<SearchRow, "kind" | "id" | "ref">,
): string {
  switch (row.kind) {
    case "brand":
      return `/brands/${encodeURIComponent(row.ref)}`;
    case "task":
      return `/tasks/${encodeURIComponent(row.ref)}`;
    case "person":
      return `/people/${encodeURIComponent(row.id)}`;
    case "opportunity":
      return `/sales/${encodeURIComponent(row.ref)}`;
  }
}

export const KIND_LABELS: Readonly<Record<SearchKind, string>> = {
  brand: "Brands",
  task: "Tasks",
  person: "People",
  opportunity: "Leads",
};
