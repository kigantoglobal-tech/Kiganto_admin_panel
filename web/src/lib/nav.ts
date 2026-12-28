/**
 * Sidebar items per role (docs/09 §2 and §4, docs/04 §3).
 *
 * UI only. Hiding an item is a convenience, never the control: access is
 * enforced in Postgres by RLS (G-04), so a page opened by URL still shows only
 * what the database returns, or the no-access panel.
 *
 * How the lists are chosen:
 * - a role gets a module when docs/04 §3 gives it any reach there (R, W, S or O);
 * - docs/04 §3 lumps content, ads, SEO, influencer and studio into one row, so
 *   for those pages (and Kiganto AI and Tech) the roles named in docs/09 §4 decide;
 *   Founder, Business Head, Operations Head and Head of Sales see every one of
 *   them in their reach, the Digital Marketing Head sees the Agency ones and
 *   Studio, the Account Manager sees Studio (user decision 2026-12-25), and
 *   team leads and employees see their own department's page;
 * - the four branches of the company are entries of their own (lib/units.ts;
 *   user decision 2026-12-28): Kiganto Agency opens to its four parts, and
 *   Kiganto AI and Kiganto Tech each show their half of what /tech was;
 * - the other entries have the names, groups and order of the prototype's menu
 *   (user decision 2026-12-28). What the prototype has not stands at the end of
 *   its group; the pages one needs least are behind "More" there;
 * - a page still being built is in STILL_TO_COME and shows for nobody;
 * - routes are the `web/src/app/(app)/` folders in FILE_STRUCTURE.md.
 */

import { TOP_ROLES } from "@/lib/top";
import { APP_ROLES, type AppRole } from "./enums";
import { type Branch, branchOf, type DeliveryDepartment } from "./units";

// The roles come from the generated types through enums.ts (P1-T08).
// nav.test.ts still checks them against spec/schema.json.
export { APP_ROLES, type AppRole };

/**
 * Names of lucide-react icons; the layout maps them to components. None may be
 * marked deprecated in the installed package (nav.test.ts checks).
 */
export type NavIcon =
  | "ArrowLeftRight"
  | "BellRing"
  | "Bot"
  | "Briefcase"
  | "CalendarCheck"
  | "CalendarDays"
  | "ChartLine"
  | "CircleCheck"
  | "Clapperboard"
  | "ClipboardList"
  | "Cpu"
  | "DoorOpen"
  | "FileChartColumn"
  | "FolderKanban"
  | "IdCard"
  | "Images"
  | "Inbox"
  | "KeyRound"
  | "Layers"
  | "LayoutDashboard"
  | "Megaphone"
  | "Network"
  | "PenLine"
  | "Plug"
  | "Receipt"
  | "RefreshCw"
  | "SearchCheck"
  | "Settings"
  | "Sheet"
  | "ShieldCheck"
  | "SquareCheckBig"
  | "Star"
  | "Target"
  | "Upload"
  | "UserCheck"
  | "UserPlus"
  | "Users";

/**
 * Pages with an entry below that are still being built on another branch. The
 * entry shows as soon as its line here is gone; nothing else has to change.
 * internal-links.test.ts fails while a page is there and its line is too.
 */
export const STILL_TO_COME: readonly string[] = [];

export interface NavLink {
  id: string;
  label: string;
  href: string;
  icon: NavIcon;
  /** A branch of the company: shown with its coloured square. */
  branch?: Branch;
  /** Another name of the page, for the search window. */
  also?: string;
  /** Stands behind "More" at the end of its group. The phone's list shows it openly. */
  more?: true;
  /** The id of the entry it is a part of: one step further in (Meta Ads under Performance ads). */
  under?: string;
}

/**
 * Links under a heading (Workspace, Admin), or the parts of a branch, which opens
 * and closes (Kiganto Agency). Shown only when it has links.
 */
export interface NavGroup {
  id: string;
  label: string;
  icon: NavIcon;
  branch?: Branch;
  items: NavLink[];
}

export type NavEntry = NavLink | NavGroup;

export function isNavGroup(entry: NavEntry): entry is NavGroup {
  return "items" in entry;
}

interface LinkSpec extends NavLink {
  /** Roles that see the link. */
  roles: readonly AppRole[];
  /** Team leads and employees also see it when their home department is one of these. */
  departments?: readonly DeliveryDepartment[];
}

