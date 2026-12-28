import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { meFor } from "@/components/layout/testing";
import type { BrandRecord } from "../_lib/brand-data";
import { BrandOverview, Team } from "./BrandOverview";

const loadAccountManagers = vi.hoisted(() => vi.fn());
const loadTeamChoices = vi.hoisted(() => vi.fn());
vi.mock("../_lib/brand-data", () => ({
  loadAccountManagers,
  loadContacts: async () => ({ contacts: [], seesDetails: true }),
  loadMembers: async () =>
    [
      ["m1", "Ravi S."],
      ["m2", "Sales Person"],
    ].map(([id, person]) => ({
      id,
      person,
      role: "executor",
      department: "Studio",
      from_date: "2026-01-01",
      to_date: null,
    })),
  loadPeopleOptions: async () => [
    { id: "p1", label: "Tara T." },
    { id: "p2", label: "Uma U." },
  ],
  loadServiceMinimum: async () => null,
  loadTeamChoices,
}));
vi.mock("../actions", () => ({
  addMember: vi.fn(),
  endMember: vi.fn(),
  reviewHealth: vi.fn(),
  saveBrand: vi.fn(),
  saveContact: vi.fn(),
  saveLink: vi.fn(),
  setContactArchived: vi.fn(),
  setLinkArchived: vi.fn(),
  createBrand: vi.fn(),
}));
// It loads its own rows (P2-T07) and has its own tests.
vi.mock("./AccountReviews", () => ({ AccountReviews: () => null }));
vi.mock("../[slug]/_components/Issues", () => ({ IssuesSection: () => null }));
vi.mock("./BrandLinks", () => ({ QuickAccess: () => null }));
vi.mock("./OverviewBlocks", () => ({
  AdsToday: () => null,
  LastInvoices: () => null,
  MonthBars: () => null,
  OpenTasks: () => null,
  ServicesByUnit: () => null,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

// Fictional (G-13).
const BRAND: BrandRecord = {
  id: "b1",
  slug: "demo-foods",
  name: "Demo Foods",
  kind: "client",
  status: "active",
  health: null,
  health_reason: null,
  health_updated_at: null,
  industry: null,
  city: null,
  website: null,
  client_since: null,
  next_review_on: null,
  drive_folder_url: null,
  notes: null,
  manager: "Harish T.",
  account_manager_id: "p8",
  updated_at: "v1",
};
const HEADER = {
  services: [],
  contracts: "hidden" as const,
  facts: null,
  alerts: [],
};

afterEach(cleanup);
beforeEach(() => {
  loadAccountManagers.mockReset();
  loadAccountManagers.mockResolvedValue([{ id: "p8", label: "Harish T." }]);
  loadTeamChoices.mockReset();
  loadTeamChoices.mockResolvedValue({
    people: new Set(["p1"]),
    members: new Set(["m1"]),
  });
});

describe("People on this brand (docs/04 §3 note 4)", () => {
  const show = async (role: Parameters<typeof meFor>[0], mayEdit = false) =>
    render(
      await BrandOverview({
        me: meFor(role),
        brand: BRAND,
        header: HEADER,
        mayEdit,
      }),
    );
  const offered = () =>
    screen.getAllByRole("option").map((option) => option.textContent);

  it.each(["operations_head", "digital_marketing_head", "team_lead"] as const)(
    "offers the %s only what the database allows, and no change of the brand",
    async (role) => {
      await show(role);
      expect(loadTeamChoices).toHaveBeenCalledWith(expect.anything(), "b1");
      expect(offered()).toContain("Tara T.");
      expect(offered()).not.toContain("Uma U.");
      expect(screen.getByText("End Ravi S.")).toBeInTheDocument();
      expect(screen.getAllByText("Sales Person")).toHaveLength(2);
      expect(screen.queryByText("End Sales Person")).not.toBeInTheDocument();
      for (const words of ["Edit the brand", "Review health", "Add a contact"])
        expect(screen.queryByText(words)).not.toBeInTheDocument();
    },
  );

  it("says so when there is nobody to add, and offers no change of anybody", async () => {
    loadTeamChoices.mockResolvedValue({
      people: new Set(),
      members: new Set(),
    });
    await show("operations_head");
    expect(screen.getByText(/nobody you can add/)).toBeInTheDocument();
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("Change")).not.toBeInTheDocument();
  });

  it("offers nothing when the answer could not be loaded", async () => {
    loadTeamChoices.mockResolvedValue(null);
    await show("operations_head");
    expect(screen.getByRole("alert")).toHaveTextContent(/could not be loaded/);
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("End Ravi S.")).not.toBeInTheDocument();
  });

  it.each([["account_manager"], ["business_head"]] as const)(
    "%s: as before, everybody",
    async (role) => {
      await show(role, true);
      expect(loadTeamChoices).not.toHaveBeenCalled();
      expect(offered()).toEqual(expect.arrayContaining(["Tara T.", "Uma U."]));
      expect(screen.getByText("End Sales Person")).toBeInTheDocument();
    },
  );

  it("offers an employee nothing", async () => {
    await show("employee");
    expect(loadTeamChoices).not.toHaveBeenCalled();
    expect(screen.queryByText("Add a person")).not.toBeInTheDocument();
    expect(screen.queryByText("End Ravi S.")).not.toBeInTheDocument();
  });
});

describe("the team list", () => {
  it("has who is on the brand now, the Account Manager first, and nobody of before", () => {
    const member = {
      department: "Studio",
      role: "executor" as const,
      from_date: "2026-01-01",
      to_date: null,
    };
    render(
      <Team
        manager="Harish T."
        today="2026-03-10"
        members={[
          { ...member, id: "1", person: "Now N." },
          { ...member, id: "4", person: "Zed L.", role: "team_lead" },
          { ...member, id: "2", person: "Past P.", to_date: "2026-03-09" },
          { ...member, id: "3", person: "Later L.", from_date: "2026-03-11" },
        ]}
      />,
    );
    expect(
      screen.getAllByRole("listitem").map((item) => item.textContent),
    ).toEqual([
      "Harish T.Account manager",
      "Zed L.Team lead · Studio",
      "Now N.Employee · Studio",
    ]);
  });
});

describe("Edit the brand (review L-8)", () => {
  it.each([
    ["founder", true],
    ["business_head", true],
    ["sales_head", true],
    ["account_manager", false],
  ] as const)("as %s: sets the Account Manager: %s", async (role, sets) => {
    render(
      await BrandOverview({
        me: meFor(role),
        brand: BRAND,
        header: HEADER,
        mayEdit: true,
      }),
    );
    expect(screen.getByLabelText("Brand name")).toHaveValue("Demo Foods");
    expect(Boolean(screen.queryByLabelText("Account Manager"))).toBe(sets);
    expect(loadAccountManagers).toHaveBeenCalledTimes(sets ? 1 : 0);
  });

  it("is not offered to someone who may not edit the brand", async () => {
    render(
      await BrandOverview({
        me: meFor("employee"),
        brand: BRAND,
        header: HEADER,
        mayEdit: false,
      }),
    );
    expect(screen.queryByText("Edit the brand")).not.toBeInTheDocument();
  });
});
