import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  BRANCHES,
  DELIVERY_DEPARTMENTS,
  inMenuOrder,
  isBranch,
  worksForClients,
} from "./units";

const root = resolve(__dirname, "../../..");
const seed = readFileSync(join(root, "supabase/seed/reference.sql"), "utf8");

describe("the branches", () => {
  it("have the names and the order of the reference data", () => {
    const units = [
      ...seed.matchAll(
        /insert into public[.]business_units .*? values [(]'(\w+)', '([^']+)'/g,
      ),
    ].map(([, code, name]) => ({ code, name }));
    expect(units.filter(({ code }) => worksForClients(code))).toEqual(
      BRANCHES.map(({ code, name }) => ({ code, name })),
    );
    expect(isBranch("tech")).toBe(true);
    expect(isBranch("shared")).toBe(false);
  });

  it("have their departments in the order of the menu, the same list as in the database", () => {
    const seeded = [
      ...seed.matchAll(
        /insert into public[.]departments .*? select id, '(\w+)', .*? where code = '(\w+)'/g,
      ),
    ].filter(([, , unit]) => isBranch(unit));
    expect(seeded.map(([, code]) => code)).toEqual([...DELIVERY_DEPARTMENTS]);
    const sql = readFileSync(
      join(root, "supabase/migrations/20261228010000_49_branches.sql"),
      "utf8",
    );
    const list = /array_position[(]array[[]([^\]]+)[\]]/.exec(sql)?.[1] ?? "";
    expect([...list.matchAll(/'(\w+)'/g)].map(([, code]) => code)).toEqual([
      ...DELIVERY_DEPARTMENTS,
    ]);
  });
});

it("lists departments in that order, then the others by name", () => {
  const rows = [
    { code: "finance", name: "Finance" },
    { code: "ai", name: "Kiganto AI" },
    { code: "account_management", name: "Account management" },
    { code: "influencer", name: "Influencers" },
    { code: "social_media", name: "Social media" },
  ];
  expect(inMenuOrder(rows).map(({ code }) => code)).toEqual([
    "social_media",
    "influencer",
    "ai",
    "account_management",
    "finance",
  ]);
  expect(rows[0].code).toBe("finance");
});