interface GroupSpec {
  id: string;
  label: string;
  icon: NavIcon;
  branch?: Branch;
  items: readonly LinkSpec[];
}

const ALL = APP_ROLES;
const TOP = TOP_ROLES;
/** docs/04 §3 "Tasks and projects": everyone with reach there. */
const WORK_ROLES = [
  ...TOP,
  "digital_marketing_head",
  "operations_head",
  "sales_head",
  "sales_exec",
  "sales_ops",
  "account_manager",
  "team_lead",
  "employee",
] as const;
/** Every role but Portal Admin, which sees no business records (docs/04 §1). */
const NOT_ADMIN = ALL.filter((role) => role !== "portal_admin");
const ADMIN_PAGES = [...TOP, "portal_admin"] as const;

const branchEntry = (branch: Branch) => ({
  label: branchOf(branch).name,
  icon: branchOf(branch).icon,
  branch,
});

const ADS = {
  roles: [
    ...TOP,
    "digital_marketing_head",
    "operations_head",
    "sales_head",
    "account_manager",
  ],
  departments: ["performance_ads"],
} as const;

const NAV: readonly (LinkSpec | GroupSpec)[] = [
  {
    id: "workspace",
    label: "Workspace",
    icon: "LayoutDashboard",
    items: [
      {
        id: "home",
        label: "Overview",
        also: "Home",
        href: "/",
        icon: "LayoutDashboard",
        roles: ALL,
      },
      {
        id: "inbox",
        label: "Inbox",
        href: "/inbox",
        icon: "Inbox",
        roles: ALL,
      },
      {
        // Everyone can be assigned a task (D9, P1-T14 round 2b), so every role
        // sees Tasks: tasksAccess() gives each role "work", "own" or "read".
        // For an "own" role (Head of Sales, Sales executive, Sales Ops, HR,
        // Talent, Finance, the Portal Admin) /tasks opens My tasks, its only
        // view. Projects stay with docs/04 §3 "Tasks and projects".
        id: "tasks",
        label: "Tasks",
        href: "/tasks",
        icon: "SquareCheckBig",
        roles: ALL,
      },
      {
        id: "updates",
        label: "Daily update",
        also: "Updates",
        href: "/updates",
        icon: "PenLine",
        // docs/04 §3 "Daily updates": HR gets the status-only view
        // ("submitted or missing", P1-T15) and writes its own update
        // (people.daily_update_required); its page remarks stay closed to
        // HR (threads.pages). Portal Admin sees no business records.
        roles: NOT_ADMIN,
      },
      {
        id: "calendar",
        label: "Calendar",
        href: "/calendar",
        icon: "CalendarDays",
        roles: ALL,
      },
      {
        id: "projects",
        label: "Projects",
        href: "/projects",
        icon: "FolderKanban",
        more: true,
        roles: WORK_ROLES,
      },
      {
        // tasks/_lib/access.ts handoffsAccess: the roles of docs/04 §3 "Tasks and projects".
        id: "handoffs",
        label: "Handoffs",
        href: "/handoffs",
        icon: "ArrowLeftRight",
        more: true,
        roles: WORK_ROLES,
      },
      {
        id: "blockers",
        label: "Blockers",
        href: "/blockers",
        icon: "BellRing",
        more: true,
        roles: WORK_ROLES,
      },
    ],
  },
  {
    id: "clients",
    label: "Clients",
    icon: "Briefcase",
    items: [
      {
        id: "brands",
        label: "Brands",
        href: "/brands",
        icon: "Briefcase",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "sales_ops",
          "account_manager",
          "team_lead",
          "employee",
          "finance",
        ],
      },
      {
        // Team leads get only the brief of an opportunity (docs/04 §3), not the pipeline page.
        id: "sales",
        label: "Sales pipeline",
        also: "Sales",
        href: "/sales",
        icon: "Target",
        roles: [
          ...TOP,
          "sales_head",
          "sales_exec",
          "sales_ops",
          "account_manager",
          "finance",
        ],
      },
      {
        id: "billing",
        label: "Billing",
        href: "/billing",
        icon: "Receipt",
        roles: [...TOP, "sales_head", "account_manager", "finance"],
      },
      {
        id: "reports",
        label: "Client reports",
        href: "/reports",
        icon: "FileChartColumn",
        roles: [...TOP, "digital_marketing_head", "account_manager"],
      },
    ],
  },
  {
    id: "agency",
    ...branchEntry("agency"),
    items: [
      {
        id: "content",
        label: "Social media",
        also: "Content calendar",
        href: "/agency/content",
        icon: "Images",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "account_manager",
        ],
        departments: ["social_media", "studio"],
      },
      {
        id: "ads",
        label: "Performance ads",
        href: "/agency/ads",
        icon: "Megaphone",
        ...ADS,
      },
      {
        id: "meta-ads",
        label: "Meta Ads",
        href: "/agency/ads/meta",
        icon: "Megaphone",
        under: "ads",
        ...ADS,
      },
      {
        id: "google-ads",
        label: "Google Ads",
        href: "/agency/ads/google",
        icon: "Megaphone",
        under: "ads",
        ...ADS,
      },
      {
        id: "seo",
        label: "SEO",
        href: "/agency/seo",
        icon: "SearchCheck",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
        ],
        departments: ["seo"],
      },
      {
        id: "influencers",
        label: "Influencers",
        href: "/agency/influencers",
        icon: "Star",
        // The Account Manager records the client's answer there (P3-T07 round 2).
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "account_manager",
        ],
        departments: ["influencer"],
      },
    ],
  },
  {
    id: "studio",
    ...branchEntry("studio"),
    href: "/studio",
    // The Account Manager records the client's answer there (P3-T08 round 2).
    roles: [
      ...TOP,
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "account_manager",
    ],
    departments: ["studio"],
  },
  {
    id: "ai",
    ...branchEntry("ai_studio"),
    href: "/ai",
    roles: [...TOP, "operations_head"],
    departments: ["ai"],
  },
  {
    id: "tech",
    ...branchEntry("tech"),
    href: "/tech",
    roles: [...TOP, "operations_head"],
    departments: ["tech"],
  },
  {
    id: "management",
    label: "Management",
    icon: "Users",
    items: [
      {
        id: "decisions",
        label: "Reviews and decisions",
        also: "Decisions",
        href: "/decisions",
        icon: "CircleCheck",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "account_manager",
          "team_lead",
        ],
      },
      {
        // The heads their own departments, a Team Lead theirs (page of package L4).
        id: "departments",
        label: "Departments",
        href: "/departments",
        icon: "Network",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "team_lead",
        ],
      },
      {
        id: "people",
        label: "People",
        href: "/people",
        icon: "Users",
        roles: ALL,
      },
      {
        id: "kpis",
        label: "Performance",
        also: "KPIs",
        href: "/kpis",
        icon: "ChartLine",
        // The Portal Admin has five KPIs of their own (ADM-01 to ADM-05) and sees
        // no other scorecard there.
        roles: ALL,
      },
      {
        id: "hiring",
        label: "Hiring",
        href: "/hiring",
        icon: "UserPlus",
        roles: [...TOP, "team_lead", "hr", "talent"],
      },
      {
        id: "weekly",
        label: "Weekly summaries",
        href: "/updates/weekly",
        icon: "CalendarCheck",
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "team_lead",
        ],
      },
      {
        id: "handover",
        label: "Handover",
        href: "/handover",
        icon: "ArrowLeftRight",
        more: true,
        // Whoever manages people, and HR (docs/02 F24): their messages link here.
        roles: [
          ...TOP,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "team_lead",
          "hr",
        ],
      },
      {
        // P1-T17 (docs/02 F17): everyone but the Portal Admin may ask for access
        // and may be an approver; the Portal Admin neither asks nor decides
        // (docs/04 §1, QA D-1), as the page and the database say.
        id: "access-requests",
        label: "Access requests",
        href: "/access-requests",
        icon: "DoorOpen",
        more: true,
        roles: NOT_ADMIN,
      },
      {
        // P1-T17: cover while away; the page shows the Portal Admin no-access.
        id: "delegation",
        label: "Delegation",
        href: "/settings/delegation",
        icon: "UserCheck",
        more: true,
        roles: NOT_ADMIN,
      },
    ],
  },
  {
    id: "admin",
    label: "Admin",
    icon: "ShieldCheck",
    items: [
      {
        // Who sees and does what, read only (admin/roles/_lib/matrix.ts).
        id: "roles",
        label: "Roles and visibility",
        href: "/admin/roles",
        icon: "ShieldCheck",
        roles: TOP,
      },
      {
        // HR changes roles, managers and last days too (docs/04 §7).
        id: "people-roles",
        label: "Access mapping",
        also: "People and roles",
        href: "/admin/people-roles",
        icon: "KeyRound",
        roles: [...ADMIN_PAGES, "hr"],
      },
      {
        id: "audit",
        label: "Audit log",
        href: "/admin/audit",
        icon: "ClipboardList",
        roles: ADMIN_PAGES,
      },
      {
        id: "admin-settings",
        label: "Settings",
        href: "/admin/settings",
        icon: "Settings",
        roles: ADMIN_PAGES,
      },
      {
        id: "alert-rules",
        label: "Alert rules",
        href: "/admin/alert-rules",
        icon: "BellRing",
        roles: ADMIN_PAGES,
      },
      {
        // role_profiles: Founder, Business Head and HR write (spec); Portal Admin sets the home page.
        id: "role-profiles",
        label: "Role profiles",
        href: "/admin/role-profiles",
        icon: "IdCard",
        roles: [...ADMIN_PAGES, "hr"],
      },
      {
        id: "integrations",
        label: "Integrations",
        href: "/admin/integrations",
        icon: "Plug",
        roles: ADMIN_PAGES,
      },
      {
        // Whoever a sheet acts for opens it from the message or the alert.
        id: "google-sheets",
        label: "Google Sheets",
        href: "/admin/google-sheets",
        icon: "Sheet",
        roles: ADMIN_PAGES,
      },
      {
        id: "sync-runs",
        label: "Sync runs",
        href: "/admin/sync-runs",
        icon: "RefreshCw",
        roles: ADMIN_PAGES,
      },
      {
        // HR imports people, Finance imports billing (docs/04 §3); P1-T24 (user
        // decision 2026-12-24): the leads and heads load brands and brand members.
        id: "imports",
        label: "Imports",
        href: "/admin/imports",
        icon: "Upload",
        roles: [
          ...ADMIN_PAGES,
          "digital_marketing_head",
          "operations_head",
          "sales_head",
          "account_manager",
          "team_lead",
          "hr",
          "finance",
        ],
      },
    ],
  },
];

