import { readdirSync } from "node:fs";
import { join } from "node:path";
import { ID } from "./a11y-records";

// Every page of the app, for a11y.spec.ts (P5-T02). The routes come from the
// file tree, so a new page cannot be forgotten: a page without a line in
// VISITS fails src/a11y-routes.test.ts, and the browser test again. Nothing
// here needs a browser or a database, so the web tests can check it.

/** The seeded person of each role that looks at pages (supabase/seed.sql). */
export const PEOPLE = {
  founder: ["01", "asha"],
  business_head: ["02", "bharat"],
  digital_marketing_head: ["03", "chitra"],
  sales_head: ["05", "esha"],
  account_manager: ["08", "harish"],
  team_lead: ["09", "isha"],
  employee: ["10", "jai"],
  hr: ["11", "kavya"],
  finance: ["13", "meera"],
  portal_admin: ["14", "nikhil"],
} as const;
export type Role = keyof typeof PEOPLE;

export const personOf = (role: Role) => ({
  id: `a0000000-0000-4000-8000-0000000000${PEOPLE[role][0]}`,
  email: `${PEOPLE[role][1]}.test@kigantoglobal.test`,
});

export interface Visit {
  /** Who opens it; "nobody" is a signed-out visitor. */
  as: Role | "nobody";
  /** What to open; without it, the route itself. */
  path?: string;
  /** The page sends on to another one of this app. */
  sendsOn?: boolean;
  /** The page is itself the no-access page, so its panel is right there. */
  noAccess?: boolean;
  /** What the browser loads after the page is there: wait for this. */
  shows?: string;
}

const TECH = ["defects", "releases", "incidents", "evaluations"] as const;

