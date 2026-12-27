import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";

/**
 * Which sections each role's home shows (P1-T19 round 2). A section that
 * links to a page the role cannot open is left out:
 * - M-1: team work only when tasksAccess(role) is not "own" (D9): the Head
 *   of Sales has My tasks only; the Founder and the Business Head keep it;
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
    id?: string;
  }) {
    return (
      <div
        data-stub={[
          name,
          props.scope ?? props.who ?? props.id ?? "",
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
vi.mock("./UnitGrid", () => ({ UnitGrid: stub("units") }));
vi.mock("./Departments", () => ({ Departments: stub("departments") }));
vi.mock("./TileSection", () => ({ TileSection: stub("tiles") }));

const loadIntegrations = vi.fn();
const loadRunsSummary = vi.fn();
vi.mock("@/app/(app)/admin/integrations/_lib/load", () => ({
  loadIntegrations: () => loadIntegrations(),
}));
vi.mock("@/app/(app)/admin/sync-runs/_lib/load", () => ({
  loadRunsSummary: () => loadRunsSummary(),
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
  loadIntegrations
    .mockReset()
    .mockResolvedValue({ connections: [], health: [] });
  loadRunsSummary.mockReset().mockResolvedValue({ any: false, failed: 0 });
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

  it("manager home of a Team Lead: decisions and reviews first, then team work, blockers and handoffs", async () => {
    const shown = await sections("manager", "team_lead");
    expect(shown.slice(0, 3)).toEqual([
      "tiles:approvals",
      "tiles:quality",
      "tiles:capacity",
    ]);
    expect(shown).toContain("team-work");
    expect(shown).toContain("blockers:all");
    expect(shown).toContain("handoffs");
    expect(shown).not.toContain("departments");
  });

  it.each([
    ["operations_head", "tiles:blockers-age", "tiles:ad-spend"],
    ["digital_marketing_head", "tiles:ad-spend", "tiles:quality"],
  ] as const)(
    "manager home of %s: the departments side by side come first, blockers once",
    async (role, own, others) => {
      const shown = await sections("manager", role);
      expect(shown[0]).toBe("departments");
      expect(shown).toContain(own);
      expect(shown).not.toContain(others);
      expect(shown).toContain("team-work");
      expect(shown.filter((s) => s?.includes("blockers"))).toEqual([
        "tiles:blockers-age",
      ]);
    },
  );

  it("manager home for the Head of Sales: the pipeline first, no team work (M-1, D9 'own')", async () => {
    const shown = await sections("manager", "sales_head");
    expect(shown[0]).toBe("tiles:pipeline");
    expect(shown).not.toContain("team-work");
    expect(shown).toContain("team-updates");
    expect(shown).toContain("blockers:all");
    expect(shown).toContain("handoffs");
    expect(shown).toContain("my-tasks");
  });

  it.each(["founder", "business_head"] as const)(
    "leadership home for %s: units, what waits for a decision, changes, the company",
    async (role) => {
      const shown = await sections("leadership", role);
      expect(shown.slice(0, 5)).toEqual([
        "units",
        "tiles:approvals",
        "tiles:changes",
        "tiles:company",
        "tiles:decisions-late",
      ]);
      expect(shown).toContain("team-updates");
      expect(shown).toContain("kpis");
    },
  );

  it.each([
    ["account_manager", "tiles:deliverables"],
    ["sales_exec", "tiles:leads"],
    ["sales_ops", "tiles:routing"],
    ["hr", "tiles:people"],
    ["talent", "tiles:hiring"],
    ["finance", "tiles:billing"],
    ["employee", "tiles:mine"],
  ] as const)("personal home of %s has %s", async (role, own) => {
    expect(await sections("personal", role)).toContain(own);
  });

  it("a role pointed at another layout still gets only what it can open", async () => {
    // A Portal Admin may set any home_page (I-4): HR on the manager layout.
    const shown = await sections("manager", "hr");
    expect(shown).not.toContain("team-work");
    expect(shown).not.toContain("blockers:all");
    expect(shown).not.toContain("handoffs");
  });

  it("admin home: my tasks and my alerts (I-3), no team or blocker sections", async () => {
    const shown = await sections("admin", "portal_admin");
    expect(shown).toEqual(["my-tasks", "my-alerts", "tiles:people-setup"]);
  });

  it("admin home: integration health and sync runs link to their pages (P3-T01)", async () => {
    await sections("admin", "portal_admin");
    expect(
      screen.getByRole("link", { name: /Not connected Integration health/ }),
    ).toHaveAttribute("href", "/admin/integrations");
    expect(
      screen.getByRole("link", { name: /No sync has run yet Sync runs/ }),
    ).toHaveAttribute("href", "/admin/sync-runs");
  });

  it("admin home: failures are counted, and what could not be read says so", async () => {
    loadIntegrations.mockResolvedValue({ connections: null, health: null });
    loadRunsSummary.mockResolvedValue({ any: true, failed: 2 });
    await sections("admin", "portal_admin");
    expect(
      screen.getByRole("link", { name: /Not loaded Integration health/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /2 failed in the last 24 hours/ }),
    ).toBeInTheDocument();
  });

  it("admin home for a role that may open neither page: no tile, nothing read", async () => {
    await sections("admin", "employee");
    expect(document.querySelector("[data-tile]")).toBeNull();
    expect(loadIntegrations).not.toHaveBeenCalled();
    expect(loadRunsSummary).not.toHaveBeenCalled();
  });
});