export interface NavOptions {
  /**
   * The person's home `departments.code`. Team leads and employees see their
   * department's delivery page (Ads, SEO, Studio and so on); without one they
   * see none of those pages.
   */
  department?: string | null;
  /** Pages without an entry: those still to come. For tests of the menu to be. */
  without?: readonly string[];
}

function sees(
  spec: LinkSpec,
  role: AppRole,
  department: string | null,
): boolean {
  if (spec.roles.includes(role)) return true;
  return (
    (role === "team_lead" || role === "employee") &&
    department !== null &&
    (spec.departments as readonly string[] | undefined)?.includes(
      department,
    ) === true
  );
}

function toLink(spec: LinkSpec): NavLink {
  const { id, label, href, icon, branch, also, more, under } = spec;
  return {
    id,
    label,
    href,
    icon,
    ...(branch && { branch }),
    ...(also && { also }),
    ...(more && { more }),
    ...(under && { under }),
  };
}

/** The sidebar for a role, in display order. Groups without links are left out. */
export function navForRole(
  role: AppRole,
  options: NavOptions = {},
): NavEntry[] {
  const department = options.department ?? null;
  const without = options.without ?? STILL_TO_COME;
  const shows = (spec: LinkSpec) =>
    !without.includes(spec.href) && sees(spec, role, department);
  const entries: NavEntry[] = [];
  for (const spec of NAV) {
    if ("items" in spec) {
      const items = spec.items.filter(shows).map(toLink);
      if (items.length > 0) {
        entries.push({
          id: spec.id,
          label: spec.label,
          icon: spec.icon,
          ...(spec.branch && { branch: spec.branch }),
          items,
        });
      }
    } else if (shows(spec)) {
      entries.push(toLink(spec));
    }
  }
  return entries;
}

