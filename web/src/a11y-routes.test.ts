// @vitest-environment node
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { importsAccess } from "@/app/(app)/admin/imports/_lib/access";
import { readsAudit } from "@/app/(app)/admin/audit/_lib/access";
import { connectsSheets } from "@/app/(app)/admin/google-sheets/_lib/sheets";
import { integrationsAccess } from "@/app/(app)/admin/integrations/_lib/integrations";
import { peopleRolesAccess } from "@/app/(app)/admin/people-roles/_lib/model";
import { rolesAccess } from "@/app/(app)/admin/roles/_lib/roles";
import { roleProfilesAccess } from "@/app/(app)/admin/role-profiles/_lib/profile";
import { readsAdminConfig } from "@/app/(app)/admin/settings/_lib/settings";
import { readsSyncRuns } from "@/app/(app)/admin/sync-runs/_lib/runs";
import { adsAccess, entersAccounts } from "@/app/(app)/agency/ads/_lib/model";
import {
  contentAccess,
  writesContent,
} from "@/app/(app)/agency/content/_lib/model";
import {
  filesCampaigns,
  influencerAccess,
} from "@/app/(app)/agency/influencers/_lib/model";
import { seoAccess } from "@/app/(app)/agency/seo/_lib/model";
import { billingAccess } from "@/app/(app)/billing/_lib/access";
import { raisesRequisitions } from "@/app/(app)/hiring/_lib/model";
import { opensReports } from "@/app/(app)/reports/_lib/model";
import { salesAccess } from "@/app/(app)/sales/_lib/access";
import { filesStudioItems, studioAccess } from "@/app/(app)/studio/_lib/model";
import {
  handoffsAccess,
  projectsAccess,
  tasksAccess,
} from "@/app/(app)/tasks/_lib/access";
import { weeklyAccess } from "@/app/(app)/updates/_lib/access";
import {
  ADD,
  BESIDE_TABLES,
  ID,
  RECORDS,
  REMOVE_SQL,
  Sql,
} from "../e2e/helpers/a11y-records";
import {
  appRoutes,
  fills,
  gaps,
  PEOPLE,
  personOf,
  type Role,
  VISITS,
  visitsOf,
} from "../e2e/helpers/routes";

// e2e/a11y.spec.ts runs only on GitHub. Its list of pages, who opens them and
// the records it makes are checked here, on every run of the web tests.
const ROOT = resolve(__dirname, "../..");
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const routes = appRoutes(join(__dirname, "app"));

describe("the pages a11y.spec.ts looks at", () => {
  it("are all pages of the app, each parameter with a record", () => {
    // Red: a new page. Add who opens it to e2e/helpers/routes.ts, and a record
    // to e2e/helpers/a11y-records.ts when the seed has none.
    expect(gaps(routes)).toEqual([]);
    expect(routes.length).toBeGreaterThan(70);
    expect(routes).toEqual(
      expect.arrayContaining(["/", "/login", "/tech/[kind]/[id]"]),
    );
  });

  it("finds a page that was forgotten, one that is gone, and a missing record", () => {
    const one = [{ as: "founder" as const }];
    expect(gaps(["/", "/new"], { "/": one })).toEqual([
      expect.stringMatching(/^[/]new: no visit/),
    ]);
    expect(gaps(["/"], { "/": one, "/old": one })).toEqual([
      expect.stringContaining("/old: there is no such page"),
    ]);
    expect(gaps(["/x/[id]"], { "/x/[id]": one })).toEqual([
      expect.stringContaining("does not name a record"),
    ]);
    expect(gaps(["/x/[id]"], { "/x/[id]": [] })).toHaveLength(1);
  });

  it.each([
    ["/x/[id]", "/x/7?tab=a", true],
    ["/x/[id]", "/x", false],
    ["/x/[id]", "/x/7/more", false],
    ["/x/[id]", "/x/undefined", false],
    ["/x/[id]", "/x/[id]", false],
    ["/x/[id]", "/y/7", false],
    ["/k/[code]/[[...rest]]", "/k/TL-01", true],
    ["/k/[code]/[[...rest]]", "/k/TL-01/person/7", true],
    ["/k/[code]/[[...rest]]", "/k", false],
    ["/", "/", true],
  ])("%s takes %s: %s", (route, path, taken) => {
    expect(fills(route, path)).toBe(taken);
  });

  it("every role has pages, and no page twice", () => {
    for (const role of [
      ...(Object.keys(PEOPLE) as Role[]),
      "nobody" as const,
    ]) {
      const paths = visitsOf(role).map((visit) => visit.path);
      expect(paths.length, role).toBeGreaterThan(0);
      expect(new Set(paths).size, role).toBe(paths.length);
    }
  });
});

