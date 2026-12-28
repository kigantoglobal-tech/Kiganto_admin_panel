import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { flattenNav, navForRole } from "@/lib/nav";
import { LIVE_PAGES, type LivePage, livePageOf } from "./pages";

/** What the newest migration says in private.live_pages: page -> roles. */
function inDatabase(): Map<string, string[]> {
  const dir = join(process.cwd(), "../supabase/migrations");
  const last = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => readFileSync(join(dir, f), "utf8"))
    .filter((sql) => /function private\.live_pages\(\)/.test(sql))
    .at(-1)!;
  const body = last
    .split(/function private\.live_pages\(\) returns/)[1]!
    .split("$$;")[0]!;
  return new Map(
    [...body.matchAll(/\('([a-z]+)', \d+, '\{([a-z_,]+)\}'/g)].map((m) => [
      m[1]!,
      m[2]!.split(","),
    ]),
  );
}

/** Every address of the menu of a role; a Team Lead and an employee with each home department. */
function addresses(role: AppRole): string[] {
  const departments =
    role === "team_lead" || role === "employee"
      ? [
          null,
          "social_media",
          "performance_ads",
          "seo",
          "influencer",
          "studio",
          "ai",
          "tech",
        ]
      : [null];
  return departments.flatMap((department) =>
    flattenNav(navForRole(role, { department })).map((link) => link.href),
  );
}

describe("livePageOf", () => {
  it("knows the lists, the records under them, and which Overview a role has", () => {
    const pages: [string, AppRole, LivePage | null][] = [
      ["/", "founder", "overview"],
      ["/", "sales_head", "overview"],
      ["/", "employee", "home"],
      ["/tasks", "employee", "tasks"],
      ["/tasks/KG-1001", "employee", "tasks"],
      ["/brands/demo-foods", "account_manager", "brands"],
      ["/agency/ads/meta", "founder", "ads"],
      ["/updates/weekly", "team_lead", "updates"],
      ["/tech/defects/1", "team_lead", "projects"],
      ["/tasksomething", "founder", null],
      ["/inbox", "founder", null],
      ["/people", "founder", null],
      ["/hiring", "hr", null],
      ["/admin/audit", "founder", null],
    ];
    for (const [path, role, page] of pages)
      expect(livePageOf(path, role), `${path} ${role}`).toBe(page);
  });
});

describe("the list in the database", () => {
  const roles = inDatabase();

  it("has the same pages", () => {
    expect([...roles.keys()].sort()).toEqual([...LIVE_PAGES].sort());
  });

  it("lets each role hear of exactly the pages in its menu", () => {
    for (const role of APP_ROLES) {
      const heard = LIVE_PAGES.filter((page) =>
        roles.get(page)!.includes(role),
      );
      const shown = new Set(
        addresses(role).flatMap((href) => livePageOf(href, role) ?? []),
      );
      expect(heard.sort(), role).toEqual([...shown].sort());
    }
  });
});
