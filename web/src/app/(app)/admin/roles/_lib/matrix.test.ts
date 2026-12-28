// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  weeklyAccess,
  writesDailyUpdates,
} from "@/app/(app)/updates/_lib/access";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import { flattenNav, navForRole } from "@/lib/nav";
import { readsAudit } from "../../audit/_lib/access";
import { cellOf, COLUMNS, MATRIX, NONE, WORDS } from "./matrix";
import { ROLE_WORDS } from "./roles";

const doc = readFileSync(
  resolve(__dirname, "../../../../../../../docs/04-roles-permissions.md"),
  "utf8",
);
/** The table of docs/04 §3, without the numbers of its notes. */
const table = doc
  .slice(doc.indexOf("| Module |"))
  .split(/\r?\n\r?\n/)[0]
  .split(/\r?\n/)
  .map((line) =>
    line
      .trim()
      .replace(/^[|]|[|]$/g, "")
      .split("|")
      .map((cell) => cell.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹`]/g, "").trim()),
  );

describe("the page tells what docs/04 says", () => {
  it("the same columns", () => {
    expect(table[0].slice(1)).toEqual([
      "Founder",
      "BH",
      "DMH",
      "Ops",
      "Sales head",
      "Sales",
      "Sales ops",
      "AM",
      "TL",
      "Emp",
      "HR",
      "Talent",
      "Finance",
      "Admin",
    ]);
    expect([...COLUMNS].sort()).toEqual([...APP_ROLES].sort());
  });

  it("the same rows in the same order, cell for cell", () => {
    const rows = table.slice(2);
    expect(MATRIX.map((row) => row.module)).toEqual(rows.map(([name]) => name));
    for (const [i, row] of MATRIX.entries()) {
      const [, ...cells] = rows[i];
      // One text over the whole row: the other cells are empty.
      const one = cells.slice(1).every((cell) => cell === "");
      expect(
        COLUMNS.map((role) => cellOf(row, role)),
        row.module,
      ).toEqual(one ? cells.map(() => cells[0]) : cells);
    }
  });

  it("every cell has words, and no words are left over", () => {
    const used = new Set(
      MATRIX.flatMap((row) => COLUMNS.map((role) => cellOf(row, role))),
    );
    expect(Object.keys(WORDS).sort()).toEqual([...used].sort());
  });

  it("every role has its words", () => {
    expect(Object.keys(ROLE_WORDS).sort()).toEqual([...APP_ROLES].sort());
  });
});

describe("and what the panel does", () => {
  const cell = (module: string, role: AppRole) =>
    cellOf(
      MATRIX.find((row) => row.module === module)!,
      role,
    );
  const inMenu = (role: AppRole, href: string) =>
    flattenNav(navForRole(role)).some((link) => link.href === href);

  it.each([
    ["Brands", "/brands"],
    ["Invoices and payments", "/billing"],
    ["Tasks and projects", "/projects"],
    ["Daily updates", "/updates"],
    ["Weekly summaries", "/updates/weekly"],
    ["People directory", "/people"],
    ["Hiring", "/hiring"],
    ["Decisions", "/decisions"],
    ["Settings, alert thresholds", "/admin/settings"],
    ["Audit log", "/admin/audit"],
  ])("%s: who has something there has the page", (module, href) => {
    for (const role of APP_ROLES)
      expect(inMenu(role, href), role).toBe(cell(module, role) !== NONE);
  });

  it("the rules of the pages agree", () => {
    for (const role of APP_ROLES) {
      expect(readsAudit(role), role).toBe(cell("Audit log", role) !== NONE);
      expect(weeklyAccess(role), role).toBe(
        cell("Weekly summaries", role) !== NONE,
      );
      expect(writesDailyUpdates(role), role).toBe(
        cell("Daily updates", role) !== NONE,
      );
    }
  });
});
