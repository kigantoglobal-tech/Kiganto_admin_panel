import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import {
  bringsBack,
  peopleRolesAccess,
  placeSchema,
  placeValue,
  rolesToGive,
  setsManager,
  setsPlace,
  whyNot,
} from "./model";

const U = "b0000000-0000-4000-8000-000000000001";
const D = "c0000000-0000-4000-8000-000000000001";
const me = (role: (typeof APP_ROLES)[number]) => ({ id: "me", role });

describe("who does what on People and roles (docs/04 §7)", () => {
  it("opens for the Founder, the Business Head and HR, and the Portal Admin reads", () => {
    const access = Object.fromEntries(
      APP_ROLES.map((role) => [role, peopleRolesAccess(role)]),
    );
    expect(access).toMatchObject({
      founder: "change",
      business_head: "change",
      hr: "change",
      portal_admin: "read",
    });
    expect(
      Object.values(access).filter((value) => value === "none"),
    ).toHaveLength(10);
  });

  it("nobody changes themselves, and only the Founder changes the top", () => {
    for (const role of ["founder", "business_head", "hr"] as const)
      expect(whyNot(me(role), me(role))).toMatch(/Nobody changes their own/);
    const head = { id: "x", role: "business_head" as const };
    expect(whyNot(me("founder"), head)).toBeNull();
    expect(whyNot(me("business_head"), head)).toMatch(/Only the Founder/);
    expect(whyNot(me("hr"), head)).toMatch(/Only the Founder/);
    expect(whyNot(me("hr"), { id: "x", role: "team_lead" })).toBeNull();
    expect(whyNot(me("portal_admin"), { id: "x", role: "employee" })).toMatch(
      /not change anyone/,
    );
  });

  it("offers only the roles, places and managers the reader may set", () => {
    expect(rolesToGive("founder", "employee")).toEqual([...APP_ROLES]);
    expect(rolesToGive("business_head", "employee")).not.toContain("founder");
    expect(rolesToGive("hr", "employee").sort()).toEqual([
      "employee",
      "sales_exec",
      "talent",
    ]);
    expect(rolesToGive("hr", "team_lead")).toEqual(["team_lead"]);
    expect([
      setsManager("hr", "finance"),
      setsManager("founder", "finance"),
    ]).toEqual([false, true]);
    expect([setsPlace("hr", "team_lead"), setsPlace("hr", "employee")]).toEqual(
      [false, true],
    );
  });

  it("HR brings back only the roles HR may give", () => {
    expect(APP_ROLES.filter((role) => bringsBack("hr", role)).sort()).toEqual([
      "employee",
      "sales_exec",
      "talent",
    ]);
    expect(bringsBack("business_head", "team_lead")).toBe(true);
  });

  it("reads unit and department from one field", () => {
    const form = { id: U, role: "employee", manager_id: "" };
    expect(
      placeSchema.parse({ ...form, place: placeValue(U, D) }),
    ).toMatchObject({
      place: { unit: U, department: D },
      manager_id: null,
    });
    expect(
      placeSchema.parse({ ...form, place: placeValue(U, null) }).place,
    ).toEqual({ unit: U, department: null });
    expect(placeSchema.safeParse({ ...form, place: "x" }).success).toBe(false);
  });
});
