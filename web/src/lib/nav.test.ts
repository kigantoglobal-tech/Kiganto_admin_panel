import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as lucide from "lucide-react";
import { describe, expect, it } from "vitest";
import type { Database } from "@/types/database";
import {
  APP_ROLES,
  type AppRole,
  type NavEntry,
  activeHref,
  breadcrumbs,
  flattenNav,
  isNavGroup,
  navForRole,
  placePath,
  STILL_TO_COME,
} from "./nav";
import { BRANCHES, DELIVERY_DEPARTMENTS } from "./units";
import { handoffsAccess, tasksAccess } from "@/app/(app)/tasks/_lib/access";

/** Routes under web/src/app/(app)/ in FILE_STRUCTURE.md and docs/09 §4. */
const ROUTES = new Set([
  "/",
  "/inbox",
  "/brands",
  "/sales",
  "/tasks",
  "/handoffs",
  "/blockers",
  "/projects",
  "/updates",
  "/updates/weekly",
  "/calendar",
  "/departments",
  "/agency/content",
  "/agency/ads",
  "/agency/ads/meta",
  "/agency/ads/google",
  "/agency/seo",
  "/agency/influencers",
  "/studio",
  "/ai",
  "/tech",
  "/billing",
  "/reports",
  "/kpis",
  "/people",
  "/hiring",
  "/decisions",
  "/handover",
  "/access-requests",
  "/settings",
  "/settings/delegation",
  "/admin/settings",
  "/admin/alert-rules",
  "/admin/role-profiles",
  "/admin/integrations",
  "/admin/google-sheets",
  "/admin/imports",
  "/admin/sync-runs",
  "/admin/audit",
  "/admin/people-roles",
  "/admin/roles",
]);

/** Words allowed to keep capitals inside a sentence-case label. */
const PROPER_WORDS = new Set([
  "SEO",
  "Agency",
  "Studio",
  "AI",
  "Tech",
  "Ads",
  "Google",
  "Sheets",
]);

/**
 * Icon names declared in the installed lucide-react typings, and those marked
 * `@deprecated` there. The package has no runtime deprecation flag; its typings
 * carry the JSDoc tag on each `declare const <Name>: LucideIcon;`.
 */
function lucideTypings(): { declared: Set<string>; deprecated: Set<string> } {
  let dir = dirname(createRequire(import.meta.url).resolve("lucide-react"));
  const isRoot = (path: string) =>
    existsSync(join(path, "package.json")) &&
    JSON.parse(readFileSync(join(path, "package.json"), "utf8")).name ===
      "lucide-react";
  while (!isRoot(dir)) {
    if (dirname(dir) === dir) throw new Error("lucide-react root not found");
    dir = dirname(dir);
  }
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as {
    typings?: string;
    types?: string;
  };
  const dts = readFileSync(join(dir, pkg.typings ?? pkg.types ?? ""), "utf8");
  const declared = new Set<string>();
  const deprecated = new Set<string>();
  const icon =
    /\/\*\*((?:(?!\*\/)[\s\S])*)\*\/\s*declare const (\w+): LucideIcon;/g;
  for (const [, doc, name] of dts.matchAll(icon)) {
    declared.add(name);
    if (doc.includes("@deprecated")) deprecated.add(name);
  }
  return { declared, deprecated };
}

/** Every label and icon in any role's sidebar, for any department. */
const ALL_ENTRIES: NavEntry[] = APP_ROLES.flatMap((role) =>
  [
    null,
    "social_media",
    "performance_ads",
    "seo",
    "influencer",
    "studio",
    "ai",
    "tech",
  ].flatMap((department) => {
    const entries = navForRole(role, { department, without: [] });
    return [...entries, ...flattenNav(entries)];
  }),
);

const hrefs = (role: AppRole, department?: string) =>
  flattenNav(navForRole(role, { department })).map((link) => link.href);

function whoSees(href: string, department?: string): AppRole[] {
  return APP_ROLES.filter((role) => hrefs(role, department).includes(href));
}

