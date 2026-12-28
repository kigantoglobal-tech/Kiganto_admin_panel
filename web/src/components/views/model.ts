/**
 * Saved views (docs/09 §3): the filters of a page under a name. What is kept
 * is the part of the address named here and nothing else, so an open remark,
 * a page number or a day never becomes part of a view, and a row in the
 * database can only ever open its own page.
 */
export const VIEW_PAGES = {
  tasks: {
    path: "/tasks",
    keys: [
      "view",
      "show",
      "layout",
      "finished",
      "brand",
      "person",
      "q",
      "sort",
    ],
  },
  sales: { path: "/sales", keys: ["show", "calls", "layout", "view"] },
  studio: {
    path: "/studio",
    keys: ["brand", "category", "type", "owner", "stage", "late"],
  },
  // Without the day: a view opens on today, not on the week it was saved in.
  content: {
    path: "/agency/content",
    keys: ["view", "brand", "platform", "account", "owner", "status"],
  },
  ads: {
    path: "/agency/ads",
    keys: ["period", "platform", "brand", "show"],
  },
} as const satisfies Record<string, { path: string; keys: readonly string[] }>;

export type ViewPage = keyof typeof VIEW_PAGES;

export interface SavedView {
  id: string;
  name: string;
  filters: Record<string, string>;
  shared: boolean;
  mine: boolean;
}

/** The most a filter value can be; the longest of ours is an id. */
const VALUE_MAX = 80;
export const NAME_MAX = 60;

/** The filters in an address, or in what the database holds: known names, plain short texts. */
export function filtersOf(
  page: ViewPage,
  source: URLSearchParams | Record<string, unknown>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of VIEW_PAGES[page].keys) {
    const value =
      source instanceof URLSearchParams ? source.get(key) : source[key];
    if (typeof value === "string" && value !== "" && value.length <= VALUE_MAX)
      out[key] = value;
  }
  return out;
}

export function viewHref(
  page: ViewPage,
  filters: Record<string, string>,
): string {
  const query = new URLSearchParams(filtersOf(page, filters)).toString();
  return `${VIEW_PAGES[page].path}${query ? `?${query}` : ""}`;
}

/** The view whose filters are on the page now. */
export function sameFilters(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => a[key] === b[key])
  );
}
