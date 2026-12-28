import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEPARTMENTS, TEAM } from "@/components/home/testing";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";

const requireMe = vi.fn();
const loadDepartments = vi.fn();
const loadDepartmentTeam = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({}) }));
vi.mock("@/components/home/data", () => ({
  loadDepartments: () => loadDepartments(),
  loadDepartmentTeam: (id: string) => loadDepartmentTeam(id),
}));

vi.mock("@/components/layout/PageBar", () => ({
  PageBar: ({ pageKey }: { pageKey: string }) => <p>Remarks on {pageKey}</p>,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: () => undefined }),
}));
// The page reads its teams while it loads; here a marker, and the real one below.
vi.mock("./_components/Team", async (importOriginal) => {
  const { Team } = await importOriginal<typeof import("./_components/Team")>();
  return {
    Team: (p: { department: { code: string }; real?: boolean }) =>
      p.real ? Team(p as never) : <div data-team={p.department.code} />,
  };
});

const { default: DepartmentsPage } = await import("./page");
const { Team } = await import("./_components/Team");

beforeEach(() => {
  loadDepartments.mockReset().mockResolvedValue(DEPARTMENTS);
  loadDepartmentTeam.mockReset().mockResolvedValue(TEAM);
});
afterEach(cleanup);

async function show(role: AppRole) {
  requireMe.mockResolvedValue(meFor(role));
  render(await DepartmentsPage());
}
const title = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("/departments", () => {
  it.each(["employee", "account_manager", "hr", "portal_admin"] as const)(
    "asks nothing for %s",
    async (role) => {
      await show(role);
      expect(loadDepartments).not.toHaveBeenCalled();
      expect(screen.queryByText("Remarks on depts")).toBeNull();
      expect(
        screen.getByRole("heading", { name: "You do not have access to this" }),
      ).toBeInTheDocument();
    },
  );

  it("has the remarks of the page, for a Team Lead too", async () => {
    await show("team_lead");
    expect(screen.getByText("Remarks on depts")).toBeInTheDocument();
  });

  it("is one table for who oversees several, with the rule of the health", async () => {
    // More than four: without their teams.
    loadDepartments.mockResolvedValue(
      [1, 2].flatMap((n) =>
        DEPARTMENTS.map((row) => ({ ...row, id: `${row.id}${n}` })),
      ),
    );
    await show("founder");
    expect(title()).toBe("Departments");
    expect(screen.getAllByRole("row")).toHaveLength(7);
    expect(screen.getAllByText("To confirm")).toHaveLength(2);
    expect(screen.getByText(/3 or more is red/)).toBeInTheDocument();
    expect(document.querySelector("[data-team]")).toBeNull();
    cleanup();
    loadDepartments.mockResolvedValue(DEPARTMENTS);
    await show("digital_marketing_head");
    expect(document.querySelectorAll("[data-team]")).toHaveLength(3);
  });

  it("is the department and its people for a Team Lead", async () => {
    loadDepartments.mockResolvedValue([DEPARTMENTS[1]]);
    await show("team_lead");
    expect(title()).toBe("SEO department");
    expect(screen.queryByText(/3 or more is red/)).toBeNull();
    expect(document.querySelector("[data-team=seo]")).not.toBeNull();
  });

  it("says when there is none, and when it could not be loaded", async () => {
    loadDepartments.mockResolvedValue([]);
    await show("team_lead");
    expect(screen.getByText("No department in your scope")).toBeInTheDocument();
    cleanup();
    loadDepartments.mockResolvedValue(null);
    await show("founder");
    expect(
      screen.getByText(/The departments could not be loaded/),
    ).toBeInTheDocument();
  });

  it("the people: their work, a missing update, and what is not shown to this person", async () => {
    requireMe.mockResolvedValue(meFor("team_lead"));
    render(
      await Team({
        department: DEPARTMENTS[1],
        now: new Date(),
        real: true,
      } as never),
    );
    const table = screen.getByRole("table", { name: "People of SEO" });
    const [, lead, other] = within(table).getAllByRole("row");
    expect(lead).toHaveTextContent(
      "Neel A.Head of SEOTeam Lead631Update not submittedNone so far",
    );
    expect(within(lead).getByRole("link")).toHaveAttribute(
      "href",
      "/people/p1",
    );
    expect(other).toHaveTextContent("Leela S.Employee21*0*Not shown to you");
    expect(screen.getByText(/Only the tasks you can open/)).toBeInTheDocument();
  });
});
