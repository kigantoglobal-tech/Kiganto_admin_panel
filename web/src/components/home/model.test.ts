import { describe, expect, it } from "vitest";
import { meFor } from "@/components/layout/testing";
import { APP_ROLES, type AppRole } from "@/lib/enums";
import {
  alertHref,
  dayWords,
  HOME_PAGE_PATTERN,
  homeLayoutFor,
  homeLede,
  homeTitle,
  updateWords,
} from "./model";

describe("homeLayoutFor (role_profiles.home_page)", () => {
  it("gives every seeded home/<role> a layout, never the fallback", () => {
    for (const role of APP_ROLES) {
      const choice = homeLayoutFor(`home/${role}`);
      expect(choice.fallback, role).toBe(false);
    }
    expect(homeLayoutFor("home/founder").layout).toBe("leadership");
    expect(homeLayoutFor("home/business_head").layout).toBe("leadership");
    expect(homeLayoutFor("home/team_lead").layout).toBe("manager");
    expect(homeLayoutFor("home/digital_marketing_head").layout).toBe("manager");
    expect(homeLayoutFor("home/operations_head").layout).toBe("manager");
    expect(homeLayoutFor("home/sales_head").layout).toBe("manager");
    expect(homeLayoutFor("home/employee").layout).toBe("personal");
    expect(homeLayoutFor("home/finance").layout).toBe("personal");
    expect(homeLayoutFor("home/portal_admin").layout).toBe("admin");
  });

  it.each([
    undefined,
    null,
    "",
    "home/unknown_layout",
    "/home/founder",
    "home/Founder",
    "home/founder?x=1",
    "javascript:alert(1)",
    "https://evil.example",
  ])("opens the own-work home for %s", (value) => {
    expect(homeLayoutFor(value)).toEqual({
      layout: "personal",
      fallback: true,
    });
  });

  it("uses the same pattern as the database check (^home/[a-z_]+$)", () => {
    expect(HOME_PAGE_PATTERN.source).toBe("^home\\/[a-z_]+$");
  });
});

describe("the top of the page", () => {
  const me = (role: AppRole, department: string | null = null) =>
    meFor(role, department);

  it("names the company, the role, or the role and its department", () => {
    expect(homeTitle(me("founder"))).toBe("Company today");
    expect(homeTitle(me("business_head"))).toBe("Company today");
    expect(homeTitle(me("hr", "HR"))).toBe("HR");
    expect(homeTitle(me("employee", "Studio"))).toBe("Employee · Studio");
    expect(homeTitle(me("team_lead"))).toBe("Team Lead");
    expect(homeTitle(me("portal_admin"))).toBe("Access administration");
  });

  it("says what each role sees, and never a number it does not know", () => {
    for (const role of APP_ROLES) {
      expect(homeLede(me(role, "SEO"))).toMatch(/^[A-Z].*\.$/);
      expect(homeLede(me(role, "SEO"))).not.toMatch(/\d/);
    }
    expect(homeLede(me("employee", "SEO"), 1)).toBe(
      "Your own tasks and the 1 brand you are assigned to in SEO.",
    );
    expect(homeLede(me("employee", "SEO"), 0)).toBe(
      homeLede(me("employee", "SEO")),
    );
  });
});

describe("days in words, in India", () => {
  const now = new Date("2026-12-28T19:00:00Z"); // 29 Dec, 00:30 in India
  it.each([
    ["2026-12-28T18:29:00Z", "Yesterday"],
    ["2026-12-28T18:31:00Z", "Today"],
    ["2026-12-30", "Tomorrow"],
    ["2026-12-31", "Thu 31 Dec"],
    ["2026-12-16", "13 days ago"],
    ["2026-12-15", "Tue 15 Dec"],
  ])("%s is %s", (at, words) => {
    expect(dayWords(at, now)).toBe(words);
  });
});

describe("the daily update of somebody", () => {
  it("is red only when it is missing, and says when it is not shown", () => {
    expect(updateWords("missing")).toEqual({
      text: "Update not submitted",
      late: true,
    });
    expect(updateWords("not_shown")).toEqual({
      text: "Not shown to you",
      late: false,
    });
    expect(updateWords(null).text).toBe("No lead yet");
  });
});

describe("the address of an alert", () => {
  it.each([
    ["/tasks/KG-1001", null, "/tasks/KG-1001"],
    ["/updates", "view=team", "/updates?view=team"],
    ["/updates", "?view=team", "/updates?view=team"],
    ["/x?a=1", "b=2", "/x?a=1&b=2"],
    ["//evil.example", null, "/"],
    ["/\\evil.example", null, "/"],
    ["https://evil.example", null, "/"],
    ["javascript:alert(1)", null, "/"],
    ["/a//b", null, "/"],
    ["/tasks", "a=<script>", "/tasks"],
  ])("follows only app paths: %s + %s", (path, query, want) => {
    expect(alertHref(path, query)).toBe(want);
  });
});
