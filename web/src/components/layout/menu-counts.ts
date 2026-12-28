import { PAGES } from "@/components/threads/model";
import { activeHref, type NavEntry, type NavLink } from "@/lib/nav";

/** One line of public.menu_counts(): a page key (remarks) or a path (alerts), and how many wait for me there. */
export interface PlaceCount {
  place: string;
  open_count: number;
}

/** Page keys that are no page of their own conversation (PAGES), and where they are. */
const OTHER: Readonly<Record<string, string>> = {
  home: "/",
  brand: "/brands",
  projects: "/projects",
  billing: "/billing",
  reports: "/reports",
  task: "/tasks",
  project: "/projects",
};

function pathOf(place: string): string | null {
  if (place.startsWith("/")) return place;
  const key = place.split(":")[0]; // "brand:demo-foods"
  return PAGES[key]?.href ?? OTHER[key] ?? null;
}

/**
 * Each place under the menu entry it belongs to (docs/03 §4). A place without
 * an entry in this person's menu shows nowhere: the Inbox still has it. The
 * Inbox keeps its own unread count.
 */
export function countByEntry(
  rows: readonly PlaceCount[],
  entries: readonly NavEntry[],
): Map<string, number> {
  const counts = new Map<string, number>();
  for (const { place, open_count } of rows) {
    const path = pathOf(place);
    const href = path === null ? null : activeHref(path, entries);
    if (href === null || href === "/inbox" || open_count < 1) continue;
    counts.set(href, (counts.get(href) ?? 0) + open_count);
  }
  return counts;
}

/** What waits in a group of entries together, e.g. in the four parts of Kiganto Agency. */
export function sumOf(
  counts: ReadonlyMap<string, number>,
  links: readonly NavLink[],
): number {
  return links.reduce((sum, { href }) => sum + (counts.get(href) ?? 0), 0);
}