/** Who looks at which page: whoever sees the most of it, and other roles where it is another page for them. */
export const VISITS: Readonly<Record<string, readonly Visit[]>> = {
  "/": [
    { as: "founder" },
    { as: "team_lead" },
    { as: "employee" },
    { as: "portal_admin" },
  ],
  "/home/[tile]": [
    { as: "founder", path: "/home/approvals" },
    { as: "founder", path: "/home/unit-revenue" },
    { as: "employee", path: "/home/my-open" },
  ],
  "/login": [{ as: "nobody" }],
  "/login/test": [{ as: "nobody" }],
  "/no-access": [{ as: "employee", noAccess: true }],
  "/inbox": [{ as: "team_lead" }],
  "/access-requests": [{ as: "business_head" }],

  "/admin/alert-rules": [{ as: "business_head" }],
  "/admin/audit": [{ as: "founder" }],
  "/admin/google-sheets": [{ as: "portal_admin" }],
  "/admin/imports": [{ as: "portal_admin" }],
  "/admin/integrations": [{ as: "portal_admin" }],
  "/admin/people-roles": [
    { as: "business_head" },
    { as: "business_head", path: "/admin/people-roles?view=leads" },
  ],
  "/admin/role-profiles": [{ as: "business_head" }],
  "/admin/roles": [{ as: "founder" }],
  "/admin/settings": [{ as: "business_head" }],
  "/admin/sync-runs": [{ as: "portal_admin" }],

  "/agency/ads": [{ as: "digital_marketing_head" }],
  "/agency/ads/google": [{ as: "digital_marketing_head" }],
  "/agency/ads/meta": [
    { as: "digital_marketing_head" },
    { as: "digital_marketing_head", path: "/agency/ads/meta?show=fix" },
  ],
  "/agency/ads/new": [{ as: "digital_marketing_head" }],
  "/agency/ads/[id]": [
    { as: "digital_marketing_head", path: `/agency/ads/${ID.adAccount}` },
  ],
  "/agency/content": [
    { as: "team_lead" },
    { as: "team_lead", path: "/agency/content?view=month" },
    { as: "team_lead", path: "/agency/content?view=list" },
  ],
  "/agency/content/accounts": [{ as: "team_lead" }],
  "/agency/content/checklists": [{ as: "team_lead" }],
  "/agency/content/new": [{ as: "team_lead" }],
  "/agency/content/[id]": [
    { as: "team_lead", path: `/agency/content/${ID.post}` },
  ],
  "/agency/influencers": [
    { as: "digital_marketing_head" },
    {
      as: "digital_marketing_head",
      path: "/agency/influencers?tab=creators",
    },
  ],
  "/agency/influencers/campaigns/new": [{ as: "digital_marketing_head" }],
  "/agency/influencers/campaigns/[id]": [
    {
      as: "digital_marketing_head",
      path: `/agency/influencers/campaigns/${ID.campaign}`,
    },
  ],
  "/agency/influencers/campaigns/[id]/creators/[entry]": [
    {
      as: "digital_marketing_head",
      path: `/agency/influencers/campaigns/${ID.campaign}/creators/${ID.entry}`,
    },
  ],
  "/agency/influencers/creators/new": [{ as: "digital_marketing_head" }],
  "/agency/influencers/creators/[id]": [
    {
      as: "digital_marketing_head",
      path: `/agency/influencers/creators/${ID.creator}`,
    },
  ],
  "/agency/seo": [
    { as: "digital_marketing_head" },
    { as: "digital_marketing_head", path: "/agency/seo?tab=keywords" },
    { as: "digital_marketing_head", path: "/agency/seo?tab=issues" },
  ],
  "/agency/seo/sites/new": [{ as: "digital_marketing_head" }],
  "/agency/seo/sites/[id]": [
    { as: "digital_marketing_head", path: `/agency/seo/sites/${ID.site}` },
  ],
  "/agency/seo/keywords/[id]": [
    {
      as: "digital_marketing_head",
      path: `/agency/seo/keywords/${ID.keyword}`,
    },
  ],
  "/agency/seo/issues/[id]": [
    { as: "digital_marketing_head", path: `/agency/seo/issues/${ID.issue}` },
  ],

  "/billing": [
    { as: "finance" },
    { as: "finance", path: "/billing?tab=all" },
    { as: "finance", path: "/billing?tab=renewals" },
  ],
  "/billing/new": [{ as: "finance" }],
  "/billing/[id]": [{ as: "finance", path: `/billing/${ID.invoice}` }],

  "/blockers": [{ as: "team_lead" }],
  "/blockers/new": [{ as: "team_lead" }],
  "/blockers/[id]": [{ as: "team_lead", path: `/blockers/${ID.blocker}` }],
  "/handoffs": [{ as: "team_lead" }],
  "/handoffs/new": [{ as: "team_lead" }],
  "/handoffs/[id]": [{ as: "team_lead", path: `/handoffs/${ID.handoff}` }],
  "/departments": [
    { as: "founder" },
    { as: "digital_marketing_head" },
    { as: "team_lead" },
  ],
  "/decisions": [
    { as: "business_head" },
    { as: "business_head", path: `/decisions?decide=${ID.decision}` },
    { as: "team_lead" },
  ],
  "/decisions/new": [{ as: "team_lead" }],
  "/decisions/[id]": [
    { as: "business_head", path: `/decisions/${ID.decision}` },
  ],

  "/brands": [
    { as: "account_manager" },
    { as: "founder" },
    { as: "founder", path: "/brands?add=1" },
    { as: "employee" },
  ],
  "/brands/[slug]": [
    { as: "account_manager", path: "/brands/demo-foods" },
    { as: "account_manager", path: "/brands/demo-foods?tab=scope" },
    { as: "account_manager", path: "/brands/demo-foods?tab=work" },
    { as: "account_manager", path: "/brands/demo-foods?tab=ads" },
    { as: "account_manager", path: "/brands/demo-foods?tab=competitors" },
    { as: "account_manager", path: "/brands/demo-foods?tab=budget" },
    { as: "account_manager", path: "/brands/demo-foods?tab=billing" },
    { as: "account_manager", path: "/brands/demo-foods?tab=history" },
  ],

  "/calendar": [{ as: "team_lead" }],
  "/calendar/new": [{ as: "team_lead" }],
  "/calendar/[id]": [{ as: "team_lead", path: `/calendar/${ID.meeting}` }],

  "/handover": [{ as: "business_head" }],
  "/hiring": [
    { as: "business_head" },
    { as: "business_head", path: "/hiring?tab=candidates" },
    { as: "business_head", path: "/hiring?tab=candidates&view=list" },
  ],
  "/hiring/new": [{ as: "business_head" }],
  "/hiring/[id]": [{ as: "business_head", path: `/hiring/${ID.requisition}` }],
  "/hiring/candidates/[id]": [
    { as: "business_head", path: `/hiring/candidates/${ID.candidate}` },
  ],

  "/kpis": [
    { as: "team_lead" },
    { as: "business_head" },
    { as: "employee" },
    { as: "portal_admin" },
    { as: "business_head", path: "/kpis?tab=targets" },
  ],
  "/kpis/[code]/[[...scorecard]]": [{ as: "team_lead", path: "/kpis/TL-01" }],

  "/people": [
    { as: "hr" },
    { as: "employee" },
    { as: "hr", path: "/people?tab=joiners" },
    { as: "hr", path: "/people?joiner=new" },
    { as: "hr", path: "/people?tab=leave" },
    { as: "hr", path: "/people?tab=reviews" },
  ],
  "/people/holidays": [{ as: "hr" }, { as: "employee" }],
  "/people/me": [{ as: "employee", sendsOn: true }],
  "/people/[id]": [{ as: "hr", path: `/people/${personOf("employee").id}` }],

  "/projects": [{ as: "business_head" }],
  "/projects/new": [{ as: "business_head" }],
  "/projects/[code]": [
    { as: "business_head", path: `/projects/${ID.projectCode}` },
  ],

  "/reports": [{ as: "account_manager" }],
  "/reports/[id]": [{ as: "account_manager", path: `/reports/${ID.report}` }],

  "/sales": [
    { as: "sales_head" },
    { as: "sales_head", path: "/sales?layout=board" },
    { as: "sales_head", path: "/sales?open=OPP-0005" },
  ],
  "/sales/new": [{ as: "sales_head" }],
  "/sales/[code]": [{ as: "sales_head", path: "/sales/OPP-0005" }],

  "/settings": [
    { as: "employee", shows: "How each kind of notification reaches you" },
  ],
  "/settings/access": [{ as: "employee" }],
  "/settings/calendar": [{ as: "employee" }],
  "/settings/delegation": [{ as: "team_lead" }],
  "/settings/profile": [{ as: "employee" }],

  "/studio": [
    { as: "team_lead" },
    { as: "team_lead", path: "/studio?tab=board" },
  ],
  "/studio/categories": [{ as: "team_lead" }],
  "/studio/new": [{ as: "team_lead" }],
  "/studio/[id]": [{ as: "team_lead", path: `/studio/${ID.studioItem}` }],

  "/tasks": [
    { as: "team_lead", path: "/tasks?view=team" },
    { as: "team_lead", path: "/tasks?view=team&show=all&open=KG-1001" },
    { as: "team_lead", path: "/tasks?new=1" },
    { as: "team_lead", path: "/tasks?view=team&layout=board" },
    { as: "team_lead", path: "/tasks?tab=templates" },
    { as: "team_lead", path: "/tasks?tab=templates&open=new" },
    { as: "team_lead", path: `/tasks?tab=templates&open=${ID.template}` },
  ],
  "/tasks/new": [{ as: "team_lead" }],
  "/tasks/[key]": [{ as: "team_lead", path: "/tasks/KG-1001" }],

  "/ai": [
    { as: "business_head" },
    { as: "business_head", path: "/ai?tab=defects" },
  ],
  "/tech": [
    { as: "business_head" },
    { as: "business_head", path: "/tech?tab=defects" },
  ],
  "/tech/projects/new": [{ as: "business_head" }],
  "/tech/projects/[code]": [
    { as: "business_head", path: `/tech/projects/${ID.projectCode}` },
  ],
  "/tech/[kind]/new": TECH.map((kind) => ({
    as: "business_head" as const,
    path: `/tech/${kind}/new?project=${ID.projectCode}`,
  })),
  "/tech/[kind]/[id]": TECH.map((kind) => ({
    as: "business_head" as const,
    path: `/tech/${kind}/${ID[kind]}`,
  })),

  "/updates": [
    { as: "employee" },
    { as: "team_lead", path: "/updates?view=team" },
  ],
  "/updates/weekly": [{ as: "team_lead" }],
};

