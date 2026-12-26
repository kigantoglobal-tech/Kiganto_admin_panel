import { describe, expect, it } from "vitest";
import { APP_ROLES } from "@/lib/enums";
import {
  alertHref,
  countBoard,
  countBySeverity,
  countTasks,
  HOME_PAGE_PATTERN,
  homeLayoutFor,
  istDayEnd,
  nextTasks,
  sortAlerts,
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

describe("countTasks", () => {
  const now = new Date("2026-12-24T06:30:00Z"); // 12:00 IST
  const today = "2026-12-24";
  const rows = [
    { status: "assigned", due_at: "2026-12-23T13:00:00Z" }, // overdue
    { status: "submitted", due_at: "2026-12-22T13:00:00Z" }, // overdue and waiting approval
    { status: "in_progress", due_at: "2026-12-24T13:00:00Z" }, // 18:30 IST today
    { status: "under_review", due_at: "2026-12-26T13:00:00Z" }, // waiting approval
    { status: "blocked", due_at: "2026-12-24T18:29:59Z" }, // 23:59:59 IST, still today
    { status: "acknowledged", due_at: "2026-12-24T18:30:00Z" }, // midnight IST: tomorrow
    { status: "approved", due_at: "2026-12-01T13:00:00Z" }, // finished
    { status: "closed", due_at: "2026-12-01T13:00:00Z" },
    { status: "cancelled", due_at: "2026-12-01T13:00:00Z" },
  ];

  it("counts open, overdue, due later today, due later this week and waiting for approval", () => {
    expect(countTasks(rows, now, today)).toEqual({
      open: 6,
      overdue: 2,
      dueToday: 2,
      dueWeek: 2,
      waitingApproval: 2,
    });
  });

  it("ends the IST day at 18:30 UTC", () => {
    expect(istDayEnd("2026-12-24").toISOString()).toBe(
      "2026-12-24T18:30:00.000Z",
    );
  });

  it("lists open tasks nearest due first", () => {
    expect(nextTasks(rows, 3).map((r) => r.status)).toEqual([
      "submitted",
      "assigned",
      "in_progress",
    ]);
  });
});

describe("alerts", () => {
  it("counts by severity and ignores unknown values", () => {
    expect(
      countBySeverity([
        { severity: "high" },
        { severity: "high" },
        { severity: "low" },
        { severity: "weird" },
      ]),
    ).toEqual({ critical: 0, high: 2, medium: 0, low: 1 });
  });

  it("sorts highest severity first, then oldest", () => {
    const sorted = sortAlerts([
      { id: "a", severity: "low", first_seen_at: "2026-12-01T00:00:00Z" },
      { id: "b", severity: "critical", first_seen_at: "2026-12-03T00:00:00Z" },
      { id: "c", severity: "critical", first_seen_at: "2026-12-02T00:00:00Z" },
    ]);
    expect(sorted.map((a) => a.id)).toEqual(["c", "b", "a"]);
  });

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

describe("countBoard (daily_update_board statuses)", () => {
  it("counts today's cells and the last 7 days' missing ones, without me", () => {
    const rows = [
      { person_id: "me", day: "2026-12-24", status: "missing" },
      { person_id: "p1", day: "2026-12-24", status: "submitted" },
      { person_id: "p2", day: "2026-12-24", status: "late" },
      { person_id: "p3", day: "2026-12-24", status: "due" },
      { person_id: "p4", day: "2026-12-24", status: "missing" },
      { person_id: "p5", day: "2026-12-24", status: "leave" },
      { person_id: "p1", day: "2026-12-23", status: "missing" },
      { person_id: "p2", day: "2026-12-22", status: "off" },
    ];
    expect(countBoard(rows, "2026-12-24", "me")).toEqual({
      people: 5,
      submitted: 1,
      late: 1,
      missing: 1,
      dueToday: 1,
      missingInRange: 2,
    });
  });
});