describe("role list", () => {
  it("matches the app_role enum in spec/schema.json", () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const path = join(here, "..", "..", "..", "spec", "schema.json");
    const schema = JSON.parse(readFileSync(path, "utf8")) as {
      enums: { app_role: { values: string[] } };
    };
    expect([...APP_ROLES]).toEqual(schema.enums.app_role.values);
  });

  it("is the same set as the generated app_role type (checked by tsc)", () => {
    type Generated = Database["public"]["Enums"]["app_role"];
    const same: [AppRole] extends [Generated]
      ? [Generated] extends [AppRole]
        ? true
        : false
      : false = true;
    expect(same).toBe(true);
  });
});

describe("navForRole", () => {
  it.each(APP_ROLES)(
    "gives %s a nav list that starts with Overview and Inbox",
    (role) => {
      const entries = navForRole(role);
      expect(entries.length).toBeGreaterThan(1);
      expect(
        flattenNav(entries)
          .slice(0, 2)
          .map((link) => link.id),
      ).toEqual(["home", "inbox"]);
    },
  );

  it.each(APP_ROLES)(
    "gives %s only known routes, once each, and no empty groups",
    (role) => {
      const entries = navForRole(role, { department: "performance_ads" });
      for (const entry of entries) {
        if (isNavGroup(entry)) expect(entry.items.length).toBeGreaterThan(0);
      }
      const links = flattenNav(entries);
      for (const link of links)
        expect(ROUTES.has(link.href), link.href).toBe(true);
      expect(new Set(links.map((link) => link.href)).size).toBe(links.length);
      expect(new Set(links.map((link) => link.id)).size).toBe(links.length);
    },
  );

  it("uses lucide icons that the installed package does not mark deprecated", () => {
    const { declared, deprecated } = lucideTypings();
    // The typings were found and parsed (lucide-react 1.94.0 declares 2,199 icons).
    expect(declared.size).toBeGreaterThan(1000);
    // The marker is read (1.94.0 marks 19, e.g. ReceiptIndianRupee). If an upgrade
    // marks none, this line can go; the check below still runs.
    expect(deprecated.size).toBeGreaterThan(0);
    for (const { icon } of ALL_ENTRIES) {
      expect(declared.has(icon), icon).toBe(true);
      expect(deprecated.has(icon), `${icon} is deprecated`).toBe(false);
    }
  });

  it("uses sentence-case labels without emoji and real lucide icons", () => {
    for (const { label, icon } of ALL_ENTRIES) {
      const [first, ...rest] = label.split(" ");
      expect(first[0], label).toBe(first[0].toUpperCase());
      for (const word of rest) {
        expect(
          PROPER_WORDS.has(word) || word === word.toLowerCase(),
          label,
        ).toBe(true);
      }
      expect(/\p{Extended_Pictographic}/u.test(label), label).toBe(false);
      expect(lucide[icon as keyof typeof lucide], icon).toBeDefined();
    }
  });

  it("follows the docs/04 §3 module matrix", () => {
    expect(whoSees("/sales")).toEqual([
      "founder",
      "business_head",
      "sales_head",
      "sales_exec",
      "sales_ops",
      "account_manager",
      "finance",
    ]);
    expect(whoSees("/billing")).toEqual([
      "founder",
      "business_head",
      "sales_head",
      "account_manager",
      "finance",
    ]);
    expect(whoSees("/admin/audit")).toEqual([
      "founder",
      "business_head",
      "portal_admin",
    ]);
    expect(whoSees("/hiring")).toEqual([
      "founder",
      "business_head",
      "team_lead",
      "hr",
      "talent",
    ]);
    expect(whoSees("/decisions")).toEqual([
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "account_manager",
      "team_lead",
    ]);
    // P1-T24: the leads and heads load brands and brand members.
    expect(whoSees("/admin/imports")).toEqual([
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "account_manager",
      "team_lead",
      "hr",
      "finance",
      "portal_admin",
    ]);
    for (const role of [
      "sales_exec",
      "hr",
      "talent",
      "portal_admin",
    ] as const) {
      expect(hrefs(role), role).not.toContain("/brands");
    }
    for (const role of APP_ROLES)
      expect(hrefs(role), role).toContain("/people");
  });

  it("shows Tasks to every role (D9) and keeps Projects and Updates to the roles docs/04 §3 gives them", () => {
    // D9 (P1-T14 round 2b): anyone can be assigned a task, and tasksAccess()
    // gives every role a way in ("own" roles: My tasks only).
    expect(whoSees("/tasks")).toEqual([...APP_ROLES]);
    for (const role of APP_ROLES)
      expect(["work", "own"], role).toContain(tasksAccess(role));
    expect(whoSees("/projects")).toEqual([
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "sales_exec",
      "sales_ops",
      "account_manager",
      "team_lead",
      "employee",
    ]);
    expect(whoSees("/updates")).toEqual([
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "sales_head",
      "sales_exec",
      "sales_ops",
      "account_manager",
      "team_lead",
      "employee",
      "hr",
      "talent",
      "finance",
    ]);
    for (const role of ["hr", "talent", "finance"] as const) {
      expect(hrefs(role), role).toContain("/tasks");
      expect(hrefs(role), role).not.toContain("/projects");
    }
    // P1-T15: HR opens /updates for its own update and the status-only view.
    expect(hrefs("hr")).toContain("/updates");
  });

  it("shows Handoffs and Blockers to who may open them (S-8)", () => {
    const may = APP_ROLES.filter(handoffsAccess);
    expect(whoSees("/handoffs")).toEqual(may);
    expect(whoSees("/blockers")).toEqual(may);
  });

  it("shows Portal Admin no business records (docs/04 §1)", () => {
    expect(hrefs("portal_admin")).toEqual([
      "/",
      "/inbox",
      // D9: their own assigned tasks (My tasks), no other task.
      "/tasks",
      "/calendar",
      "/people",
      // Their own five KPIs (ADM-01 to ADM-05), counts only (P5-GLUE).
      "/kpis",
      "/admin/people-roles",
      "/admin/audit",
      "/admin/settings",
      "/admin/alert-rules",
      "/admin/role-profiles",
      "/admin/integrations",
      "/admin/google-sheets",
      "/admin/sync-runs",
      "/admin/imports",
    ]);
  });

  it("gives Access requests and Delegation to everyone but the Portal Admin (P1-T17)", () => {
    const notAdmin = APP_ROLES.filter((role) => role !== "portal_admin");
    expect(whoSees("/access-requests")).toEqual(notAdmin);
    expect(whoSees("/settings/delegation")).toEqual(notAdmin);
  });

  it("shows the Founder every module", () => {
    const founder = new Set(hrefs("founder"));
    const others = APP_ROLES.flatMap((role) => hrefs(role, "studio"));
    for (const href of others) expect(founder.has(href), href).toBe(true);
  });

  it("gives the Agency pages and Studio to the Digital Marketing Head but not Kiganto AI and Tech", () => {
    const dmh = hrefs("digital_marketing_head");
    expect(dmh).toEqual(
      expect.arrayContaining([
        "/agency/content",
        "/agency/ads",
        "/agency/seo",
        "/agency/influencers",
        "/studio",
      ]),
    );
    expect(dmh).not.toContain("/ai");
    expect(dmh).not.toContain("/tech");
  });

  it("gives team leads and employees their own department's page only", () => {
    const delivery = [
      "/agency/content",
      "/agency/ads",
      "/agency/seo",
      "/agency/influencers",
      "/studio",
      "/ai",
      "/tech",
    ];
    const pages = (role: AppRole, department?: string) =>
      hrefs(role, department).filter((href) => delivery.includes(href));

    expect(pages("employee")).toEqual([]);
    expect(pages("employee", "hr")).toEqual([]);
    expect(pages("employee", "performance_ads")).toEqual(["/agency/ads"]);
    expect(pages("employee", "social_media")).toEqual(["/agency/content"]);
    expect(pages("team_lead", "seo")).toEqual(["/agency/seo"]);
    expect(pages("team_lead", "influencer")).toEqual(["/agency/influencers"]);
    expect(pages("team_lead", "studio")).toEqual([
      "/agency/content",
      "/studio",
    ]);
    expect(pages("employee", "ai")).toEqual(["/ai"]);
    expect(pages("employee", "tech")).toEqual(["/tech"]);
    // The department only widens team leads and employees.
    expect(pages("hr", "studio")).toEqual([]);
    expect(pages("account_manager", "seo")).toEqual([
      "/agency/content",
      "/agency/ads",
      "/agency/influencers",
      "/studio",
    ]);
  });

  it("drops the Agency group when a role has no Agency page", () => {
    expect(
      navForRole("employee", { department: "tech" }).map((entry) => entry.id),
    ).not.toContain("agency");
  });

  it("returns a fresh list each call", () => {
    const first = navForRole("founder");
    first.pop();
    expect(navForRole("founder")).not.toEqual(first);
  });
});