/** Every link in order, groups opened up: for the mobile "More" sheet and the command palette. */
export function flattenNav(entries: readonly NavEntry[]): NavLink[] {
  return entries.flatMap((entry) =>
    isNavGroup(entry) ? entry.items : [entry],
  );
}

/**
 * The projects and records of Kiganto AI and Kiganto Tech share the addresses
 * under /tech. On a page of a Kiganto AI one (it says so itself:
 * components/layout/branch-page.tsx) this is the address as the menu sees it.
 */
export function placePath(pathname: string, branch: Branch | null): string {
  return branch === "ai_studio" && pathname.startsWith("/tech/")
    ? `/ai${pathname.slice("/tech".length)}`
    : pathname;
}

/**
 * The href of the link to mark as the current page: the longest one that is
 * `pathname` or a parent of it ("/brands" for "/brands/urban-threads"). "/" only
 * matches the home page itself.
 */
export function activeHref(
  pathname: string,
  entries: readonly NavEntry[],
): string | null {
  let best: string | null = null;
  for (const { href } of flattenNav(entries)) {
    const matches =
      href === "/"
        ? pathname === "/"
        : pathname === href || pathname.startsWith(`${href}/`);
    if (matches && (best === null || href.length > best.length)) best = href;
  }
  return best;
}

