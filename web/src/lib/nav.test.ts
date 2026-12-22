import { readFileSync } from "node:fs";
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
  flattenNav,
  isNavGroup,
  navForRole,
} from "./nav";

/** Routes under web/src/app/(app)/ in FILE_STRUCTURE.md and docs/09 §4. */
const ROUTES = new Set([
  "/",
  "/inbox",
  "/brands",
  "/sales",
  "/tasks",
  "/projects",
  "/updates",
  "/updates/weekly",
  "/calendar",
  "/agency/content",
  "/agency/ads",
  "/agency/seo",
  "/agency/influencers",
  "/studio",
  "/tech",
  "/billing",
  "/reports",
  "/kpis",
  "/people",
  "/hiring",
  "/decisions",
  "/handover",
  "/settings",
  "/admin/settings",
  "/admin/alert-rules",
  "/admin/role-profiles",
  "/admin/integrations",
  "/admin/imports",
  "/admin/sync-runs",
  "/admin/audit",
  "/admin/people-roles",
]);

/** Words allowed to keep capitals inside a sentence-case label. */
const PROPER_WORDS = new Set(["KPIs", "SEO", "AI", "Tech"]);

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
    "gives %s a nav list that starts with Home and Inbox",
    (role) => {
      const entries = navForRole(role);
      expect(entries.length).toBeGreaterThan(2);
      expect(entries.slice(0, 2).map((entry) => entry.id)).toEqual([
        "home",
        "inbox",
      ]);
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

  it("uses sentence-case labels without emoji and real lucide icons", () => {
    const all: NavEntry[] = APP_ROLES.flatMap((role) => {
      const entries = navForRole(role, { department: "studio" });
      return [...entries, ...flattenNav(entries)];
    });
    for (const { label, icon } of all) {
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
    expect(whoSees("/admin/audit")).toEqual(["founder", "portal_admin"]);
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
    expect(whoSees("/admin/imports")).toEqual([
      "founder",
      "business_head",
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

  it("shows Portal Admin no business records (docs/04 §1)", () => {
    expect(hrefs("portal_admin")).toEqual([
      "/",
      "/inbox",
      "/calendar",
      "/people",
      "/admin/settings",
      "/admin/alert-rules",
      "/admin/role-profiles",
      "/admin/people-roles",
      "/admin/integrations",
      "/admin/sync-runs",
      "/admin/imports",
      "/admin/audit",
    ]);
  });

  it("shows the Founder every module", () => {
    const founder = new Set(hrefs("founder"));
    const others = APP_ROLES.flatMap((role) => hrefs(role, "studio"));
    for (const href of others) {
      if (href !== "/handover") expect(founder.has(href), href).toBe(true);
    }
  });

  it("gives the Agency pages to the Digital Marketing Head but not Studio or AI and Tech", () => {
    const dmh = hrefs("digital_marketing_head");
    expect(dmh).toEqual(
      expect.arrayContaining([
        "/agency/content",
        "/agency/ads",
        "/agency/seo",
        "/agency/influencers",
      ]),
    );
    expect(dmh).not.toContain("/studio");
    expect(dmh).not.toContain("/tech");
  });

  it("gives team leads and employees their own department's page only", () => {
    const delivery = [
      "/agency/content",
      "/agency/ads",
      "/agency/seo",
      "/agency/influencers",
      "/studio",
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
    expect(pages("employee", "ai")).toEqual(["/tech"]);
    expect(pages("employee", "tech")).toEqual(["/tech"]);
    // The department only widens team leads and employees.
    expect(pages("hr", "studio")).toEqual([]);
    expect(pages("account_manager", "seo")).toEqual([
      "/agency/content",
      "/agency/ads",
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
