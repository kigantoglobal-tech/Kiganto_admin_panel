import type { Me } from "@/lib/auth/me";
import { type AppRole, roleLabel } from "@/lib/enums";
import { formatDate, istDateKey } from "@/lib/format";
import { isTop } from "@/lib/top";
import type { UpdateState } from "./data";

/**
 * The role home pages (P1-T19, docs/04 §2), pure parts: which layout a
 * role_profiles.home_page value opens, the words at its top, and days in
 * words.
 */

/** Who looks, and when. */
export interface HomeContext {
  me: Me;
  /** The request's time, so every count and "overdue" on the page agrees. */
  now: Date;
  /** Today in Asia/Kolkata, YYYY-MM-DD. */
  today: string;
}

/**
 * The home layouts. "leadership" has the branches, fees, pitch and calls of
 * the company; "manager" the brands and departments of a scope; "personal" the
 * brands and own work; "admin" the sign-ins. What a block shows is always
 * what the database gives the person's role.
 */
export type HomeLayout = "leadership" | "manager" | "personal" | "admin";

/**
 * role_profiles.home_page is "home/<layout>" (checked by the database since
 * migration 20261224100000_19_home_page_check, P1-T04b security R2-L3). The
 * seeded value is home/<app_role>. This is the only place that turns it into
 * a layout; it is never used as a URL.
 */
export const HOME_PAGE_PATTERN = /^home\/[a-z_]+$/;

const LAYOUT_OF: Readonly<Record<string, HomeLayout>> = {
  founder: "leadership",
  business_head: "leadership",
  digital_marketing_head: "manager",
  operations_head: "manager",
  sales_head: "manager",
  team_lead: "manager",
  sales_exec: "personal",
  sales_ops: "personal",
  account_manager: "personal",
  employee: "personal",
  hr: "personal",
  talent: "personal",
  finance: "personal",
  portal_admin: "admin",
  // Layout names are accepted too, so an admin can point a role at a layout.
  leadership: "leadership",
  manager: "manager",
  personal: "personal",
  admin: "admin",
};

export interface HomeChoice {
  layout: HomeLayout;
  /** The home_page value was missing, malformed or unknown: the personal home (own work only) is shown. */
  fallback: boolean;
}

/**
 * The layout for a home_page value. Anything missing, malformed or unknown
 * opens the personal home, which shows only the person's own work: the safe
 * default, since it widens nothing.
 */
export function homeLayoutFor(homePage: string | null | undefined): HomeChoice {
  if (!homePage || !HOME_PAGE_PATTERN.test(homePage)) {
    return { layout: "personal", fallback: true };
  }
  const layout = LAYOUT_OF[homePage.slice("home/".length)];
  return layout
    ? { layout, fallback: false }
    : { layout: "personal", fallback: true };
}

/** Whole days in India since a moment, in words: "12 days". */
export function daysWaiting(since: string, now: Date): string {
  const day = (at: Date | string) =>
    Date.parse(`${istDateKey(at)}T00:00:00Z`) / 86_400_000;
  const days = Math.max(0, day(now) - day(since));
  return days === 0 ? "since today" : plural(days, "day");
}

/**
 * A day beside today, in words: "Today", "Yesterday", "2 days ago"; one that
 * is further on, or long ago, is the date ("Thu 31 Dec").
 */
export function dayWords(at: string, now: Date): string {
  const day = (value: Date | string) =>
    Date.parse(`${istDateKey(value)}T00:00:00Z`) / 86_400_000;
  const days = day(at) - day(now);
  if (days === 0) return "Today";
  if (days === 1) return "Tomorrow";
  if (days === -1) return "Yesterday";
  return days < 0 && days >= -13
    ? `${-days} days ago`
    : formatDate(at, { now });
}

// ---------------------------------------------------------------- the top

/** The title: the company for the two at the top, else the role and, where it says more, the department. */
export function homeTitle(me: Me): string {
  if (isTop(me.role)) return "Company today";
  if (me.role === "portal_admin") return "Access administration";
  const role = roleLabel(me.role);
  return (me.role === "team_lead" || me.role === "employee") && me.department
    ? `${role} · ${me.department.name}`
    : role;
}

const SEES: Readonly<Record<AppRole, string>> = {
  founder:
    "Every branch, brand, client, task and decision. The private papers of people stay with HR.",
  business_head:
    "All branches and shared functions. The private papers of people stay with HR.",
  digital_marketing_head:
    "Social media, Performance ads, SEO and Influencers. Each Team Lead still owns their department.",
  operations_head:
    "Delivery work across Kiganto Agency, Studio, AI and Tech: status, handoffs and blockers.",
  sales_head: "Every lead and deal, from the first call to the signed SOW.",
  sales_exec: "Your own leads, deals and calls.",
  sales_ops: "Lead routing, clean records and follow-ups across the pipeline.",
  account_manager:
    "Your clients and prospects: their calls, proposals, onboarding and the delivery work for them.",
  team_lead: "Every record in your department and the brands it serves.",
  employee: "Your own tasks and the brands you are assigned to.",
  hr: "Employee records, joiners, leave, reviews and HR requests. No client or commercial records.",
  talent:
    "Hiring requests, candidates, interviews, offers and the handoff of joiners.",
  finance: "Contracts, invoices and payments.",
  portal_admin:
    "Who can sign in, which role they get, and what the panel is connected to. No client, task or HR content.",
};

/** One sentence on what the person sees here (docs/04 §1). `brands`: how many, once it is known. */
export function homeLede(me: Me, brands: number | null = null): string {
  if (!me.department || !brands) return SEES[me.role];
  if (me.role === "team_lead")
    return `Every record in ${me.department.name} and the ${plural(brands, "brand")} it serves.`;
  if (me.role === "employee")
    return `Your own tasks and the ${plural(brands, "brand")} you are assigned to in ${me.department.name}.`;
  return SEES[me.role];
}

/**
 * How today's daily update of somebody stands. `late`: said in red.
 * `state` null: the department has no lead yet.
 */
export function updateWords(state: UpdateState | null): {
  text: string;
  late: boolean;
} {
  const words: Readonly<Record<UpdateState, string>> = {
    submitted: "Today",
    late: "Today, late",
    due: "Due today",
    missing: "Update not submitted",
    off: "Not a working day",
    leave: "On leave",
    not_due: "Not due today",
    not_asked: "No daily update asked",
    not_shown: "Not shown to you",
  };
  return state === null
    ? { text: "No lead yet", late: false }
    : { text: words[state], late: state === "missing" };
}

// ---------------------------------------------------------------- alerts

/**
 * Where an alert opens. link_path is set by the alert engine (spec @sys), but
 * only an app path is followed (one leading "/", no "//" or backslash);
 * anything else opens the alert's own home section instead.
 */
export function alertHref(linkPath: string, linkQuery: string | null): string {
  if (!/^\/(?![/\\])[^\\\s]*$/.test(linkPath) || linkPath.includes("//")) {
    return "/";
  }
  if (!linkQuery) return linkPath;
  const query = linkQuery.replace(/^\?/, "");
  if (!/^[A-Za-z0-9._~&=%+-]*$/.test(query) || query === "") return linkPath;
  return `${linkPath}${linkPath.includes("?") ? "&" : "?"}${query}`;
}

// ---------------------------------------------------------------- updates

/** public.daily_update_board statuses (P1-T15): decided in SQL (G-09), only counted here. */
export interface BoardStatusRow {
  person_id: string;
  day: string;
  status: string;
}

/** Plural words for a count: "1 task", "3 tasks". */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
