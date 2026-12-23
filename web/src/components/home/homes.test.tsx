import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";

/**
 * Which sections each role's home shows (P1-T19 round 2). A section that
 * links to a page the role cannot open is left out:
 * - M-1: team work only when tasksAccess(role) is not "own" (D9): the Head
 *   of Sales has My tasks only; the Founder ("read") keeps it;
 * - M-2: blockers and handoffs only when handoffsAccess(role) (P1-T16): not
 *   for HR, Talent, Finance or the Portal Admin;
 * - I-3: the Portal Admin sees their own assigned tasks.
 */

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));

function stub(name: string) {
  return function Stub(props: {
    scope?: string;
    who?: string;
    statusOnly?: boolean;
  }) {
    return (
      <div
        data-stub={[
          name,
          props.scope ?? props.who ?? "",
          props.statusOnly ? "status" : "",
        ]
          .filter(Boolean)
          .join(":")}
      />
    );
  };
}

vi.mock("./sections", () => ({
  MyTasksSection: stub("my-tasks"),
  MyUpdateSection: stub("my-update"),
  MyAlertsSection: stub("my-alerts"),
  BlockersSection: stub("blockers"),
  HandoffsSection: stub("handoffs"),
  DecisionsSection: stub("decisions"),
  TeamUpdatesSection: stub("team-updates"),
  TeamWorkSection: stub("team-work"),
  HomeKpis: stub("kpis"),
}));
vi.mock("./UnitGrid", () => ({
  UnitGrid: stub("units"),
  UnitScorecardsPlaceholder: stub("unit-scorecards"),
}));

const { PersonalHome } = await import("./PersonalHome");
const { ManagerHome } = await import("./ManagerHome");
const { LeadershipHome } = await import("./LeadershipHome");
const { AdminHome } = await import("./AdminHome");

const HOMES = {
  personal: PersonalHome,
  manager: ManagerHome,
  leadership: LeadershipHome,
  admin: AdminHome,
};

beforeEach(() => {
  requireMe.mockReset();
});
afterEach(cleanup);

async function sections(layout: keyof typeof HOMES, role: AppRole) {
  const me = meFor(role);
  requireMe.mockResolvedValue(me);
  const ctx = {
    me,
    now: new Date("2026-12-24T06:30:00Z"),
    today: "2026-12-24",
  };
  render(await HOMES[layout]({ ctx }));
  return [...document.querySelectorAll("[data-stub]")].map((el) =>
    el.getAttribute("data-stub"),
  );
}

describe("role homes", () => {
  it.each([
    ["personal", "employee"],
    ["personal", "sales_exec"],
    ["personal", "sales_ops"],
    ["personal", "account_manager"],
  ] as const)(
    "%s home for %s: blockers and handoffs (handoffsAccess)",
    async (layout, role) => {
      const shown = await sections(layout, role);
      expect(shown).toContain("blockers:mine");
      expect(shown).toContain("handoffs");
      expect(shown).not.toContain("team-work");
    },
  );

  it.each(["hr", "talent", "finance"] as const)(
    "personal home for %s: no blockers or handoffs (M-2), still my tasks",
    async (role) => {
      const shown = await sections("personal", role);
      expect(shown).not.toContain("blockers:mine");
      expect(shown).not.toContain("handoffs");
      expect(shown).toContain("my-tasks");
      expect(shown).toContain("my-alerts");
    },
  );

  it("HR keeps the status-only update board", async () => {
    expect(await sections("personal", "hr")).toContain("team-updates:status");
  });

  it.each(["team_lead", "operations_head", "digital_marketing_head"] as const)(
    "manager home for %s: team work, blockers and handoffs",
    async (role) => {
      const shown = await sections("manager", role);
      expect(shown[0]).toBe("team-work");
      expect(shown).toContain("blockers:all");
      expect(shown).toContain("handoffs");
    },
  );

  it("manager home for the Head of Sales: no team work (M-1, D9 'own')", async () => {
    const shown = await sections("manager", "sales_head");
    expect(shown).not.toContain("team-work");
    expect(shown).toContain("team-updates");
    expect(shown).toContain("blockers:all");
    expect(shown).toContain("handoffs");
    expect(shown).toContain("my-tasks");
  });

  it.each(["founder", "business_head"] as const)(
    "leadership home for %s keeps team work, blockers and handoffs",
    async (role) => {
      const shown = await sections("leadership", role);
      expect(shown[0]).toBe("units");
      expect(shown).toContain("team-work");
      expect(shown).toContain("blockers:all");
      expect(shown).toContain("handoffs");
      expect(shown).toContain("decisions:decider");
    },
  );

  it("a role pointed at another layout still gets only what it can open", async () => {
    // A Portal Admin may set any home_page (I-4): HR on the manager layout.
    const shown = await sections("manager", "hr");
    expect(shown).not.toContain("team-work");
    expect(shown).not.toContain("blockers:all");
    expect(shown).not.toContain("handoffs");
  });

  it("admin home: my tasks and my alerts (I-3), no team or blocker sections", async () => {
    const shown = await sections("admin", "portal_admin");
    expect(shown).toEqual(["my-tasks", "my-alerts"]);
  });
});