/**
 * What each role saw before the menu got the prototype's groups and names
 * (28 Dec 2026): nobody gained or lost an entry, but the Portal Admin, who has
 * KPIs since that day. The order has its own test.
 */
const WORK = "/tasks /handoffs /blockers /projects /updates";
const AGENCY = "/agency/content /agency/ads /agency/seo /agency/influencers";
const MINE = "/access-requests /settings/delegation";
const ADMIN =
  "/admin/settings /admin/alert-rules /admin/role-profiles /admin/people-roles /admin/integrations /admin/google-sheets /admin/sync-runs /admin/imports /admin/audit";
const TOP_MENU = `/ /inbox /brands /sales /billing /reports ${WORK} /updates/weekly /calendar ${AGENCY} /studio /ai /tech /kpis /people /hiring /handover /decisions ${MINE} ${ADMIN}`;
const BEFORE: Readonly<Record<AppRole, string>> = {
  founder: TOP_MENU,
  business_head: TOP_MENU,
  digital_marketing_head: `/ /inbox /brands /reports ${WORK} /updates/weekly /calendar ${AGENCY} /studio /kpis /people /handover /decisions ${MINE} /admin/imports`,
  operations_head: `/ /inbox /brands ${WORK} /updates/weekly /calendar ${AGENCY} /studio /ai /tech /kpis /people /handover /decisions ${MINE} /admin/imports`,
  sales_head: `/ /inbox /brands /sales /billing ${WORK} /updates/weekly /calendar ${AGENCY} /studio /kpis /people /handover /decisions ${MINE} /admin/imports`,
  sales_exec: `/ /inbox /sales ${WORK} /calendar /kpis /people ${MINE}`,
  sales_ops: `/ /inbox /brands /sales ${WORK} /calendar /kpis /people ${MINE}`,
  account_manager: `/ /inbox /brands /sales /billing /reports ${WORK} /calendar /agency/content /agency/ads /agency/influencers /studio /kpis /people /decisions ${MINE} /admin/imports`,
  team_lead: `/ /inbox /brands ${WORK} /updates/weekly /calendar /kpis /people /hiring /handover /decisions ${MINE} /admin/imports`,
  employee: `/ /inbox /brands ${WORK} /calendar /kpis /people ${MINE}`,
  hr: `/ /inbox /tasks /updates /calendar /kpis /people /hiring /handover ${MINE} /admin/role-profiles /admin/people-roles /admin/imports`,
  talent: `/ /inbox /tasks /updates /calendar /kpis /people /hiring ${MINE}`,
  finance: `/ /inbox /brands /sales /billing /tasks /updates /calendar /kpis /people ${MINE} /admin/imports`,
  portal_admin: `/ /inbox /tasks /calendar /people /kpis ${ADMIN}`,
};
const sorted = (list: string) => list.split(" ").sort();

