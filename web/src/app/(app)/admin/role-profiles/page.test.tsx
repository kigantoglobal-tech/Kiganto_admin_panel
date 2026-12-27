import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { AppRole } from "@/lib/enums";
import RoleProfilesPage from "./page";

const requireMe = vi.fn();
vi.mock("@/lib/auth/require-me", () => ({ requireMe: () => requireMe() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./actions", () => ({ saveRoleProfile: vi.fn() }));

const PROFILE = {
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
    {
      code: "tour",
      label: "Take the tour",
      link_path: "/",
      required: false,
      due_working_days: 2,
    },
  ],
  joiner_items: [
    {
      item: "Laptop and tools ready",
      category: "it",
      owner: "portal_admin",
      due_working_days: 0,
    },
  ],
};
let tables: Record<string, { data: unknown; error: unknown }>;
const from = vi.fn((table: string) => {
  const answer = Promise.resolve(tables[table]);
  return { select: () => Object.assign(answer, { order: () => answer }) };
});
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({ from }),
}));

beforeEach(() => {
  requireMe.mockReset();
  from.mockClear();
  tables = {
    role_profiles: { data: [PROFILE], error: null },
    kpi_definitions: {
      data: [
        {
          code: "EMP-01",
          name: "Assigned work closure",
          role: "employee",
          department_code: null,
        },
        {
          code: "SOC-01",
          name: "Social",
          role: "team_lead",
          department_code: "social_media",
        },
      ],
      error: null,
    },
  };
});
afterEach(cleanup);

async function renderAs(role: AppRole, query: Record<string, string> = {}) {
  requireMe.mockResolvedValue(meFor(role, role === "hr" ? "hr" : null));
  render(await RoleProfilesPage({ searchParams: Promise.resolve(query) }));
}

describe("/admin/role-profiles", () => {
  it("checks the session first", async () => {
    requireMe.mockRejectedValue(new Error("NEXT_REDIRECT /login"));
    await expect(
      RoleProfilesPage({ searchParams: Promise.resolve({}) }),
    ).rejects.toThrow("NEXT_REDIRECT");
    expect(from).not.toHaveBeenCalled();
  });

  it("other roles get the no-access panel and nothing is read", async () => {
    await renderAs("employee");
    expect(
      screen.getByRole("heading", { name: "You do not have access to this" }),
    ).toBeInTheDocument();
    expect(from).not.toHaveBeenCalled();
  });

  it("HR edits the steps and checklist; the home layout is the Portal Admin's", async () => {
    await renderAs("hr", { role: "employee" });
    const form = screen.getByRole("form", { name: "Employee role profile" });
    expect(within(form).getByLabelText("Home layout")).toBeDisabled();
    expect(within(form).getByLabelText("Step 1 label")).toHaveValue(
      "Complete your profile",
    );
    expect(within(form).getByLabelText("Step 1 label")).toBeEnabled();
    expect(within(form).getByLabelText("Checklist item 1")).toHaveValue(
      "Laptop and tools ready",
    );
    expect(
      within(form).getByRole("button", { name: "Add step" }),
    ).toBeInTheDocument();
    expect(
      within(form).getByRole("checkbox", { name: /EMP-01/ }),
    ).toBeChecked();
    // The KPIs are the Founder's and the Business Head's (spec @founder/bh).
    expect(
      within(form).getByRole("checkbox", { name: /EMP-01/ }),
    ).toBeDisabled();
    // A department scorecard KPI is not offered on a role profile.
    expect(within(form).queryByText("SOC-01")).toBeNull();
    expect(screen.getByRole("link", { name: "Employee" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("the Founder chooses the KPIs", async () => {
    await renderAs("founder");
    const form = screen.getByRole("form", { name: "Employee role profile" });
    expect(
      within(form).getByRole("checkbox", { name: /EMP-01/ }),
    ).toBeEnabled();
  });

  it("the Portal Admin sets the home layout only", async () => {
    await renderAs("portal_admin");
    const form = screen.getByRole("form", { name: "Employee role profile" });
    expect(within(form).getByLabelText("Home layout")).toBeEnabled();
    expect(within(form).getByLabelText("Step 1 label")).toBeDisabled();
    expect(within(form).queryByRole("button", { name: "Add step" })).toBeNull();
  });

  it("a failed read shows the error state, not an empty profile", async () => {
    tables.role_profiles = { data: null, error: { code: "500" } };
    await renderAs("founder");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "The role profiles could not be loaded",
    );
    expect(screen.queryByRole("form")).toBeNull();
  });
});