/** "/brands/[slug]" for app/(app)/brands/[slug]/page.tsx, sorted. */
export function appRoutes(appDir: string): string[] {
  const found: string[] = [];
  const walk = (dir: string, route: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const group = entry.name.startsWith("(") && entry.name.endsWith(")");
        // _components and the like are private folders, never a route.
        if (!entry.name.startsWith("_"))
          walk(join(dir, entry.name), group ? route : `${route}/${entry.name}`);
      } else if (entry.name === "page.tsx") {
        found.push(route === "" ? "/" : route);
      }
    }
  };
  walk(appDir, "");
  return found.sort();
}

/** What a visit opens. */
export const pathOf = (route: string, visit: Visit) => visit.path ?? route;

/** True when the address is one of this route, with a value for every parameter. */
export function fills(route: string, path: string): boolean {
  const want = route.split("/").filter(Boolean);
  const have = path.split(/[?#]/)[0].split("/").filter(Boolean);
  const optional = want.at(-1)?.startsWith("[[...") ?? false;
  if (optional) want.pop();
  if (optional ? have.length < want.length : have.length !== want.length)
    return false;
  return want.every((part, i) =>
    part.startsWith("[")
      ? !/[[\]]|^undefined$|^null$/.test(have[i])
      : part === have[i],
  );
}

/**
 * What is wrong with the list, in words: a page nobody looks at, a line for a
 * page that is gone, a parameter without a record. Empty when all is well.
 */
export function gaps(
  routes: readonly string[],
  visits: Readonly<Record<string, readonly Visit[]>> = VISITS,
): string[] {
  return [
    ...routes
      .filter((route) => !(visits[route]?.length > 0))
      .map((route) => `${route}: no visit. Add one to e2e/helpers/routes.ts`),
    ...Object.keys(visits)
      .filter((route) => !routes.includes(route))
      .map((route) => `${route}: there is no such page any more`),
    ...Object.entries(visits).flatMap(([route, list]) =>
      list
        .map((visit) => pathOf(route, visit))
        .filter((path) => !fills(route, path))
        .map((path) => `${route}: ${path} does not name a record of it`),
    ),
  ];
}

/** Every visit of one role, in the order of the list. */
export function visitsOf(role: Role | "nobody"): (Visit & { path: string })[] {
  return Object.entries(VISITS).flatMap(([route, list]) =>
    list
      .filter((visit) => visit.as === role)
      .map((visit) => ({ ...visit, path: pathOf(route, visit) })),
  );
}
