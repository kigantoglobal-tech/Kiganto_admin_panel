import { describe, expect, it } from "vitest";
import {
  isAppPath,
  type ProfileEdit,
  profileFromRow,
  profileProblem,
  roleProfilesAccess,
  updateFor,
} from "./profile";

const KPIS = ["EMP-01", "EMP-02"];

function edit(over: Partial<ProfileEdit> = {}): ProfileEdit {
  return {
    role: "employee",
    home_page: "home/personal",
    daily_update_required: true,
    capacity_points_per_week: 20,
    default_kpi_codes: ["EMP-01"],
    get_started_steps: [
      {
        code: "profile",
        label: "Complete your profile",
        link_path: "/settings",
        required: true,
        due_working_days: 1,
      },
    ],
    joiner_items: [
      {
        item: "Laptop ready",
        category: "it",
        owner: "portal_admin",
        due_working_days: 0,
      },
    ],
    ...over,
  };
}

describe("who edits what (role_profiles policy and guard_columns)", () => {
  it("Founder and Business Head edit the setup, HR all of it but the KPIs; the Portal Admin the home layout; nobody else", () => {
    expect(roleProfilesAccess("founder")).toBe("setup");
    expect(roleProfilesAccess("business_head")).toBe("setup");
    expect(roleProfilesAccess("hr")).toBe("steps");
    expect(roleProfilesAccess("portal_admin")).toBe("home_page");
    for (const role of [
      "employee",
      "team_lead",
      "finance",
      "talent",
      "sales_head",
    ] as const)
      expect(roleProfilesAccess(role)).toBe("none");
  });

  it("sends only the columns the person may change", () => {
    expect(updateFor("home_page", edit())).toEqual({
      home_page: "home/personal",
    });
    const setup = updateFor("setup", edit({ home_page: "home/admin" }));
    expect(setup).not.toHaveProperty("home_page");
    expect(setup).toMatchObject({
      capacity_points_per_week: 20,
      default_kpi_codes: ["EMP-01"],
    });
    const steps = updateFor("steps", edit({ home_page: "home/admin" }));
    expect(steps).not.toHaveProperty("home_page");
    expect(steps).not.toHaveProperty("default_kpi_codes");
    expect(steps).toMatchObject({ capacity_points_per_week: 20 });
    expect(updateFor("none", edit())).toBeNull();
  });
});

describe("profileProblem (the database's checks, before saving)", () => {
  it("accepts a good profile, with a layout or the seeded home/<role> value", () => {
    expect(profileProblem(edit(), KPIS)).toBeNull();
    expect(
      profileProblem(edit({ home_page: "home/employee" }), KPIS),
    ).toBeNull();
  });

  it.each([
    ["a bad code", { code: "Bad code" }, "Step 1: the code"],
    ["an empty label", { label: "  " }, "Step 1: the label"],
    [
      "a link outside the app",
      { link_path: "https://evil.example" },
      "Step 1: the page",
    ],
    ["javascript:", { link_path: "/javascript:alert(1)" }, "Step 1: the page"],
    ["too many due days", { due_working_days: 61 }, "Step 1: due days"],
  ])("refuses a step with %s", (_, patch, words) => {
    const step = { ...edit().get_started_steps[0], ...patch };
    expect(profileProblem(edit({ get_started_steps: [step] }), KPIS)).toContain(
      words,
    );
  });

  it("refuses a step code used twice", () => {
    const step = edit().get_started_steps[0];
    expect(
      profileProblem(edit({ get_started_steps: [step, step] }), KPIS),
    ).toBe("Step 2: the code profile is used twice.");
  });

  it("refuses an unknown owner, a missing KPI and a duplicate KPI", () => {
    expect(
      profileProblem(
        edit({
          joiner_items: [
            {
              item: "Desk",
              category: "hr",
              owner: "nobody",
              due_working_days: 1,
            },
          ],
        }),
        KPIS,
      ),
    ).toBe("Checklist item 1: pick who owns it.");
    expect(profileProblem(edit({ default_kpi_codes: ["NOPE-1"] }), KPIS)).toBe(
      "KPI NOPE-1 does not exist.",
    );
    expect(
      profileProblem(edit({ default_kpi_codes: ["EMP-01", "EMP-01"] }), KPIS),
    ).toBe("KPI EMP-01 is listed twice.");
  });

  it("refuses a capacity outside 0 to 200 and an unknown home layout", () => {
    expect(
      profileProblem(edit({ capacity_points_per_week: 201 }), KPIS),
    ).toContain("Capacity");
    expect(
      profileProblem(edit({ capacity_points_per_week: Number.NaN }), KPIS),
    ).toContain("Capacity");
    expect(profileProblem(edit({ home_page: "home/somewhere" }), KPIS)).toBe(
      "Pick a home layout.",
    );
  });
});

describe("isAppPath (19_home_page_check)", () => {
  it("allows app paths and refuses everything else", () => {
    expect(isAppPath("/settings?tab=profile#top")).toBe(true);
    expect(isAppPath("/")).toBe(true);
    for (const bad of [
      "",
      "settings",
      "//evil.example",
      "https://x.example",
      "/a b",
      "/JavaScript:x",
      "/a\\b",
    ])
      expect(isAppPath(bad)).toBe(false);
  });
});

describe("profileFromRow", () => {
  it("drops parts that do not parse and never invents values", () => {
    const profile = profileFromRow({
      role: "employee",
      home_page: "home/employee",
      daily_update_required: null,
      capacity_points_per_week: null,
      default_kpi_codes: null,
      get_started_steps: [
        {
          code: "ok",
          label: "Ok",
          link_path: "/",
          required: true,
          due_working_days: 1,
        },
        { code: 5 },
      ],
      joiner_items: "not a list",
    });
    expect(profile.get_started_steps).toHaveLength(1);
    expect(profile.joiner_items).toEqual([]);
    expect(profile.default_kpi_codes).toEqual([]);
  });
});