/** Heading, then its entries; ">" one step in, "+" behind More. */
function drawn(entries: NavEntry[]): string[] {
  return entries.map((entry) =>
    isNavGroup(entry)
      ? `${entry.label}: ${entry.items
          .map((l) => `${l.under ? "> " : ""}${l.more ? "+ " : ""}${l.label}`)
          .join(", ")}`
      : entry.label,
  );
}

describe("the menu of the prototype (user decision, 28 Dec 2026)", () => {
  const BRANCH_LINES = ["Kiganto Studio", "Kiganto AI", "Kiganto Tech"];

  it("has its groups, names and order, with the branches between them", () => {
    expect(drawn(navForRole("founder", { without: [] }))).toEqual([
      "Workspace: Overview, Inbox, Tasks, Daily update, Calendar, + Projects, + Handoffs, + Blockers",
      "Clients: Brands, Sales pipeline, Billing, Client reports",
      "Kiganto Agency: Social media, Performance ads, > Meta Ads, > Google Ads, SEO, Influencers",
      ...BRANCH_LINES,
      "Management: Reviews and decisions, Departments, People, Performance, Hiring, Weekly summaries, + Handover, + Access requests, + Delegation",
      "Admin: Roles and visibility, Access mapping, Audit log, Settings, Alert rules, Role profiles, Integrations, Google Sheets, Sync runs, Imports",
    ]);
  });

  it("shows no entry for a page that is still being built, and names each one", () => {
    const all = flattenNav(navForRole("founder", { without: [] }));
    const now = hrefs("founder");
    for (const page of STILL_TO_COME) {
      expect(all.map((link) => link.href)).toContain(page);
      expect(now).not.toContain(page);
    }
    expect(all).toHaveLength(now.length + STILL_TO_COME.length);
  });

  it("gives each new page to its people only", () => {
    const sees = (href: string, department?: string) =>
      APP_ROLES.filter((role) =>
        flattenNav(navForRole(role, { department, without: [] })).some(
          (link) => link.href === href,
        ),
      );
    expect(sees("/admin/roles")).toEqual(["founder", "business_head"]);
    expect(sees("/departments")).toEqual([
      "founder",
      "business_head",
      "digital_marketing_head",
      "operations_head",
      "team_lead",
    ]);
    for (const department of [undefined, "performance_ads", "seo"])
      for (const page of ["/agency/ads/meta", "/agency/ads/google"])
        expect(sees(page, department)).toEqual(
          whoSees("/agency/ads", department),
        );
  });

  it("finds a renamed page by its old name too", () => {
    const also = Object.fromEntries(
      flattenNav(navForRole("founder")).flatMap((l) =>
        l.also ? [[l.also, l.label]] : [],
      ),
    );
    expect(also).toEqual({
      Home: "Overview",
      Updates: "Daily update",
      Sales: "Sales pipeline",
      "Content calendar": "Social media",
      Decisions: "Reviews and decisions",
      KPIs: "Performance",
      "People and roles": "Access mapping",
    });
  });
});