describe("who opens them", () => {
  // The rules of the pages themselves: a role without access would only ever
  // look at the no-access panel.
  const opens: Readonly<Record<string, (role: Role) => boolean>> = {
    "/admin/alert-rules": readsAdminConfig,
    "/admin/audit": readsAudit,
    "/admin/google-sheets": connectsSheets,
    "/admin/imports": (role) => importsAccess(role) === "upload",
    "/admin/integrations": (role) => integrationsAccess(role) !== "none",
    "/admin/people-roles": (role) => peopleRolesAccess(role) !== "none",
    "/admin/roles": rolesAccess,
    "/admin/role-profiles": (role) => roleProfilesAccess(role) !== "none",
    "/admin/settings": readsAdminConfig,
    "/admin/sync-runs": readsSyncRuns,
    "/agency/ads": adsAccess,
    "/agency/ads/new": entersAccounts,
    "/agency/content": contentAccess,
    "/agency/content/new": writesContent,
    "/agency/influencers": influencerAccess,
    "/agency/influencers/campaigns/new": filesCampaigns,
    "/agency/seo": seoAccess,
    "/ai": projectsAccess,
    "/billing": (role) => billingAccess(role) !== "none",
    "/billing/new": (role) => billingAccess(role) === "write",
    "/blockers": handoffsAccess,
    "/handoffs": handoffsAccess,
    "/hiring/new": raisesRequisitions,
    "/projects": projectsAccess,
    "/reports": opensReports,
    "/sales": (role) => salesAccess(role).see,
    "/sales/new": (role) => salesAccess(role).edit,
    "/studio": studioAccess,
    "/studio/new": filesStudioItems,
    "/tasks/new": (role) => tasksAccess(role) === "work",
    "/tasks": (role) => tasksAccess(role) !== "own",
    "/tech": projectsAccess,
    "/updates/weekly": weeklyAccess,
  };

  it.each(Object.entries(VISITS))("%s", (route, visits) => {
    // The longest rule that covers the route.
    const rule = Object.keys(opens)
      .filter((path) => route === path || route.startsWith(`${path}/`))
      .sort((a, b) => b.length - a.length)[0];
    for (const visit of visits)
      if (rule && visit.as !== "nobody")
        expect(opens[rule](visit.as), `${visit.as} on ${route}`).toBe(true);
  });

  it("are seeded people of that role", () => {
    const seed = read("supabase/seed.sql");
    for (const role of Object.keys(PEOPLE) as Role[]) {
      const { id, email } = personOf(role);
      const line = seed.split("\n").find((l) => l.includes(`('${id}', '`));
      expect(line, role).toContain(email);
      expect(line, role).toContain(`'${role}'`);
    }
  });
});

const SEEDED_TASK = "d0000000-0000-4000-8000-000000000001";

describe("the records it makes", () => {
  const spec = JSON.parse(read("spec/schema.json")) as {
    enums: Record<string, unknown>;
    tables: {
      name: string;
      columns: {
        name: string;
        type: string;
        flags: string[];
        default: unknown;
      }[];
    }[];
  };
  const table = (name: string) => spec.tables.find((t) => t.name === name);
  const seed = read("supabase/seed.sql");

  it.each(RECORDS.map(([name, row]) => [name, row] as const))(
    "%s: columns of the spec, every required one, and values it takes",
    (name, row) => {
      const found = table(name);
      expect(found).toBeDefined();
      const columns = new Map(found?.columns.map((c) => [c.name, c]));
      expect(row.id).toMatch(/^e2e86000-/);
      for (const [column, value] of Object.entries(row)) {
        if (column === "id") continue;
        expect([...columns.keys()], name).toContain(column);
        const type = columns.get(column)?.type ?? "";
        // An enum takes only its own words.
        if (type.startsWith("enum:") && !(value instanceof Sql))
          expect(
            JSON.stringify(spec.enums[type.slice(5)]),
            `${name}.${column}`,
          ).toContain(`"${String(value)}"`);
      }
      for (const column of columns.values())
        if (column.flags.includes("req") && column.default === null)
          expect(Object.keys(row), name).toContain(column.name);
    },
  );

  it("point at records that are there: earlier ones, or the seed's", () => {
    const made = new Set<string>();
    for (const [name, row] of RECORDS) {
      for (const [column, value] of Object.entries(row)) {
        if (typeof value !== "string" || !/^[0-9a-f-]{36}$/.test(value))
          continue;
        if (column === "id") made.add(value);
        else
          expect(
            made.has(value) ||
              seed.includes(`'${value}'`) ||
              // The seed counts its tasks: d0000000-... || lpad(n).
              value === SEEDED_TASK,
            `${name}.${column}`,
          ).toBe(true);
      }
    }
    for (const [name, value] of Object.entries(ID))
      if (name !== "projectCode") expect([...made], name).toContain(value);
    // KG-1001 is the seed's task 1, of Isha's department.
    expect(seed).toMatch(/^  [(]1, +'Draft the January content calendar/m);
    expect(seed).toContain("('d0000000-0000-4000-8000-' || lpad(");
    expect(seed).toContain("'OPP-0005'");
    expect(seed).toContain("'demo-foods'");
  });

  it("are taken away again, in the other order, and nothing else is", () => {
    const deletes = [
      ...REMOVE_SQL.matchAll(/^delete from public[.](\w+)/gm),
    ].map((m) => m[1]);
    for (const [name] of RECORDS) expect(deletes).toContain(name);
    for (const [name, column] of BESIDE_TABLES)
      expect(
        table(name)?.columns.map((c) => c.name),
        name,
      ).toContain(column);
    // Whatever points at another record goes first.
    const at = (name: string) => deletes.lastIndexOf(name);
    expect(at("campaign_creators")).toBeLessThan(at("creators"));
    expect(at("ad_creatives")).toBeLessThan(at("studio_items"));
    expect(at("incidents")).toBeLessThan(at("projects"));
    expect(at("candidate_stages")).toBeLessThan(at("candidates"));
    // Every statement is held to this file's own ids.
    for (const statement of REMOVE_SQL.split(";").filter((s) => s.trim()))
      expect(statement).toContain("e2e86000-");
    expect(ADD.map(({ table }) => table)).toEqual(
      RECORDS.map(([name]) => name),
    );
    for (const { sql } of ADD) expect(sql).not.toMatch(/undefined|\[object/);
  });
});
