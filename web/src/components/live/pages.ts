import type { AppRole } from "@/lib/enums";

/**
 * Which hints a page listens to (migration 52_live, private.live_pages): the
 * database tells "something on the tasks pages changed", and an open page of
 * that kind reads itself again. pages.test.ts compares this with the menu and
 * with the list in the database.
 */
export const LIVE_PAGES = [
  "overview",
  "home",
  "tasks",
  "projects",
  "handoffs",
  "blockers",
  "brands",
  "sales",
  "billing",
  "reports",
  "content",
  "ads",
  "seo",
  "influencers",
  "studio",
  "decisions",
  "updates",
  "kpis",
  "calendar",
] as const;
export type LivePage = (typeof LIVE_PAGES)[number];

/** The five whose Overview shows the company; the others have a home with their own work. */
export const OVERVIEW_ROLES: readonly AppRole[] = [
  "founder",
  "business_head",
  "digital_marketing_head",
  "operations_head",
  "sales_head",
];

/** The start of an address, and what it shows. The longest one that fits counts. */
const PLACES: readonly (readonly [prefix: string, page: LivePage])[] = [
  ["/tasks", "tasks"],
  ["/projects", "projects"],
  ["/tech", "projects"],
  ["/ai", "projects"],
  ["/handoffs", "handoffs"],
  ["/blockers", "blockers"],
  ["/brands", "brands"],
  ["/sales", "sales"],
  ["/billing", "billing"],
  ["/reports", "reports"],
  ["/agency/content", "content"],
  ["/agency/ads", "ads"],
  ["/agency/seo", "seo"],
  ["/agency/influencers", "influencers"],
  ["/studio", "studio"],
  ["/decisions", "decisions"],
  ["/updates", "updates"],
  ["/kpis", "kpis"],
  ["/calendar", "calendar"],
];

/**
 * The hints of this address for this role, or null: a page that is not told
 * (Inbox and bell have their own channel; People, Hiring, Access and Admin say
 * something by the time of a change alone, or hardly change).
 */
export function livePageOf(pathname: string, role: AppRole): LivePage | null {
  if (pathname === "/" || pathname === "/departments")
    return OVERVIEW_ROLES.includes(role) ? "overview" : "home";
  const found = PLACES.find(
    ([prefix]) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
  return found ? found[1] : null;
}