describe("the branches of the company (user decision, 28 Dec 2026)", () => {
  /** Pages that came after; who gets them is tested above, "gives each new page to its people only". */
  const NEW = [
    "/departments",
    "/agency/ads/meta",
    "/agency/ads/google",
    "/admin/roles",
  ];
  const before = (role: AppRole, department?: string) =>
    hrefs(role, department).filter((href) => !NEW.includes(href));

  it.each(APP_ROLES)("%s sees the entries they saw before", (role) => {
    expect(before(role).sort()).toEqual(sorted(BEFORE[role]));
  });

  it("a Team Lead and an employee see their own department's page on top, no one else does", () => {
    const own = {
      social_media: "/agency/content",
      performance_ads: "/agency/ads",
      seo: "/agency/seo",
      influencer: "/agency/influencers",
      studio: "/agency/content /studio",
      ai: "/ai",
      tech: "/tech",
    };
    for (const role of APP_ROLES)
      for (const department of DELIVERY_DEPARTMENTS) {
        const widens = role === "team_lead" || role === "employee";
        expect(
          before(role, department).sort(),
          `${role} ${department}`,
        ).toEqual(
          sorted(widens ? `${BEFORE[role]} ${own[department]}` : BEFORE[role]),
        );
      }
  });

  it.each(["founder", "business_head", "operations_head"] as const)(
    "shows them to a %s with their names, in their order, the four parts under Kiganto Agency",
    (role) => {
      const branches = navForRole(role).filter((entry) => entry.branch);
      expect(
        branches.map((entry) => [
          entry.label,
          ...(isNavGroup(entry) ? entry.items.map((item) => item.label) : []),
        ]),
      ).toEqual([
        [
          "Kiganto Agency",
          "Social media",
          "Performance ads",
          "Meta Ads",
          "Google Ads",
          "SEO",
          "Influencers",
        ],
        ["Kiganto Studio"],
        ["Kiganto AI"],
        ["Kiganto Tech"],
      ]);
      expect(branches.map((entry) => entry.branch)).toEqual(
        BRANCHES.map((branch) => branch.code),
      );
    },
  );
});

