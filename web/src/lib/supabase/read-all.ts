/**
 * The API gives at most 1,000 rows an answer (supabase/config.jsonc and the
 * hosted project, `max_rows`), whatever `limit` asks for, and says nothing
 * about the rest. A read that needs every row asks in parts, here.
 */
export const API_ROWS = 1000;

/** Ids in one `.in()` filter: they stand in the address, which must stay short. */
export const IDS_AT_ONCE = 100;

interface Answer<T> {
  data: T[] | null;
  error: unknown;
}

/**
 * Every row of a query, in parts. `part` must put the rows in an order without
 * ties (the primary key last), or a row can fall between two parts. `most`
 * stops a read that grew far beyond what a page is made for; `cut` says so.
 */
export async function readAll<T>(
  part: (from: number, to: number) => PromiseLike<Answer<T>>,
  most = 20 * API_ROWS,
): Promise<{ rows: T[]; cut: boolean } | null> {
  const rows: T[] = [];
  while (rows.length < most) {
    const { data, error } = await part(rows.length, rows.length + API_ROWS - 1);
    if (error || !data) return null;
    rows.push(...data);
    if (data.length < API_ROWS) return { rows, cut: false };
  }
  return { rows, cut: true };
}

/** The list in parts of at most `size`. */
export function inParts<T>(list: readonly T[], size = IDS_AT_ONCE): T[][] {
  const parts: T[][] = [];
  for (let at = 0; at < list.length; at += size)
    parts.push(list.slice(at, at + size));
  return parts;
}