/** A step of the way to the page a person is on; the last one has no href. */
export interface Crumb {
  label: string;
  href?: string;
}

/** Pages outside the menu (docs/09 §4), and the way to them. */
const OUTSIDE: readonly { href: string; label: string }[] = [
  { href: "/settings", label: "Settings" },
  { href: "/handoffs", label: "Handoffs" },
  { href: "/blockers", label: "Blockers" },
  // For who may open a project there without the entry in their menu.
  { href: "/ai", label: branchOf("ai_studio").name },
  { href: "/tech", label: branchOf("tech").name },
];

/** The last part of a path in words; a path holds no more than this about the page. */
const PARTS: Readonly<Record<string, string>> = {
  new: "New",
  access: "My access",
  accounts: "Social accounts",
  calendar: "My calendar",
  campaigns: "Campaign",
  candidates: "Candidate",
  categories: "Categories",
  checklists: "QC checklists",
  creators: "Creator",
  delegation: "Delegation",
  defects: "Defect",
  evaluations: "Evaluation",
  holidays: "Holidays",
  incidents: "Incident",
  issues: "Issue",
  keywords: "Keyword",
  me: "My page",
  profile: "My profile",
  releases: "Release",
  sites: "Site",
};

/** A code people know (KG-1091, AM-08), which names the record better than any word. */
const CODE = /^[A-Z][A-Z0-9_]*-[A-Z0-9-]*\d[A-Z0-9-]*$/;

function partLabel(
  rest: readonly string[],
  list: string,
  name: string | null,
): string {
  const last = rest[rest.length - 1];
  return (
    rest.find((part) => CODE.test(part)) ??
    PARTS[last] ??
    PARTS[rest[rest.length - 2] ?? ""] ??
    name ??
    (list === "/brands" ? "Brand" : "Details")
  );
}

/**
 * The way to a page (docs/09 §2), from the address and this person's menu:
 * "Tasks", or "Tasks" (a link) and "KG-1091". Only the second is shown, above
 * the title (components/layout/Crumbs.tsx).
 */
export function breadcrumbs(
  pathname: string,
  entries: readonly NavEntry[],
  /** What the page calls itself, where its address says neither a code nor what it is. */
  name: string | null = null,
): Crumb[] {
  // The list behind a number of the home (/home/[tile]).
  if (pathname.split("/")[1] === "home")
    return [{ label: "Overview", href: "/" }, { label: name ?? "Details" }];
  const inMenu = activeHref(pathname, entries);
  const page = inMenu
    ? flattenNav(entries).find((link) => link.href === inMenu)
    : OUTSIDE.find(
        ({ href }) => pathname === href || pathname.startsWith(`${href}/`),
      );
  if (!page) return [{ label: "Kiganto OS" }];
  const rest = pathname.slice(page.href.length).split("/").filter(Boolean);
  if (rest.length === 0) return [{ label: page.label }];
  return [
    { label: page.label, href: page.href },
    { label: partLabel(rest, page.href, name) },
  ];
}