describe("activeHref", () => {
  const entries = navForRole("founder");

  it("marks the longest matching link", () => {
    expect(activeHref("/", entries)).toBe("/");
    expect(activeHref("/brands", entries)).toBe("/brands");
    expect(activeHref("/brands/urban-threads", entries)).toBe("/brands");
    expect(activeHref("/updates", entries)).toBe("/updates");
    expect(activeHref("/updates/weekly", entries)).toBe("/updates/weekly");
    expect(activeHref("/admin/alert-rules/task_overdue", entries)).toBe(
      "/admin/alert-rules",
    );
  });

  it("does not match a different page that shares a prefix", () => {
    expect(activeHref("/brandsx", entries)).toBeNull();
    expect(activeHref("/settings", entries)).toBeNull();
  });
});

describe("the pages Kiganto AI and Kiganto Tech share", () => {
  const PROJECT = "/tech/projects/PRJ-0001";
  const at = (
    branch: "ai_studio" | "tech" | null,
    entries: NavEntry[],
    path = PROJECT,
  ) => activeHref(placePath(path, branch), entries);

  it("mark the entry of the branch the record is of", () => {
    const both = navForRole("founder");
    expect(at("ai_studio", both)).toBe("/ai");
    expect(at("tech", both)).toBe("/tech");
    expect(at(null, both, "/ai")).toBe("/ai");
    expect(at("ai_studio", both, "/tech")).toBe("/tech");
  });

  it("never mark the other branch for someone who has one of them", () => {
    const ai = navForRole("employee", { department: "ai" });
    expect(at("ai_studio", ai)).toBe("/ai");
    expect(at("tech", ai)).toBeNull();
  });

  it("show the way back to that branch, also without the entry in the menu", () => {
    for (const role of ["founder", "account_manager"] as const) {
      const entries = navForRole(role);
      expect(breadcrumbs(placePath(PROJECT, "ai_studio"), entries)).toEqual([
        { label: "Kiganto AI", href: "/ai" },
        { label: "PRJ-0001" },
      ]);
      expect(breadcrumbs(placePath(PROJECT, "tech"), entries)).toEqual([
        { label: "Kiganto Tech", href: "/tech" },
        { label: "PRJ-0001" },
      ]);
    }
  });
});

describe("breadcrumbs (docs/09 §2)", () => {
  const entries = navForRole("team_lead", { department: "seo" });
  const way = (path: string) =>
    breadcrumbs(path, entries).map((c) => (c.href ? `${c.label} > ` : c.label));
  it.each([
    ["/tasks", "Tasks"],
    ["/tasks/KG-1091", "Tasks > KG-1091"],
    ["/tasks/new", "Tasks > New"],
    [
      "/kpis/AM-08/person/a0000000-0000-4000-8000-000000000001",
      "Performance > AM-08",
    ],
    ["/agency/seo/sites/a0000000-0000-4000-8000-000000000001", "SEO > Site"],
    ["/people/holidays", "People > Holidays"],
    ["/people/a0000000-0000-4000-8000-000000000001", "People > Details"],
    ["/home/tasks_overdue", "Overview > Details"],
    // Outside the menu: before, all of these were called "Kiganto OS".
    ["/settings", "Settings"],
    ["/settings/profile", "Settings > My profile"],
    ["/handoffs", "Handoffs"],
    ["/blockers/new", "Blockers > New"],
    ["/somewhere", "Kiganto OS"],
  ])("%s", (path, want) => {
    expect(way(path).join("")).toBe(want);
  });

  it("takes the page's own name where the address holds only an id", () => {
    const named = (path: string) =>
      breadcrumbs(path, navForRole("founder"), "Demo Foods").at(-1)?.label;
    expect(named("/brands/demo-foods")).toBe("Demo Foods");
    expect(named("/people/a0000000-0000-4000-8000-000000000001")).toBe(
      "Demo Foods",
    );
    expect(named("/home/tasks_overdue")).toBe("Demo Foods");
    // A code, a word of the address and a list say it better themselves.
    expect(named("/tasks/KG-1091")).toBe("KG-1091");
    expect(named("/tasks/new")).toBe("New");
    expect(named("/brands")).toBe("Brands");
  });

  it("the way back from a list behind a number is the home itself", () => {
    expect(breadcrumbs("/home/x", entries)[0].href).toBe("/");
  });
});
